import { describe, it, expect, vi } from "vitest";
import { ConversationSystem } from "../conversation";
import { AIService } from "../aiService";
import { LLMBrain } from "../llmBrain";
import type { WorldState } from "../../sim/types";
import { initializeRelationships } from "../../sim/relationships";

function makeSim(id: string, name: string) {
  return {
    id, name, color: "#f00", x: 150, y: 150, vx: 0, vy: 0, radius: 14,
    traitId: "foodie",
    needs: { hunger: 50, energy: 50, hygiene: 50, fun: 50, social: 50, bladder: 50 },
    mood: "Calm",
    brain: { thought: "", rethinkMs: 0, lastAnnouncedTask: "", task: null, aiMode: "classic" as const, llmStatus: "idle" as const },
  };
}

function makeWorldState(): WorldState {
  return {
    coordinateSystem: "Origin at top-left",
    mode: "running",
    speed: 1,
    simTimeMs: 60000,
    rooms: [],
    objects: [],
    sims: [makeSim("sim-1", "Mina"), makeSim("sim-2", "Jonas")],
    selectedSimId: "sim-1",
    events: [],
    relationships: initializeRelationships([makeSim("sim-1", "Mina"), makeSim("sim-2", "Jonas")]),
  };
}

function makeConversationSystem() {
  const svc = new AIService({ apiKey: "test", provider: "openai", model: "test", baseUrl: "http://test", maxConcurrent: 2, requestDelayMs: 0 });
  const brain = new LLMBrain(svc);
  const ws = makeWorldState();
  brain.setWorldStateGetter(() => ws);
  const conv = new ConversationSystem(svc, brain);
  conv.setWorldStateGetter(() => ws);
  return { conv, svc, brain, ws };
}

describe("ConversationSystem", () => {
  it("initially no sim is in conversation", () => {
    const { conv } = makeConversationSystem();
    expect(conv.isInConversation("sim-1")).toBe(false);
    expect(conv.getActiveConversation("sim-1")).toBeUndefined();
  });

  it("startConversation creates a conversation when AI is configured", async () => {
    const { conv } = makeConversationSystem();

    // Mock fetch for the LLM call
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "Hey there!" } }] }),
      text: async () => "",
    });

    // Start conversation - it will run async
    const promise = conv.startConversation("sim-1", "sim-2", "Hello!");
    // After starting, sim should be in conversation
    expect(conv.isInConversation("sim-1")).toBe(true);
    expect(conv.isInConversation("sim-2")).toBe(true);

    // Let it finish (the conversation drives itself with delays)
    await promise;
  });

  it("applies relationship delta from conversation sentiment", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0); // maxExchanges = 2

    const { conv } = makeConversationSystem();
    const adjuster = vi.fn();
    conv.setRelationshipAdjuster(adjuster);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "You are awesome and great!" } }] }),
      text: async () => "",
    });

    await conv.startConversation("sim-1", "sim-2", "I love hanging out with you.");
    await vi.runAllTimersAsync();

    expect(adjuster).toHaveBeenCalled();
    const [, , delta] = adjuster.mock.calls[0];
    expect(delta).toBeGreaterThan(0);

    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
