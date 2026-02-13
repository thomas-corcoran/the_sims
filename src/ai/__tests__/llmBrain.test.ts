import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { LLMBrain } from "../llmBrain";
import { AIService } from "../aiService";
import type { WorldState } from "../../sim/types";
import { MEMORY_LIMIT } from "../types";
import { initializeRelationships } from "../../sim/relationships";

function makeWorldState(): WorldState {
  return {
    coordinateSystem: "Origin at top-left",
    mode: "running",
    speed: 1,
    simTimeMs: 60000,
    rooms: [],
    objects: [
      { id: "fridge-main", type: "fridge", label: "Fridge", x: 100, y: 100, radius: 28, color: "#fff", occupiedBy: null },
      { id: "tv-main", type: "tv", label: "TV", x: 200, y: 200, radius: 30, color: "#fff", occupiedBy: null },
    ],
    sims: [
      makeSim("sim-1", "Mina"),
      makeSim("sim-2", "Jonas"),
    ],
    selectedSimId: "sim-1",
    events: [],
    relationships: initializeRelationships([makeSim("sim-1", "Mina"), makeSim("sim-2", "Jonas")]),
  };
}

function makeSim(id: string, name: string) {
  return {
    id, name, color: "#f00", x: 150, y: 150, vx: 0, vy: 0, radius: 14,
    traitId: "foodie",
    needs: { hunger: 50, energy: 50, hygiene: 50, fun: 50, social: 50, bladder: 50 },
    mood: "Calm",
    brain: { thought: "", rethinkMs: 0, lastAnnouncedTask: "", task: null, aiMode: "classic" as const, llmStatus: "idle" as const },
  };
}

function makeBrain() {
  const svc = new AIService({ apiKey: "", provider: "openai", model: "test", baseUrl: "", maxConcurrent: 2, requestDelayMs: 0, thinkIntervalMultiplier: 1 });
  const brain = new LLMBrain(svc);
  const ws = makeWorldState();
  brain.setWorldStateGetter(() => ws);
  return { brain, worldState: ws, service: svc };
}

function callParseDecision(brain: LLMBrain, content: string, worldState: WorldState) {
  return (brain as any)["parseDecision"](content, worldState);
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LLMBrain parseDecision", () => {
  it("parses valid JSON", () => {
    const { brain, worldState } = makeBrain();
    const result = callParseDecision(brain, '{"action":"use_object","targetObjectId":"fridge-main","thought":"hungry"}', worldState);
    expect(result).not.toBeNull();
    expect(result.action).toBe("use_object");
    expect(result.targetObjectId).toBe("fridge-main");
  });

  it("parses JSON in markdown code blocks", () => {
    const { brain, worldState } = makeBrain();
    const content = '```json\n{"action":"wander","thought":"exploring"}\n```';
    const result = callParseDecision(brain, content, worldState);
    expect(result).not.toBeNull();
    expect(result.action).toBe("wander");
  });

  it("returns null for invalid JSON", () => {
    const { brain, worldState } = makeBrain();
    expect(callParseDecision(brain, "not json at all", worldState)).toBeNull();
  });

  it("validates object IDs exist in world state", () => {
    const { brain, worldState } = makeBrain();
    const result = callParseDecision(brain, '{"action":"use_object","targetObjectId":"nonexistent","thought":"hmm"}', worldState);
    expect(result).toBeNull();
  });

  it("validates sim IDs for talk action", () => {
    const { brain, worldState } = makeBrain();
    const valid = callParseDecision(brain, '{"action":"talk","targetSimId":"sim-2","thought":"hi"}', worldState);
    expect(valid).not.toBeNull();
    const invalid = callParseDecision(brain, '{"action":"talk","targetSimId":"sim-999","thought":"hi"}', worldState);
    expect(invalid).toBeNull();
  });
});

