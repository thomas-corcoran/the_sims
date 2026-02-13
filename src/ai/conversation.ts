import type { WorldState } from "../sim/types";
import type { AIService } from "./aiService";
import type { ActiveConversation, LLMMessage } from "./types";
import { getPersonalityPrompt } from "./personalities";
import type { LLMBrain } from "./llmBrain";

export class ConversationSystem {
  private readonly aiService: AIService;
  private readonly brain: LLMBrain;
  private readonly conversations: ActiveConversation[] = [];
  private readonly recentlyCompleted: ActiveConversation[] = [];
  private worldStateGetter: (() => WorldState) | null = null;
  private eventCallback: ((text: string) => void) | null = null;
  private relationshipAdjuster: ((simAId: string, simBId: string, delta: number, reason?: string) => number) | null = null;
  private moodBooster: ((simId: string, boost: number) => void) | null = null;

  constructor(aiService: AIService, brain: LLMBrain) {
    this.aiService = aiService;
    this.brain = brain;
  }

  setWorldStateGetter(getter: () => WorldState): void {
    this.worldStateGetter = getter;
  }

  setEventCallback(callback: (text: string) => void): void {
    this.eventCallback = callback;
  }

  setRelationshipAdjuster(adjuster: (simAId: string, simBId: string, delta: number, reason?: string) => number): void {
    this.relationshipAdjuster = adjuster;
  }

  setMoodBooster(booster: (simId: string, boost: number) => void): void {
    this.moodBooster = booster;
  }

  getActiveConversation(simId: string): ActiveConversation | undefined {
    return this.conversations.find((c) => (c.simA === simId || c.simB === simId) && c.exchanges.length < c.maxExchanges);
  }

  /** Return all active (in-progress) conversations */
  getActiveConversations(): ActiveConversation[] {
    return this.conversations.filter((c) => c.exchanges.length < c.maxExchanges || c.resolving);
  }

  /** Return the last completed conversation involving simId (kept for transcript view) */
  getRecentConversation(simId: string): ActiveConversation | undefined {
    return this.recentlyCompleted.find((c) => c.simA === simId || c.simB === simId);
  }

  isInConversation(simId: string): boolean {
    return this.conversations.some(
      (c) => (c.simA === simId || c.simB === simId) && c.exchanges.length < c.maxExchanges
    );
  }

  async startConversation(simAId: string, simBId: string, openingMessage?: string): Promise<void> {
    if (this.isInConversation(simAId) || this.isInConversation(simBId)) return;
    if (!this.aiService.isConfigured()) return;

    const worldState = this.worldStateGetter?.();
    if (!worldState) return;

    const simA = worldState.sims.find((s) => s.id === simAId);
    const simB = worldState.sims.find((s) => s.id === simBId);
    if (!simA || !simB) return;

    const conversation: ActiveConversation = {
      simA: simAId,
      simB: simBId,
      exchanges: [],
      maxExchanges: 20, // hard safety cap
      pendingTurn: simAId,
      resolving: false,
    };

    this.conversations.push(conversation);

    // Generate opening line
    const opening = openingMessage ?? await this.generateLine(simA.id, simA.name, simA.traitId, simB.name, conversation);
    if (opening) {
      conversation.exchanges.push({ speakerId: simAId, speakerName: simA.name, text: opening });
      this.emitDialogue(simA.name, simB.name, opening);
      this.brain.addMemory(simAId, `Said to ${simB.name}: "${opening}"`, "conversation");
      this.brain.addMemory(simBId, `${simA.name} said to me: "${opening}"`, "conversation");
      conversation.pendingTurn = simBId;
    }

    // Drive the rest of the conversation
    this.driveConversation(conversation);
  }

  private async driveConversation(conversation: ActiveConversation): Promise<void> {
    if (conversation.resolving) return;
    conversation.resolving = true;

    const worldState = this.worldStateGetter?.();
    if (!worldState) {
      conversation.resolving = false;
      return;
    }

    while (conversation.exchanges.length < conversation.maxExchanges) {
      const currentSimId = conversation.pendingTurn;
      const currentSim = worldState.sims.find((s) => s.id === currentSimId);
      const otherSimId = currentSimId === conversation.simA ? conversation.simB : conversation.simA;
      const otherSim = worldState.sims.find((s) => s.id === otherSimId);

      if (!currentSim || !otherSim) break;

      const line = await this.generateLine(
        currentSim.id,
        currentSim.name,
        currentSim.traitId,
        otherSim.name,
        conversation
      );

      if (!line) break;

      // Check if the sim wants to end the conversation
      const wantsToEnd = line.includes("[END]");
      const cleanLine = line.replace(/\s*\[END\]\s*/g, "").trim();

      if (cleanLine) {
        conversation.exchanges.push({ speakerId: currentSimId, speakerName: currentSim.name, text: cleanLine });
        this.emitDialogue(currentSim.name, otherSim.name, cleanLine);
        this.brain.addMemory(currentSimId, `Said to ${otherSim.name}: "${cleanLine}"`, "conversation");
        this.brain.addMemory(otherSimId, `${currentSim.name} said to me: "${cleanLine}"`, "conversation");
      }

      if (wantsToEnd) break;

      conversation.pendingTurn = otherSimId;

      // Small delay between exchanges
      await this.delay(1200);
    }

    await this.applyRelationshipOutcome(conversation);

    // Save to recently completed (keep last 6)
    this.recentlyCompleted.unshift({ ...conversation, resolving: false });
    if (this.recentlyCompleted.length > 6) this.recentlyCompleted.length = 6;

    // Clean up finished conversation
    const idx = this.conversations.indexOf(conversation);
    if (idx >= 0) this.conversations.splice(idx, 1);
    conversation.resolving = false;
  }

