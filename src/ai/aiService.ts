import type { AIConfig, LLMRequest, LLMResponse } from "./types";

interface QueueEntry {
  request: LLMRequest;
  resolve: (response: LLMResponse) => void;
  reject: (error: Error) => void;
}

interface AIServiceHealth {
  degraded: boolean;
  pausedUntilMs: number;
  reason: string | null;
  retryCount: number;
  breakerLevel: 0 | 1 | 2 | 3;
}

class LLMAPIError extends Error {
  status?: number;
  retryable: boolean;
  isRateLimit: boolean;

  constructor(message: string, options: { status?: number; retryable?: boolean; isRateLimit?: boolean } = {}) {
    super(message);
    this.name = "LLMAPIError";
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.isRateLimit = options.isRateLimit ?? false;
  }
}

export class AIService {
  private config: AIConfig;
  private queue: QueueEntry[] = [];
  private activeRequests = 0;
  private processing = false;
  private _totalRequests = 0;
  private _totalErrors = 0;
  private _configured = false;

  private readonly maxRetries = 2;
  private readonly baseRetryDelayMs = 300;

  private circuitOpenUntilMs = 0;
  private readonly circuitWindowMs = 15_000;
  private readonly circuitBreakThreshold = 6;
  private readonly breakerResumeEscalationWindowMs = 5 * 60_000;
  private readonly breakerPauseDurationsMs = [0, 60_000, 180_000, 300_000] as const;
  private recentFailureTimestamps: number[] = [];
  private degradedUntilMs = 0;
  private readonly degradedWindowMs = 5 * 60_000;
  private readonly degradedMinIntervalMs = 5_000;
  private nextRequestNotBeforeMs = 0;

  private breakerLevel: 0 | 1 | 2 | 3 = 0;
  private lastBreakerResumeAtMs = 0;
  private pendingResumeAtMs = 0;

  private latestReason: string | null = null;
  private latestRetryCount = 0;

  /** Backend API base URL */
  private apiBaseUrl: string;

  /** Resolves when backend status check completes */
  readonly ready: Promise<void>;

  constructor(config: AIConfig) {
    this.config = { ...config };
    // Derive backend URL: same origin in production, or explicit
    this.apiBaseUrl = config.baseUrl || this.detectApiBase();
    this.ready = this.checkBackendStatus();
  }

  private detectApiBase(): string {
    // In dev, API is on port 3001
    const loc = typeof window !== "undefined" ? window.location : null;
    if (loc) {
      // If frontend is on 4173, API is on 3001
      if (loc.port === "4173") {
        return `${loc.protocol}//${loc.hostname}:3001`;
      }
      return loc.origin;
    }
    return "http://localhost:3001";
  }

  private async checkBackendStatus(): Promise<void> {
    try {
      const res = await fetch(`${this.apiBaseUrl}/v1/llm/status`);
      if (res.ok) {
        const data = await res.json();
        this._configured = data.configured === true;
      }
    } catch {
      console.warn("[AIService] Could not reach backend LLM status endpoint");
    }
  }

  get totalRequests(): number {
    return this._totalRequests;
  }

