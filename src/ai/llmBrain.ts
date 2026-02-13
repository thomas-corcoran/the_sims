import type { SimAgent, WorldState } from "../sim/types";
import type { AIService } from "./aiService";
import type { LLMDecision, LLMMessage, MemoryEntry, MemoryType, SimAIState } from "./types";
import { MEMORY_LIMIT, MEMORY_RECENT_DETAILED, MEMORY_SUMMARY_MAX_LINES } from "./types";
import { getPersonalityPrompt } from "./personalities";
import { getRelationshipValue, getTopRelationshipsForSim } from "../sim/relationships";

export class LLMBrain {
  private readonly aiService: AIService;
  private readonly simStates = new Map<string, SimAIState>();
  private stateRenderer: (() => string) | null = null;
  private worldStateGetter: (() => WorldState) | null = null;

  constructor(aiService: AIService) {
    this.aiService = aiService;
  }

  setStateRenderer(renderer: () => string): void {
    this.stateRenderer = renderer;
  }

  setWorldStateGetter(getter: () => WorldState): void {
    this.worldStateGetter = getter;
  }

  getSimAIState(simId: string): SimAIState {
    let state = this.simStates.get(simId);
    if (!state) {
      state = {
        memory: [],
        lastLLMRequestMs: 0,
        pendingDecision: false,
        lastDecision: null,
        lastDecisionWhyMemories: [],
        conversationCooldownMs: 0,
        llmFailureCount: 0,
        llmCooldownUntilMs: 0,
      };
      this.simStates.set(simId, state);
    }
    return state;
  }

  addMemory(simId: string, text: string, type: MemoryType = "event"): void {
    const state = this.getSimAIState(simId);
    const tick = this.worldStateGetter ? this.worldStateGetter().simTimeMs : Date.now();
    state.memory.push({ tick, text, type });
    this.compressMemoryIfNeeded(state);
  }

  getRelevantMemories(simId: string, context: string, limit = 5): MemoryEntry[] {
    const state = this.getSimAIState(simId);
    if (state.memory.length === 0 || limit <= 0) return [];

    const lower = context.toLowerCase();
    const keywords = lower.match(/[a-z]{3,}/g) ?? [];

    const scored = state.memory.map((memory, idx) => {
      const text = memory.text.toLowerCase();
      const keywordHits = keywords.reduce((sum, keyword) => (text.includes(keyword) ? sum + 1 : sum), 0);
      const recencyBoost = idx / Math.max(1, state.memory.length - 1);
      const summaryPenalty = memory.summary ? -0.2 : 0;
      const score = keywordHits * 3 + recencyBoost + summaryPenalty;
      return { memory, score, idx };
    });

    return scored
      .sort((a, b) => (b.score === a.score ? b.idx - a.idx : b.score - a.score))
      .slice(0, limit)
      .map((entry) => entry.memory);
  }