  private async generateLine(
    _simId: string,
    simName: string,
    traitId: string,
    otherName: string,
    conversation: ActiveConversation
  ): Promise<string | null> {
    try {
      const systemPrompt = getPersonalityPrompt(traitId, simName);

      const historyText = conversation.exchanges.length > 0
        ? "Conversation so far:\n" + conversation.exchanges.map((e) => `${e.speakerName}: "${e.text}"`).join("\n")
        : "This is the start of the conversation.";

      const exchangeCount = conversation.exchanges.length;

      const userContent = `You are having a conversation with ${otherName}.
${historyText}

Continue the conversation naturally. If the conversation has reached a natural stopping point (goodbye, topic exhausted, awkward silence, you want to leave), end your line with [END].

${exchangeCount >= 6 ? "The conversation has been going on a while — consider wrapping up unless it's really engaging." : ""}

Respond with ONLY your dialogue line. No quotes, no name prefix, no JSON. Just what you say. Keep it under 20 words. Append [END] if you want to end the conversation.`;

      const messages: LLMMessage[] = [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ];

      const response = await this.aiService.complete({ messages, temperature: 0.9, max_tokens: 60 });
      let line = response.content.trim();

      // Strip any accidental name prefixes or quotes
      line = line.replace(/^["']|["']$/g, "");
      line = line.replace(new RegExp(`^${simName}:\\s*`, "i"), "");
      line = line.replace(/^["']|["']$/g, "");

      return line || null;
    } catch (error) {
      console.warn(`[Conversation] Error generating line for ${simName}:`, error);
      return null;
    }
  }

  private async applyRelationshipOutcome(conversation: ActiveConversation): Promise<void> {
    if (!this.relationshipAdjuster || conversation.exchanges.length === 0) {
      return;
    }

    const worldState = this.worldStateGetter?.();
    const simAName = worldState?.sims.find((s) => s.id === conversation.simA)?.name ?? conversation.simA;
    const simBName = worldState?.sims.find((s) => s.id === conversation.simB)?.name ?? conversation.simB;

    // Ask the LLM to judge the conversation
    let delta = 0;
    try {
      const transcript = conversation.exchanges.map((e) => `${e.speakerName}: "${e.text}"`).join("\n");
      const response = await this.aiService.complete({
        messages: [
          { role: "system", content: "You judge conversations between sims. Respond with ONLY a JSON object." },
          { role: "user", content: `Rate this conversation between ${simAName} and ${simBName}:\n\n${transcript}\n\nRespond with ONLY: {"delta": number, "reason": "brief reason"}\n\ndelta should be between -10 and +10:\n- Positive = they bonded, had fun, connected\n- Negative = awkward, hostile, boring\n- Zero = neutral, forgettable` },
        ],
        temperature: 0.3,
        max_tokens: 60,
      });
      const match = response.content.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.delta === "number") {
          delta = Math.max(-10, Math.min(10, Math.round(parsed.delta)));
        }
      }
    } catch {
      // Fallback: small positive for completing a conversation
      delta = conversation.exchanges.length >= 3 ? 2 : 1;
    }

    if (delta !== 0) {
      const next = this.relationshipAdjuster(conversation.simA, conversation.simB, delta, `conversation`);
      this.brain.addMemory(conversation.simA, `Relationship with ${simBName} shifted by ${delta} (now ${next}).`, "relationship");
      this.brain.addMemory(conversation.simB, `Relationship with ${simAName} shifted by ${delta} (now ${next}).`, "relationship");
    }

    // Apply mood boost to both sims based on how the convo went
    if (this.moodBooster) {
      const moodDelta = delta * 1.5; // good convo = happy, bad convo = sad
      this.moodBooster(conversation.simA, moodDelta);
      this.moodBooster(conversation.simB, moodDelta);
    }
  }

  private emitDialogue(speakerName: string, listenerName: string, text: string): void {
    if (this.eventCallback) {
      this.eventCallback(`💬 ${speakerName} → ${listenerName}: "${text}"`);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
