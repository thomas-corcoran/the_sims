import type { AIConfig, LLMRequest, LLMResponse } from "./types";

interface QueueEntry {
  request: LLMRequest;
  resolve: (response: LLMResponse) => void;
  reject: (error: Error) => void;
}

export class AIService {
  private config: AIConfig;
  private queue: QueueEntry[] = [];
  private activeRequests = 0;
  private processing = false;
  private _totalRequests = 0;
  private _totalErrors = 0;

  constructor(config: AIConfig) {
    this.config = { ...config };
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
    return this.config.apiKey.length > 0;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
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

      const entry = this.queue.shift();
      if (!entry) break;

      this.activeRequests++;
      this._totalRequests++;

      this.executeRequest(entry).finally(() => {
        this.activeRequests--;
        // Re-trigger queue processing after a delay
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
      const response = await this.fetchCompletion(entry.request);
      entry.resolve(response);
    } catch (error) {
      this._totalErrors++;
      entry.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private async fetchCompletion(request: LLMRequest): Promise<LLMResponse> {
    const url = `${this.config.baseUrl}/chat/completions`;

    const body = {
      model: this.config.model,
      messages: request.messages,
      temperature: request.temperature ?? 0.8,
      max_tokens: request.max_tokens ?? 300,
    };

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.config.apiKey}`,
    };

    if (this.config.provider === "openrouter") {
      headers["HTTP-Referer"] = window.location.origin;
      headers["X-Title"] = "Agent Sims";
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`LLM API error ${response.status}: ${text.slice(0, 200)}`);
    }

    const data = await response.json();
    const choice = data.choices?.[0];
    if (!choice?.message?.content) {
      throw new Error("Empty LLM response");
    }

    return {
      content: choice.message.content,
      tokenUsage: data.usage
        ? { prompt: data.usage.prompt_tokens, completion: data.usage.completion_tokens }
        : undefined,
    };
  }
}