  async decideAction(simId: string): Promise<LLMDecision | null> {
    if (!this.aiService.isConfigured()) return null;

    const aiState = this.getSimAIState(simId);
    if (aiState.pendingDecision) return null;

    const now = Date.now();
    if (aiState.llmCooldownUntilMs > now) return null;

    const serviceHealth = this.aiService.getHealth();
    if (serviceHealth.pausedUntilMs > 0) return null;

    const worldState = this.worldStateGetter?.();
    if (!worldState) return null;

    const sim = worldState.sims.find((s) => s.id === simId);
    if (!sim) return null;

    const stateText = this.stateRenderer?.() ?? "No world state available.";

    const decisionContext = `${sim.name} ${sim.mood} ${Object.entries(sim.needs).map(([k, v]) => `${k}:${Math.round(Number(v))}`).join(" ")}`;
    const recalledMemories = this.getRelevantMemories(simId, decisionContext, 5);
    aiState.lastDecisionWhyMemories = recalledMemories;

    aiState.pendingDecision = true;

    try {
      const messages = this.buildMessages(sim, aiState, stateText, worldState, recalledMemories);
      const response = await this.aiService.complete({ messages, temperature: 0.85, max_tokens: 250 });
      const decision = this.parseDecision(response.content, worldState);

      if (decision) {
        aiState.lastDecision = decision;
        aiState.llmFailureCount = 0;
        aiState.llmCooldownUntilMs = 0;
        aiState.lastErrorAtMs = 0;
        aiState.lastErrorSignature = undefined;
        this.addMemory(
          simId,
          `Decided: ${decision.action}${decision.targetObjectId ? ` → ${decision.targetObjectId}` : ""}${decision.targetSimId ? ` → talk to ${decision.targetSimId}` : ""} (${decision.thought})`,
          "action",
        );
      }

      return decision;
    } catch (error) {
      const signature = this.errorSignature(error);
      const nowMs = Date.now();
      aiState.llmFailureCount += 1;

      if (aiState.llmFailureCount >= 2) {
        const cooldownBase = this.randomCooldownMs();
        const exponent = Math.max(0, aiState.llmFailureCount - 2);
        const exponential = cooldownBase * (2 ** exponent);
        aiState.llmCooldownUntilMs = nowMs + Math.min(300_000, exponential);
      }

      if (aiState.lastErrorSignature !== signature || !aiState.lastErrorAtMs || nowMs - aiState.lastErrorAtMs > 60_000) {
        console.warn(`[LLMBrain] Error for ${simId}:`, error);
        aiState.lastErrorSignature = signature;
        aiState.lastErrorAtMs = nowMs;
      }

      return null;
    } finally {
      aiState.pendingDecision = false;
      aiState.lastLLMRequestMs = Date.now();
    }
  }

  private compressMemoryIfNeeded(state: SimAIState): void {
    if (state.memory.length <= MEMORY_LIMIT) return;

    const keepRecent = Math.min(MEMORY_RECENT_DETAILED, MEMORY_LIMIT - MEMORY_SUMMARY_MAX_LINES);
    const split = Math.max(0, state.memory.length - keepRecent);
    const older = state.memory.slice(0, split);
    const recent = state.memory.slice(split).filter((entry) => !entry.summary);

    const summaries = this.buildSummaryEntries(older);
    state.memory = [...summaries, ...recent].slice(-MEMORY_LIMIT);
  }

  private buildSummaryEntries(older: MemoryEntry[]): MemoryEntry[] {
    if (older.length === 0) return [];

    const olderDetailed = older.filter((entry) => !entry.summary);
    const source = olderDetailed.length > 0 ? olderDetailed : older;
    const byType: MemoryType[] = ["action", "conversation", "relationship", "event"];
    const lines: MemoryEntry[] = [];

    for (const type of byType) {
      const items = source.filter((entry) => entry.type === type);
      if (items.length === 0) continue;
      const recentTexts = items.slice(-2).map((entry) => entry.text.replace(/\.$/, ""));
      const line = `Earlier ${type}s (${items.length}): ${recentTexts.join("; ")}.`;
      lines.push({ tick: items[items.length - 1].tick, text: line, type, summary: true });
      if (lines.length >= MEMORY_SUMMARY_MAX_LINES) break;
    }

    if (lines.length === 0) {
      lines.push({
        tick: source[source.length - 1].tick,
        text: `Earlier memories compressed (${source.length} entries).`,
        type: "event",
        summary: true,
      });
    }

    return lines;
  }

