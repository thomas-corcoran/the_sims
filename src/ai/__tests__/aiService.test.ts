import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { AIService } from "../aiService";
import type { AIConfig } from "../types";

function makeConfig(overrides: Partial<AIConfig> = {}): AIConfig {
  return {
    apiKey: "test-key",
    provider: "openai",
    model: "gpt-4o-mini",
    baseUrl: "https://api.openai.com/v1",
    maxConcurrent: 2,
    requestDelayMs: 0,
    thinkIntervalMultiplier: 1,
    ...overrides,
  };
}

function mockFetchResponse(content: string) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }),
    text: async () => "",
  });
}

function mockGeminiFetchResponse(content: string) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: content }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    }),
    text: async () => "",
  });
}

describe("AIService", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  describe("isConfigured", () => {
    it("returns false with empty key", () => {
      const svc = new AIService(makeConfig({ apiKey: "" }));
      expect(svc.isConfigured()).toBe(false);
    });

    it("returns true with key set", () => {
      const svc = new AIService(makeConfig({ apiKey: "sk-123" }));
      expect(svc.isConfigured()).toBe(true);
    });
  });

  describe("request queue", () => {
    it("limits concurrent requests", async () => {
      let concurrent = 0;
      let maxConcurrent = 0;

      globalThis.fetch = vi.fn().mockImplementation(async () => {
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise((r) => setTimeout(r, 50));
        concurrent--;
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "ok" } }],
          }),
          text: async () => "",
        };
      });

      const svc = new AIService(makeConfig({ maxConcurrent: 2, requestDelayMs: 0 }));
      const msgs = [{ role: "user" as const, content: "hi" }];

      await Promise.all([
        svc.complete({ messages: msgs }),
        svc.complete({ messages: msgs }),
        svc.complete({ messages: msgs }),
      ]);

      expect(maxConcurrent).toBeLessThanOrEqual(2);
    });
  });

  describe("error counting", () => {
    it("increments totalErrors on failure", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => "Internal error",
      });

      const svc = new AIService(makeConfig());
      await expect(svc.complete({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow();
      expect(svc.totalErrors).toBe(1);
    });
  });

  describe("OpenAI format", () => {
    it("sends standard chat/completions format", async () => {
      const fetchMock = mockFetchResponse("hello");
      globalThis.fetch = fetchMock;

      const svc = new AIService(makeConfig({ provider: "openai" }));
      await svc.complete({
        messages: [
          { role: "system", content: "You are helpful" },
          { role: "user", content: "hi" },
        ],
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, opts] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.openai.com/v1/chat/completions");
      const body = JSON.parse(opts.body);
      expect(body.messages).toHaveLength(2);
      expect(body.messages[0].role).toBe("system");
      expect(opts.headers.Authorization).toBe("Bearer test-key");
    });
  });

  describe("Gemini format", () => {
    it("converts to Gemini format", async () => {
      const fetchMock = mockGeminiFetchResponse("hello");
      globalThis.fetch = fetchMock;

      const svc = new AIService(
        makeConfig({
          provider: "gemini",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta",
          model: "gemini-2.0-flash",
        })
      );
      await svc.complete({
        messages: [
          { role: "system", content: "You are helpful" },
          { role: "user", content: "hi" },
        ],
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, opts] = fetchMock.mock.calls[0];
      expect(url).toContain("generateContent");
      expect(url).toContain("key=test-key");
      const body = JSON.parse(opts.body);
      expect(body.contents).toBeDefined();
      expect(body.systemInstruction).toBeDefined();
      expect(body.systemInstruction.parts[0].text).toBe("You are helpful");
      expect(body.contents[0].role).toBe("user");
    });
  });

  describe("resilience", () => {
    it("retries rate-limit failures with backoff and succeeds", async () => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 429, text: async () => "rate limit" })
        .mockResolvedValueOnce({ ok: false, status: 429, text: async () => "rate limit" })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ choices: [{ message: { content: "ok" } }] }),
          text: async () => "",
        });

      globalThis.fetch = fetchMock;
      const svc = new AIService(makeConfig());

      const promise = svc.complete({ messages: [{ role: "user", content: "hi" }] });
      await vi.runAllTimersAsync();
      await expect(promise).resolves.toEqual({ content: "ok", tokenUsage: undefined });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("opens breaker with escalation levels and resets after window", () => {
      vi.useFakeTimers();
      const now = new Date("2026-01-01T00:00:00Z").valueOf();
      vi.setSystemTime(now);

      const svc = new AIService(makeConfig());
      (svc as any).openCircuitBreaker(now, true);
      expect(svc.getHealth().breakerLevel).toBe(1);
      expect(Math.ceil(svc.getHealth().pausedUntilMs / 1000)).toBe(60);

      vi.setSystemTime(now + 61_000);
      svc.getHealth(); // sync resume
      (svc as any).openCircuitBreaker(now + 61_000, true);
      expect(svc.getHealth().breakerLevel).toBe(2);
      expect(Math.ceil(svc.getHealth().pausedUntilMs / 1000)).toBe(180);

      vi.setSystemTime(now + 61_000 + 181_000);
      svc.getHealth();
      (svc as any).openCircuitBreaker(now + 61_000 + 181_000, true);
      expect(svc.getHealth().breakerLevel).toBe(3);
      expect(Math.ceil(svc.getHealth().pausedUntilMs / 1000)).toBe(300);

      const resetAt = now + 61_000 + 181_000 + 301_000 + 6 * 60_000;
      vi.setSystemTime(resetAt);
      svc.getHealth();
      (svc as any).openCircuitBreaker(resetAt, true);
      expect(svc.getHealth().breakerLevel).toBe(1);
    });

    it("enforces degraded global 5s request spacing", async () => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 429, text: async () => "quota" })
        .mockResolvedValue({
          ok: true,
          json: async () => ({ choices: [{ message: { content: "ok" } }] }),
          text: async () => "",
        });
      globalThis.fetch = fetchMock;
      const svc = new AIService(makeConfig({ maxConcurrent: 1 }));
      (svc as any).maxRetries = 0;

      await expect(svc.complete({ messages: [{ role: "user", content: "trip degraded" }] })).rejects.toThrow();

      const p1 = svc.complete({ messages: [{ role: "user", content: "a" }] });
      const p2 = svc.complete({ messages: [{ role: "user", content: "b" }] });

      await vi.runOnlyPendingTimersAsync();
      await p1;
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(4900);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(200);
      await p2;
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});