  get totalErrors(): number {
    return this._totalErrors;
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  get activeCount(): number {
    return this.activeRequests;
  }

  updateConfig(config: Partial<AIConfig>): void {
    Object.assign(this.config, config);
  }

  getConfig(): AIConfig {
    return { ...this.config };
  }

  isConfigured(): boolean {
    return this._configured;
  }

  getHealth(): AIServiceHealth {
    const now = Date.now();
    this.syncBreakerState(now);
    const pausedUntilMs = Math.max(0, this.circuitOpenUntilMs - now);
    const degraded = pausedUntilMs > 0 || this.isDegraded(now);
    return {
      degraded,
      pausedUntilMs,
      reason: pausedUntilMs > 0 ? (this.latestReason ?? "Provider temporarily paused") : null,
      retryCount: this.latestRetryCount,
      breakerLevel: this.breakerLevel,
    };
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const now = Date.now();
    this.syncBreakerState(now);
    if (this.circuitOpenUntilMs > now) {
      return Promise.reject(new LLMAPIError("LLM temporarily paused (rate limited)", { retryable: true, isRateLimit: true }));
    }

    return new Promise<LLMResponse>((resolve, reject) => {
      this.queue.push({ request, resolve, reject });
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    while (this.queue.length > 0) {
      if (this.activeRequests >= this.config.maxConcurrent) {
        break;
      }

      const now = Date.now();
      this.syncBreakerState(now);
      const minIntervalMs = this.isDegraded(now) ? this.degradedMinIntervalMs : 0;
      const allowedAt = Math.max(this.nextRequestNotBeforeMs, now);
      if (minIntervalMs > 0 && allowedAt > now) {
        setTimeout(() => {
          this.processing = false;
          this.processQueue();
        }, allowedAt - now);
        this.processing = false;
        return;
      }

      const entry = this.queue.shift();
      if (!entry) break;

      this.activeRequests++;
      this._totalRequests++;
      this.nextRequestNotBeforeMs = Date.now() + minIntervalMs;

      this.executeRequest(entry).finally(() => {
        this.activeRequests--;
        if (this.queue.length > 0) {
          setTimeout(() => {
            this.processing = false;
            this.processQueue();
          }, this.config.requestDelayMs);
        }
      });
    }

    this.processing = false;
  }

  private async executeRequest(entry: QueueEntry): Promise<void> {
    try {
      const response = await this.fetchWithRetry(entry.request);
      entry.resolve(response);
    } catch (error) {
      this._totalErrors++;
      entry.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private async fetchWithRetry(request: LLMRequest): Promise<LLMResponse> {
    const now = Date.now();
    this.syncBreakerState(now);
    if (this.circuitOpenUntilMs > now) {
      throw new LLMAPIError("LLM temporarily paused (rate limited)", { retryable: true, isRateLimit: true });
    }

    let attempts = 0;
    let lastError: Error | null = null;
    this.latestRetryCount = 0;

    while (attempts <= this.maxRetries) {
      try {
        const response = await this.fetchCompletion(request);
        this.recordSuccess();
        return response;
      } catch (error) {
        const normalized = this.normalizeError(error);
        lastError = normalized;
        this.recordFailure(normalized);

        if (!normalized.retryable || attempts >= this.maxRetries) {
          break;
        }

        attempts += 1;
        this.latestRetryCount = attempts;
        const delay = this.retryDelayMs(attempts - 1);
        await this.delay(delay);
      }
    }

    throw lastError ?? new Error("Unknown LLM failure");
  }

  private retryDelayMs(retryIndex: number): number {
    const expo = this.baseRetryDelayMs * (2 ** retryIndex);
    const jitter = Math.floor(Math.random() * 250);
    return expo + jitter;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private normalizeError(error: unknown): LLMAPIError {
    if (error instanceof LLMAPIError) return error;

    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();
    const isRateLimit = lower.includes("429") || lower.includes("rate limit") || lower.includes("quota") || lower.includes("too many requests");
    const retryable = isRateLimit || lower.includes("timeout") || lower.includes("network") || lower.includes("temporar");

    return new LLMAPIError(message, { retryable, isRateLimit });
  }

  private recordSuccess(): void {
    this.recentFailureTimestamps = [];
    this.latestReason = null;
    this.latestRetryCount = 0;
    // Mark as configured on first success
    this._configured = true;
  }

  private recordFailure(error: LLMAPIError): void {
    const now = Date.now();
    this.recentFailureTimestamps.push(now);
    this.recentFailureTimestamps = this.recentFailureTimestamps.filter((ts) => now - ts <= this.circuitWindowMs);

    if (error.isRateLimit) {
      this.latestReason = "LLM temporarily paused (rate limited)";
      this.degradedUntilMs = Math.max(this.degradedUntilMs, now + this.degradedWindowMs);
    } else {
      this.latestReason = "LLM temporarily paused (provider errors)";
    }

    if (this.recentFailureTimestamps.length >= this.circuitBreakThreshold) {
      this.openCircuitBreaker(now, error.isRateLimit);
    }
  }

  private openCircuitBreaker(now: number, isRateLimit: boolean): void {
    this.syncBreakerState(now);
    if (isRateLimit && this.lastBreakerResumeAtMs > 0 && now - this.lastBreakerResumeAtMs <= this.breakerResumeEscalationWindowMs) {
      this.breakerLevel = Math.min(3, Math.max(1, this.breakerLevel + 1)) as 1 | 2 | 3;
    } else {
      this.breakerLevel = 1;
    }

    const duration = this.breakerPauseDurationsMs[this.breakerLevel];
    this.circuitOpenUntilMs = now + duration;
    this.pendingResumeAtMs = this.circuitOpenUntilMs;
    this.degradedUntilMs = Math.max(this.degradedUntilMs, this.circuitOpenUntilMs + this.degradedWindowMs);
    this.latestReason = `LLM temporarily paused (rate limited, breaker L${this.breakerLevel})`;
  }

  private syncBreakerState(now: number): void {
    if (this.pendingResumeAtMs > 0 && now >= this.pendingResumeAtMs) {
      this.lastBreakerResumeAtMs = this.pendingResumeAtMs;
      this.pendingResumeAtMs = 0;
    }
    if (now >= this.circuitOpenUntilMs) {
      this.circuitOpenUntilMs = 0;
    }
  }

  private isDegraded(now: number): boolean {
    return now < this.degradedUntilMs;
  }

  /** All LLM calls go through the backend proxy now */
  private async fetchCompletion(request: LLMRequest): Promise<LLMResponse> {
    const url = `${this.apiBaseUrl}/v1/llm/complete`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: request.messages,
          temperature: request.temperature ?? 0.8,
          max_tokens: request.max_tokens ?? 300,
        }),
      });
    } catch (error) {
      throw new LLMAPIError(error instanceof Error ? error.message : String(error), { retryable: true });
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const msg = `LLM API error ${response.status}: ${text.slice(0, 200)}`;
      const lower = text.toLowerCase();
      const isRateLimit = response.status === 429 || lower.includes("rate") || lower.includes("quota");
      const retryable = isRateLimit || response.status >= 500;
      throw new LLMAPIError(msg, { status: response.status, retryable, isRateLimit });
    }

    const data = await response.json();
    if (!data.content) {
      throw new LLMAPIError("Empty LLM response", { retryable: false });
    }

    return {
      content: data.content,
      tokenUsage: data.tokenUsage,
    };
  }
}