  private buildMessages(
    sim: SimAgent,
    _aiState: SimAIState,
    stateText: string,
    worldState: WorldState,
    recalledMemories: MemoryEntry[],
  ): LLMMessage[] {
    const systemPrompt = getPersonalityPrompt(sim.traitId, sim.name);

    const objectList = worldState.objects
      .map((o) => `  ${o.id} (${o.type}, "${o.label}")${o.occupiedBy ? ` [occupied by ${o.occupiedBy}]` : " [free]"}`)
      .join("\n");

    const simList = worldState.sims
      .filter((s) => s.id !== sim.id)
      .map((s) => `  ${s.id} ("${s.name}", mood: ${s.mood})`)
      .join("\n");

    const memoryText = recalledMemories.length > 0
      ? "Most relevant memories:\n" + recalledMemories.map((m) => `- [${m.type}] ${m.text}`).join("\n")
      : "No relevant memories recalled.";

    const topRelationships = getTopRelationshipsForSim(worldState.relationships, worldState.sims, sim.id, 5);
    const strongestFriend = topRelationships[0];
    const strongestRival = [...topRelationships].sort((a, b) => a.value - b.value)[0];
    const simRelationshipList = worldState.sims
      .filter((candidate) => candidate.id !== sim.id)
      .map((candidate) => `- ${candidate.id} (${candidate.name}): ${getRelationshipValue(worldState.relationships, sim.id, candidate.id)}`)
      .join("\n");

    const relationshipContext = `Relationship context:
Strongest friend: ${strongestFriend ? `${strongestFriend.simId} (${worldState.sims.find((s) => s.id === strongestFriend.simId)?.name ?? strongestFriend.simId}) = ${strongestFriend.value}` : "none"}
Strongest rival: ${strongestRival ? `${strongestRival.simId} (${worldState.sims.find((s) => s.id === strongestRival.simId)?.name ?? strongestRival.simId}) = ${strongestRival.value}` : "none"}
Relationship values with candidates:
${simRelationshipList || "- none"}`;

    const userContent = `Current world state:
${stateText}

Available objects:
${objectList}

Other sims:
${simList}

${relationshipContext}

Your needs: hunger=${Math.round(sim.needs.hunger)}, energy=${Math.round(sim.needs.energy)}, hygiene=${Math.round(sim.needs.hygiene)}, fun=${Math.round(sim.needs.fun)}, social=${Math.round(sim.needs.social)}, bladder=${Math.round(sim.needs.bladder)}
(0=critical, 100=full. Low values are urgent.)

Your current mood: ${sim.mood}
${sim.brain.task ? `Current task: ${sim.brain.task.kind} (${sim.brain.task.stage})` : "Currently idle."}

${memoryText}

Decide your next action. Respond with ONLY a JSON object:
{
  "action": "use_object" | "talk" | "wander",
  "targetObjectId": "object-id if use_object",
  "targetSimId": "sim-id if talk",
  "message": "what you'd say if talking",
  "thought": "your inner thought (in character, 1 sentence)"
}

Let relationships naturally influence who you talk to (friends for support, rivals for conflict avoidance unless in-character). Pick the action that makes most sense for your personality and current needs. If a need is below 30, it's getting urgent. Below 15 is an emergency.`;

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ];
  }

  getCooldownRemainingMs(simId: string): number {
    const state = this.getSimAIState(simId);
    return Math.max(0, state.llmCooldownUntilMs - Date.now());
  }

  private randomCooldownMs(): number {
    return 60_000 + Math.floor(Math.random() * 120_000);
  }

  private errorSignature(error: unknown): string {
    if (error instanceof Error) return error.message.slice(0, 180);
    return String(error).slice(0, 180);
  }

  private parseDecision(content: string, worldState: WorldState): LLMDecision | null {
    try {
      let jsonStr = content.trim();
      const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlockMatch) {
        jsonStr = codeBlockMatch[1].trim();
      }

      const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;

      const parsed = JSON.parse(jsonMatch[0]);

      const action = parsed.action;
      if (action !== "use_object" && action !== "talk" && action !== "wander") return null;

      const thought = typeof parsed.thought === "string" ? parsed.thought : "...";

      const decision: LLMDecision = { action, thought };

      if (action === "use_object") {
        const targetId = parsed.targetObjectId;
        if (typeof targetId !== "string") return null;
        const obj = worldState.objects.find((o) => o.id === targetId);
        if (!obj) return null;
        decision.targetObjectId = targetId;
      }

      if (action === "talk") {
        const targetSimId = parsed.targetSimId;
        if (typeof targetSimId !== "string") return null;
        const targetSim = worldState.sims.find((s) => s.id === targetSimId);
        if (!targetSim) return null;
        decision.targetSimId = targetSimId;
        decision.message = typeof parsed.message === "string" ? parsed.message : undefined;
      }

      return decision;
    } catch {
      console.warn("[LLMBrain] Failed to parse LLM response:", content.slice(0, 200));
      return null;
    }
  }
}
