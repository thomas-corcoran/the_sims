import type { SimAgent, WorldState } from "../sim/types";
import type { AIService } from "./aiService";
import type { LLMDecision, LLMMessage, MemoryEntry, SimAIState } from "./types";
import { MEMORY_LIMIT } from "./types";
import { getPersonalityPrompt } from "./personalities";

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
        conversationCooldownMs: 0,
      };
      this.simStates.set(simId, state);
    }
    return state;
  }

  addMemory(simId: string, text: string): void {
    const state = this.getSimAIState(simId);
    const tick = this.worldStateGetter ? this.worldStateGetter().simTimeMs : Date.now();
    state.memory.push({ tick, text });
    if (state.memory.length > MEMORY_LIMIT) {
      state.memory.shift();
    }
  }

  async decideAction(simId: string): Promise<LLMDecision | null> {
    if (!this.aiService.isConfigured()) return null;

    const aiState = this.getSimAIState(simId);
    if (aiState.pendingDecision) return null;

    const worldState = this.worldStateGetter?.();
    if (!worldState) return null;

    const sim = worldState.sims.find((s) => s.id === simId);
    if (!sim) return null;

    const stateText = this.stateRenderer?.() ?? "No world state available.";

    aiState.pendingDecision = true;

    try {
      const messages = this.buildMessages(sim, aiState, stateText, worldState);
      const response = await this.aiService.complete({ messages, temperature: 0.85, max_tokens: 250 });
      const decision = this.parseDecision(response.content, worldState);

      if (decision) {
        aiState.lastDecision = decision;
        this.addMemory(simId, `Decided: ${decision.action}${decision.targetObjectId ? ` → ${decision.targetObjectId}` : ""}${decision.targetSimId ? ` → talk to ${decision.targetSimId}` : ""} (${decision.thought})`);
      }

      return decision;
    } catch (error) {
      console.warn(`[LLMBrain] Error for ${simId}:`, error);
      return null;
    } finally {
      aiState.pendingDecision = false;
      aiState.lastLLMRequestMs = Date.now();
    }
  }

  private buildMessages(sim: SimAgent, aiState: SimAIState, stateText: string, worldState: WorldState): LLMMessage[] {
    const systemPrompt = getPersonalityPrompt(sim.traitId, sim.name);

    const objectList = worldState.objects
      .map((o) => `  ${o.id} (${o.type}, "${o.label}")${o.occupiedBy ? ` [occupied by ${o.occupiedBy}]` : " [free]"}`)
      .join("\n");

    const simList = worldState.sims
      .filter((s) => s.id !== sim.id)
      .map((s) => `  ${s.id} ("${s.name}", mood: ${s.mood})`)
      .join("\n");

    const memoryText = aiState.memory.length > 0
      ? "Your recent memory:\n" + aiState.memory.map((m) => `- ${m.text}`).join("\n")
      : "No recent memories.";

    const userContent = `Current world state:
${stateText}

Available objects:
${objectList}

Other sims:
${simList}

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

Pick the action that makes most sense for your personality and current needs. If a need is below 30, it's getting urgent. Below 15 is an emergency.`;

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ];
  }

  private parseDecision(content: string, worldState: WorldState): LLMDecision | null {
    try {
      // Extract JSON from potential markdown code blocks
      let jsonStr = content.trim();
      const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlockMatch) {
        jsonStr = codeBlockMatch[1].trim();
      }

      // Try to find JSON object in the response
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
