export interface AIConfig {
  apiKey: string;
  provider: "openai" | "openrouter" | "gemini" | "local";
  model: string;
  baseUrl: string;
  maxConcurrent: number;
  requestDelayMs: number;
  thinkIntervalMultiplier?: number;
}

export interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMRequest {
  messages: LLMMessage[];
  temperature?: number;
  max_tokens?: number;
}

export interface LLMResponse {
  content: string;
  tokenUsage?: { prompt: number; completion: number };
}

export interface LLMDecision {
  action: "use_object" | "talk" | "wander";
  targetObjectId?: string;
  targetSimId?: string;
  message?: string;
  thought: string;
}

export type MemoryType = "action" | "conversation" | "relationship" | "event";

export interface MemoryEntry {
  tick: number;
  text: string;
  type: MemoryType;
  summary?: boolean;
}

export interface ConversationExchange {
  speakerId: string;
  speakerName: string;
  text: string;
}

export interface ActiveConversation {
  simA: string;
  simB: string;
  exchanges: ConversationExchange[];
  maxExchanges: number;
  pendingTurn: string; // simId whose turn it is
  resolving: boolean;
}

export interface SimAIState {
  memory: MemoryEntry[];
  lastLLMRequestMs: number;
  pendingDecision: boolean;
  lastDecision: LLMDecision | null;
  lastDecisionWhyMemories: MemoryEntry[];
  conversationCooldownMs: number;
  llmFailureCount: number;
  llmCooldownUntilMs: number;
  lastErrorSignature?: string;
  lastErrorAtMs?: number;
}

export type AIBrainFn = (simId: string) => Promise<LLMDecision | null>;

export const DEFAULT_AI_CONFIG: AIConfig = {
  apiKey: "",
  provider: "gemini",
  model: "gemini-2.5-flash",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  maxConcurrent: 2,
  requestDelayMs: 500,
  thinkIntervalMultiplier: 1,
};

export const PROVIDER_PRESETS: Record<string, { baseUrl: string; models: string[] }> = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4-turbo"],
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    models: ["openai/gpt-4o-mini", "anthropic/claude-3.5-sonnet", "meta-llama/llama-3-70b-instruct"],
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-pro"],
  },
  local: {
    baseUrl: "http://localhost:1234/v1",
    models: ["local-model"],
  },
};

export const MEMORY_LIMIT = 30;
export const MEMORY_RECENT_DETAILED = 24;
export const MEMORY_SUMMARY_MAX_LINES = 3;
