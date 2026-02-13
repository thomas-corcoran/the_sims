/**
 * SimChat — Let players talk directly to individual sims.
 * 
 * Each sim responds in character based on:
 * - Their personality and traits
 * - Current needs and mood
 * - What they're currently doing
 * - Their memories and relationships
 * - Recent events they witnessed
 */

import type { AIService } from "./aiService";
import type { LLMBrain } from "./llmBrain";
import type { SimAgent, WorldState } from "../sim/types";
import { TRAITS, NEED_CONFIG, NEEDS } from "../sim/constants";
import { getTopRelationshipsForSim } from "../sim/relationships";

export interface ChatMessage {
  role: "user" | "sim";
  text: string;
  timestamp: number;
}

export class SimChatService {
  /** Per-sim chat history */
  private histories = new Map<string, ChatMessage[]>();

  constructor(
    private readonly aiService: AIService,
    private readonly llmBrain: LLMBrain | null,
  ) {}

  getHistory(simId: string): ChatMessage[] {
    return this.histories.get(simId) ?? [];
  }

  clearHistory(simId: string): void {
    this.histories.delete(simId);
  }

  async sendMessage(
    simId: string,
    userMessage: string,
    state: WorldState,
  ): Promise<string> {
    const sim = state.sims.find((s) => s.id === simId);
    if (!sim) return "...";

    // Get or create history
    if (!this.histories.has(simId)) {
      this.histories.set(simId, []);
    }
    const history = this.histories.get(simId)!;

    // Add user message
    history.push({ role: "user", text: userMessage, timestamp: Date.now() });

    // Build the prompt
    const systemPrompt = this.buildSystemPrompt(sim, state);
    const messages = this.buildMessages(history);

    try {
      const llmMessages = [
        { role: "system" as const, content: systemPrompt },
        ...messages,
      ];
      const result = await this.aiService.complete({
        messages: llmMessages,
        temperature: 0.85,
        max_tokens: 150,
      });
      const response = result.content;
      
      // Add sim response
      history.push({ role: "sim", text: response, timestamp: Date.now() });

      // Store the conversation in the sim's memory so it influences future decisions
      if (this.llmBrain) {
        this.llmBrain.addMemory(simId, `Player said to me: "${userMessage}"`, "conversation");
        this.llmBrain.addMemory(simId, `I replied to player: "${response}"`, "conversation");
      }

      // Cap history at 20 messages
      if (history.length > 20) {
        history.splice(0, history.length - 20);
      }

      return response;
    } catch (err) {
      console.error(`[SimChat] LLM error for ${sim.name}:`, err);
      const fallback = this.generateFallbackResponse(sim, userMessage);
      history.push({ role: "sim", text: fallback, timestamp: Date.now() });
      return fallback;
    }
  }

  private buildSystemPrompt(sim: SimAgent, state: WorldState): string {
    const trait = TRAITS.find((t) => t.id === sim.traitId);
    const needsText = NEEDS.map((n) => `${NEED_CONFIG[n].label}: ${Math.round(sim.needs[n])}%`).join(", ");
    const taskText = sim.brain.task
      ? `${sim.brain.task.kind} (${sim.brain.task.stage})`
      : "idle, just hanging out";

    // Relationships
    const rels = getTopRelationshipsForSim(state.relationships, state.sims, sim.id, 5);
    const nameFor = (id: string) => state.sims.find((s) => s.id === id)?.name ?? id;
    const friendsText = rels.filter((r) => r.value > 0).slice(0, 3)
      .map((r) => `${nameFor(r.simId)} (${r.value > 50 ? "close friend" : "friendly"})`).join(", ") || "none yet";
    const rivalsText = rels.filter((r) => r.value < 0).slice(0, 2)
      .map((r) => `${nameFor(r.simId)} (${r.value < -50 ? "enemy" : "annoyed by"})`).join(", ") || "none";

    // Memory from LLM brain
    let memoryText = "";
    if (this.llmBrain) {
      const aiState = this.llmBrain.getSimAIState(sim.id);
      if (aiState.memory.length > 0) {
        memoryText = "\n\nRecent memories:\n" + aiState.memory.slice(-6)
          .map((m) => `- ${m.text}`).join("\n");
      }
    }

    // Recent events this sim was involved in
    const recentEvents = state.events.slice(-15)
      .filter((e) => e.text.toLowerCase().includes(sim.name.toLowerCase()))
      .slice(-5)
      .map((e) => `- ${e.text}`).join("\n");
    const eventsText = recentEvents ? `\n\nThings that happened recently:\n${recentEvents}` : "";

    return `You are ${sim.name}, a sim living in a shared house with other autonomous AI sims.

Personality: ${trait?.label ?? sim.traitId}
Current mood: ${sim.mood}
Current thought: "${sim.brain.thought}"
Currently doing: ${taskText}
Needs: ${needsText}

Friends: ${friendsText}
Rivals: ${rivalsText}
${memoryText}${eventsText}

Stay in character. You're a person with feelings, opinions, and a life. Be conversational and natural.
- If your needs are low, mention it naturally ("I'm starving" or "I really need a nap").
- Have opinions about your housemates.
- React to what's happening in the house.
- Keep responses short and punchy (1-3 sentences). You're chatting, not writing an essay.
- Don't break the fourth wall — you don't know you're in a simulation.
- You're talking to the player, who you perceive as a voice in your head / inner conscience / guardian angel.
- If the player suggests you do something (talk to someone, use an object, go somewhere), seriously consider it. You might agree, push back, or negotiate — but you heard them and it sticks in your mind.`;
  }

  private buildMessages(history: ChatMessage[]): Array<{ role: "user" | "assistant"; content: string }> {
    return history.map((msg) => ({
      role: msg.role === "user" ? "user" as const : "assistant" as const,
      content: msg.text,
    }));
  }

  private generateFallbackResponse(sim: SimAgent, _userMessage: string): string {
    const mood = sim.mood.toLowerCase();
    const responses: Record<string, string[]> = {
      happy: ["Life's good right now!", "Can't complain!", "Things are going great!"],
      sad: ["I've been better, honestly.", "Not my best day.", "*sighs* It's fine."],
      angry: ["I don't really want to talk about it.", "Ugh, everything is annoying today.", "Can you just... not right now?"],
      bored: ["Nothing interesting is happening.", "I'm so bored I could scream.", "Is there anything to DO around here?"],
      calm: ["Just vibing, you know?", "It's a peaceful day.", "Just taking it easy."],
      stressed: ["There's too much going on.", "I can't catch a break.", "I need a minute."],
    };
    const pool = responses[mood] ?? responses.calm!;
    return pool[Math.floor(Math.random() * pool.length)];
  }
}