describe("LLMBrain memory", () => {
  it("addMemory stores typed entries", () => {
    const { brain } = makeBrain();
    brain.addMemory("sim-1", "ate food", "action");
    const state = brain.getSimAIState("sim-1");
    expect(state.memory).toHaveLength(1);
    expect(state.memory[0].text).toBe("ate food");
    expect(state.memory[0].type).toBe("action");
  });

  it("keeps max memory size and compresses older entries", () => {
    const { brain } = makeBrain();
    for (let i = 0; i < MEMORY_LIMIT + 12; i++) {
      const type = i % 2 === 0 ? "conversation" : "event";
      brain.addMemory("sim-1", `entry-${i}`, type);
    }
    const state = brain.getSimAIState("sim-1");
    expect(state.memory.length).toBeLessThanOrEqual(MEMORY_LIMIT);
    expect(state.memory.some((entry) => entry.summary)).toBe(true);
    expect(state.memory[state.memory.length - 1].text).toContain(`entry-${MEMORY_LIMIT + 11}`);
  });

  it("retrieves relevant memories via keyword + recency", () => {
    const { brain } = makeBrain();
    brain.addMemory("sim-1", "Said to Jonas: let's watch TV", "conversation");
    brain.addMemory("sim-1", "Ate from the fridge", "action");
    brain.addMemory("sim-1", "Relationship with Jonas improved", "relationship");

    const relevant = brain.getRelevantMemories("sim-1", "social with jonas", 2);
    expect(relevant).toHaveLength(2);
    expect(relevant[0].text.toLowerCase()).toContain("jonas");
  });

  it("stores why memories used for the last decision", async () => {
    const { brain, service } = makeBrain();
    vi.spyOn(service, "isConfigured").mockReturnValue(true);
    vi.spyOn(service, "complete").mockResolvedValue({
      content: '{"action":"use_object","targetObjectId":"fridge-main","thought":"Need food"}',
    });

    brain.addMemory("sim-1", "I am starving", "event");
    const decision = await brain.decideAction("sim-1");

    expect(decision).not.toBeNull();
    const state = brain.getSimAIState("sim-1");
    expect(state.lastDecisionWhyMemories.length).toBeGreaterThan(0);
    expect(state.lastDecisionWhyMemories[0].text).toContain("starving");
  });

  it("applies stronger per-sim cooldown with exponential cap", async () => {
    vi.useFakeTimers();
    const { brain, service } = makeBrain();
    vi.spyOn(service, "isConfigured").mockReturnValue(true);
    vi.spyOn(service, "getHealth").mockReturnValue({ degraded: false, pausedUntilMs: 0, reason: null, retryCount: 0, breakerLevel: 0 });
    vi.spyOn(service, "complete").mockRejectedValue(new Error("429 rate limit"));

    await brain.decideAction("sim-1");
    await brain.decideAction("sim-1");

    let remaining = brain.getCooldownRemainingMs("sim-1");
    expect(remaining).toBeGreaterThanOrEqual(60_000);

    vi.advanceTimersByTime(remaining + 5);
    await brain.decideAction("sim-1");
    remaining = brain.getCooldownRemainingMs("sim-1");
    expect(remaining).toBeGreaterThanOrEqual(120_000);
    expect(remaining).toBeLessThanOrEqual(300_000);
  });

  it("suppresses duplicate per-sim warnings for 60s", async () => {
    vi.useFakeTimers();
    const { brain, service } = makeBrain();
    vi.spyOn(service, "isConfigured").mockReturnValue(true);
    vi.spyOn(service, "getHealth").mockReturnValue({ degraded: false, pausedUntilMs: 0, reason: null, retryCount: 0, breakerLevel: 0 });
    vi.spyOn(service, "complete").mockRejectedValue(new Error("429 rate limit"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await brain.decideAction("sim-1");
    await brain.decideAction("sim-1");
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const cooldown = brain.getCooldownRemainingMs("sim-1");
    vi.advanceTimersByTime(cooldown + 60_100);
    await brain.decideAction("sim-1");
    expect(warnSpy).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });
});
