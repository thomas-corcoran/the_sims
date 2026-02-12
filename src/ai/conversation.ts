import type { WorldState } from "../sim/types";
import type { AIService } from "./aiService";
import type { ActiveConversation, ConversationExchange, LLMMessage } from "./types";
import { getPersonalityPrompt } from "./personalities";
import type { LLMBrain } from "./llmBrain";

export class ConversationSystem {
  private readonly aiService: AIService;
  private readonly brain: LLMBrain;
  private readonly conversations: ActiveConversation[] = [];
  private worldStateGetter: (() => WorldState) | null = null;
  private eventCallback: ((text: string) => void) | null = null;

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

  getActiveConversation(simId: string): ActiveConversation | undefined {
    return this.conversations.find((c) => (c.simA === simId || c.simB === simId) && c.exchanges.length < c.maxExchanges);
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

    const maxExchanges = 2 + Math.floor(Math.random() * 3); // 2-4 exchanges

    const conversation: ActiveConversation = {
      simA: simAId,
      simB: simBId,
      exchanges: [],
      maxExchanges,
      pendingTurn: simAId,
      resolving: false,
    };

    this.conversations.push(conversation);

    // Generate opening line
    const opening = openingMessage ?? await this.generateLine(simA.id, simA.name, simA.traitId, simB.name, conversation);
    if (opening) {
      conversation.exchanges.push({ speakerId: simAId, speakerName: simA.name, text: opening });
      this.emitDialogue(simA.name, simB.name, opening);
      this.brain.addMemory(simAId, `Said to ${simB.name}: "${opening}"`);
      this.brain.addMemory(simBId, `${simA.name} said to me: "${opening}"`);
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

      conversation.exchanges.push({ speakerId: currentSimId, speakerName: currentSim.name, text: line });
      this.emitDialogue(currentSim.name, otherSim.name, line);
      this.brain.addMemory(currentSimId, `Said to ${otherSim.name}: "${line}"`);
      this.brain.addMemory(otherSimId, `${currentSim.name} said to me: "${line}"`);

      conversation.pendingTurn = otherSimId;

      // Small delay between exchanges
      await this.delay(800);
    }

    // Clean up finished conversation
    const idx = this.conversations.indexOf(conversation);
    if (idx >= 0) this.conversations.splice(idx, 1);
    conversation.resolving = false;
  }

  private async generateLine(
    simId: string,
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

      const isLast = conversation.exchanges.length >= conversation.maxExchanges - 1;

      const userContent = `You are having a conversation with ${otherName}.
${historyText}

${isLast ? "This is the last line of the conversation. Wrap it up naturally." : "Continue the conversation naturally."}

Respond with ONLY your dialogue line. No quotes, no name prefix, no JSON. Just what you say. Keep it under 20 words.`;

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

      // Use memory for the sim
      const _aiState = this.brain.getSimAIState(simId);

      return line || null;
    } catch (error) {
      console.warn(`[Conversation] Error generating line for ${simName}:`, error);
      return null;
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
