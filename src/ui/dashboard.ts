import { NEED_CONFIG, NEEDS, TRAITS } from "../sim/constants";
import type { AIMode, SimAgent, WorldMode, WorldState } from "../sim/types";
import { formatSimClock } from "../sim/utils";
import type { AIConfig } from "../ai/types";
import type { AIService } from "../ai/aiService";
import type { LLMBrain } from "../ai/llmBrain";
import type { ConversationSystem } from "../ai/conversation";
import { getTopRelationshipsForSim } from "../sim/relationships";

interface DashboardActions {
  start: () => void;
  pauseToggle: () => void;
  reset: () => void;
  toggleFullscreen: () => void;
  setSpeed: (speed: number) => void;
  setAIMode: (mode: AIMode) => void;
  updateAIConfig: (config: Partial<AIConfig>) => void;
}

export class DashboardController {
  private readonly startOverlay = this.requireElement<HTMLDivElement>("start-overlay");

  private readonly startBtn = this.requireElement<HTMLButtonElement>("start-btn");

  private readonly pauseBtn = this.requireElement<HTMLButtonElement>("pause-btn");

  private readonly resetBtn = this.requireElement<HTMLButtonElement>("reset-btn");

  private readonly fullscreenBtn = this.requireElement<HTMLButtonElement>("fullscreen-btn");

  private readonly speedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".speed-btn"));

  private readonly worldMode = this.requireElement<HTMLSpanElement>("world-mode");

  private readonly simTime = this.requireElement<HTMLSpanElement>("sim-time");

  private readonly simCount = this.requireElement<HTMLSpanElement>("sim-count");

  private readonly simSpeed = this.requireElement<HTMLSpanElement>("sim-speed");

  private readonly selectedSim = this.requireElement<HTMLDivElement>("selected-sim");

  private readonly portraits = this.optionalElement<HTMLDivElement>("hud-portraits");

  private readonly notifStack = this.optionalElement<HTMLDivElement>("notifications");

  private lastSeenEventId = "";
  private _lastSimHTML = "";
  private _lastPortraitsHTML = "";

  // AI elements
  private readonly aiModeToggle = this.optionalElement<HTMLButtonElement>("ai-mode-toggle");

  private readonly aiStatus = this.optionalElement<HTMLDivElement>("ai-status");

  private readonly aiThinkIntervalMultiplierInput = this.optionalElement<HTMLInputElement>("ai-think-interval-multiplier");

  private aiService: AIService | null = null;

  private llmBrain: LLMBrain | null = null;

  private conversationSystem: ConversationSystem | null = null;

  private currentAIMode: AIMode = "classic";

  setAIService(service: AIService): void {
    this.aiService = service;
    this.syncAIConfigUI();
  }

  setLLMBrain(brain: LLMBrain): void {
    this.llmBrain = brain;
  }

  setConversationSystem(system: ConversationSystem): void {
    this.conversationSystem = system;
  }

  setAIMode(mode: AIMode): void {
    this.currentAIMode = mode;
    this.updateModeToggleLabel();
  }

  bind(actions: DashboardActions): void {
    this.startBtn.addEventListener("click", actions.start);
    this.pauseBtn.addEventListener("click", actions.pauseToggle);
    this.resetBtn.addEventListener("click", actions.reset);
    this.fullscreenBtn.addEventListener("click", actions.toggleFullscreen);
    this.speedButtons.forEach((button) => {
      button.addEventListener("click", () => actions.setSpeed(Number(button.dataset.speed)));
    });

    // Settings modal
    const settingsToggle = this.optionalElement<HTMLButtonElement>("settings-toggle");
    const settingsModal = this.optionalElement<HTMLDivElement>("settings-modal");
    const settingsClose = this.optionalElement<HTMLButtonElement>("settings-close");
    const settingsBackdrop = settingsModal?.querySelector<HTMLDivElement>(".settings-modal-backdrop");
    const toggleSettings = () => settingsModal?.classList.toggle("hidden");
    settingsToggle?.addEventListener("click", toggleSettings);
    settingsClose?.addEventListener("click", toggleSettings);
    settingsBackdrop?.addEventListener("click", toggleSettings);

    // No drawer needed — sim info is in bottom HUD

    // AI bindings
    this.aiModeToggle?.addEventListener("click", () => {
      const newMode: AIMode = this.currentAIMode === "classic" ? "llm" : "classic";
      this.currentAIMode = newMode;
      actions.setAIMode(newMode);
      this.updateModeToggleLabel();
    });

    this.aiThinkIntervalMultiplierInput?.addEventListener("change", () => {
      const value = Number(this.aiThinkIntervalMultiplierInput?.value ?? "1");
      actions.updateAIConfig({ thinkIntervalMultiplier: Number.isFinite(value) && value > 0 ? value : 1 });
    });

    this.syncAIConfigUI();
  }

  render(state: WorldState): void {
    this.worldMode.textContent = state.mode;
    this.simTime.textContent = formatSimClock(state.simTimeMs);
    this.simCount.textContent = String(state.sims.length);
    this.simSpeed.textContent = `${state.speed}x`;
    this.pauseBtn.textContent = state.mode === "running" ? "Pause" : "Resume";

    if (state.mode === "menu") {
      this.startOverlay.classList.remove("hidden");
    } else {
      this.startOverlay.classList.add("hidden");
    }

    this.speedButtons.forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.speed) === state.speed);
    });

    // Render sim portraits (only when changed)
    if (this.portraits) {
      const nextPortraits = state.sims.map((sim) => {
        const isActive = sim.id === state.selectedSimId;
        const moodE = this.moodEmoji(sim.mood);
        return `<div class="portrait ${isActive ? "active" : ""}" data-sim-id="${sim.id}">
          ${isActive ? '<span class="portrait-plumbob">💎</span>' : ""}
          ${sim.name.slice(0, 1).toUpperCase()}
          <span class="portrait-mood">${moodE}</span>
        </div>`;
      }).join("");
      if (this._lastPortraitsHTML !== nextPortraits) {
        this._lastPortraitsHTML = nextPortraits;
        this.portraits.innerHTML = nextPortraits;
      }
    }

    const selected = state.sims.find((sim) => sim.id === state.selectedSimId);
    const nextSimHTML = selected
      ? this.renderSelectedSim(selected, state)
      : '<p class="hud-sim-empty">Click a sim</p>';
    if (this._lastSimHTML !== nextSimHTML) {
      this._lastSimHTML = nextSimHTML;
      this.selectedSim.innerHTML = nextSimHTML;
    }

    // Push new events as floating notifications
    // Events are newest-first (unshift), so scan from index 0
    if (this.notifStack && state.events.length > 0) {
      const newEvents: typeof state.events = [];
      for (const event of state.events) {
        if (event.id === this.lastSeenEventId) break;
        newEvents.push(event);
      }
      // Show up to 3 newest (in chronological order)
      for (const event of newEvents.slice(0, 3).reverse()) {
        this.pushNotification(event.text, formatSimClock(event.atMs));
      }
      if (state.events.length > 0) {
        this.lastSeenEventId = state.events[0].id;
      }
    }

    // Update AI status
    this.updateAIStatus(state);
  }

  private renderSelectedSim(sim: SimAgent, state: WorldState): string {
    const trait = TRAITS.find((candidate) => candidate.id === sim.traitId);
    const taskLabel = sim.brain.task ? `${sim.brain.task.kind} (${sim.brain.task.stage})` : "idle";

    const llmBadge = sim.brain.aiMode === "llm"
      ? `<span class="llm-badge llm-${sim.brain.llmStatus}">${sim.brain.llmStatus === "thinking" ? "thinking..." : sim.brain.llmStatus === "error" ? "error" : "LLM"}</span>`
      : "";

    const profile = sim.profile;
    const profileChips = [
      profile?.likes?.length ? `❤️ ${profile.likes.slice(0, 2).join(" • ")}` : "",
      profile?.dislikes?.length ? `🚫 ${profile.dislikes.slice(0, 2).join(" • ")}` : "",
      profile?.habits?.length ? `🔁 ${profile.habits.slice(0, 2).join(" • ")}` : "",
    ].filter(Boolean).map((line) => `<div class="sim-chip">${line}</div>`).join("");

    const relationships = getTopRelationshipsForSim(state.relationships, state.sims, sim.id, 5);
    const friend = relationships.find((entry) => entry.value > 0);
    const rival = [...relationships].sort((a, b) => a.value - b.value).find((entry) => entry.value < 0);
    const nameFor = (simId: string) => state.sims.find((candidate) => candidate.id === simId)?.name ?? simId;

    const needsBars = NEEDS.map((need) => {
      const value = Math.round(sim.needs[need]);
      const color = value > 50 ? NEED_CONFIG[need].color : value > 25 ? "var(--yellow)" : "var(--red)";
      return `<div class="need-col">
        <div class="need-col-bar"><div class="need-col-fill" style="height:${value}%; background:${color}"></div></div>
        <span class="need-col-label">${NEED_CONFIG[need].label.slice(0, 3)}</span>
      </div>`;
    }).join("");

    const activityItems: Array<{ kind: string; tag: string; text: string; pulse?: boolean }> = [];
    activityItems.push({ kind: "now", tag: "Now", text: `${taskLabel} · ${sim.brain.thought}`, pulse: true });

    if (friend) activityItems.push({ kind: "bond", tag: "Bond", text: `Closest friend: ${nameFor(friend.simId)} (${friend.value})` });
    if (rival) activityItems.push({ kind: "friction", tag: "Friction", text: `Top rival: ${nameFor(rival.simId)} (${rival.value})` });

    if (this.conversationSystem) {
      const convo = this.conversationSystem.getActiveConversation(sim.id) ?? this.conversationSystem.getRecentConversation(sim.id);
      if (convo?.exchanges?.length) {
        const recent = convo.exchanges.slice(-4);
        for (const ex of recent) {
          activityItems.push({ kind: "chat", tag: "💬", text: `<strong>${nameFor(ex.speakerId)}:</strong> ${ex.text}` });
        }
      }
    }

    if (this.llmBrain) {
      const aiState = this.llmBrain.getSimAIState(sim.id);
      for (const mem of aiState.memory.slice(-4).reverse()) {
        const kind = mem.summary ? "memory-summary" : `memory-${mem.type}`;
        const tag = mem.summary ? "Σ" : mem.type.slice(0, 1).toUpperCase();
        activityItems.push({ kind, tag, text: mem.text });
      }
    }

    const activityHtml = activityItems.slice(0, 10)
      .map((item) => `<div class="activity-item activity-${item.kind}${item.pulse ? " activity-pulse" : ""}"><span class="activity-tag">${item.tag}</span><span>${item.text}</span></div>`)
      .join("");

    return `
      <div class="needs-bars">${needsBars}</div>
      <div class="sim-info">
        <div class="sim-info-name">${sim.name} ${llmBadge}</div>
        <div class="sim-info-trait">${trait?.label ?? sim.traitId}${profile?.aspiration ? ` · 🎯 ${profile.aspiration}` : ""}</div>
        <div class="sim-info-thought">"${sim.brain.thought}"</div>
        <div class="sim-info-row">
          <span class="sim-info-action">${taskLabel}</span>
          <button class="chat-btn-big" data-sim-id="${sim.id}" data-sim-name="${sim.name}">💬 Chat</button>
        </div>
        <div class="sim-main-row">
          <div class="sim-meta">
            ${profile?.background ? `<div class="sim-meta-line"><strong>Background:</strong> ${profile.background}</div>` : ""}
            ${profile?.personality ? `<div class="sim-meta-line"><strong>Personality:</strong> ${profile.personality}</div>` : ""}
            <div class="sim-chip-row">${profileChips || "<div class='sim-chip'>No profile traits yet</div>"}</div>
          </div>
          <div class="activity-tray">
            <div class="activity-header">Activity Feed</div>
            <div class="activity-scroll">${activityHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  private updateAIStatus(state: WorldState): void {
    if (!this.aiStatus || !this.aiService) return;

    const thinkingSims = state.sims.filter((s) => s.brain.llmStatus === "thinking").map((s) => s.name);
    const configured = this.aiService.isConfigured();
    const mode = this.currentAIMode;

    if (mode !== "llm") {
      this.aiStatus.innerHTML = `Mode: <strong>CLASSIC</strong> <span class="ai-pill">LLM disabled</span>`;
      return;
    }

    const health = this.aiService.getHealth();
    const coolingSims = this.llmBrain
      ? state.sims
        .map((sim) => ({ name: sim.name, remaining: this.llmBrain?.getCooldownRemainingMs(sim.id) ?? 0 }))
        .filter((s) => s.remaining > 0)
      : [];

    const rows: string[] = [];
    rows.push(`<div><strong>Mode:</strong> LLM ${configured ? '<span class="ai-pill ok">Connected</span>' : '<span class="ai-pill warn">Connecting...</span>'}</div>`);
    rows.push(`<div><strong>Usage:</strong> ${this.aiService.totalRequests} req · ${this.aiService.totalErrors} err</div>`);

    if (health.pausedUntilMs > 0) {
      const sec = Math.ceil(health.pausedUntilMs / 1000);
      rows.push(`<div><strong>Status:</strong> <span class="ai-pill warn">Rate limited · breaker L${health.breakerLevel}</span> resumes in ${sec}s</div>`);
      rows.push("<div><strong>Fallback:</strong> classic behavior active</div>");
    } else if (health.degraded) {
      rows.push('<div><strong>Status:</strong> <span class="ai-pill warn">Provider degraded</span> global throttle active</div>');
    } else {
      rows.push('<div><strong>Status:</strong> <span class="ai-pill ok">Healthy</span></div>');
    }

    if (coolingSims.length > 0) {
      const labels = coolingSims.slice(0, 2).map((s) => `${s.name} ${Math.ceil(s.remaining / 1000)}s`).join(", ");
      rows.push(`<div><strong>Cooldowns:</strong> ${labels}</div>`);
    }

    if (thinkingSims.length > 0) {
      rows.push(`<div><strong>Thinking:</strong> ${thinkingSims.join(", ")}</div>`);
    }

    this.aiStatus.innerHTML = rows.join("");
  }

  private syncAIConfigUI(): void {
    if (!this.aiService) return;
    const config = this.aiService.getConfig();
    if (this.aiThinkIntervalMultiplierInput) {
      this.aiThinkIntervalMultiplierInput.value = String(config.thinkIntervalMultiplier ?? 1);
    }
    this.updateModeToggleLabel();
  }

  private updateModeToggleLabel(): void {
    if (this.aiModeToggle) {
      this.aiModeToggle.textContent = this.currentAIMode === "classic" ? "Switch to LLM" : "Switch to Classic";
      this.aiModeToggle.classList.toggle("active", this.currentAIMode === "llm");
    }
  }

  private pushNotification(text: string, time: string): void {
    if (!this.notifStack) return;
    const cls = text.includes("says") || text.includes("conversation") ? "notif-convo"
      : text.includes("thinks") || text.includes("decided") ? "notif-thought"
      : text.includes("relationship") || text.includes("friend") ? "notif-relationship"
      : "";
    const el = document.createElement("div");
    el.className = `notif ${cls}`;
    el.innerHTML = `<span class="notif-time">${time}</span>${text}`;
    this.notifStack.appendChild(el);

    // Auto-remove after 12s
    setTimeout(() => {
      el.classList.add("fade-out");
      setTimeout(() => el.remove(), 400);
    }, 12000);

    // Cap visible notifications at 3
    while (this.notifStack.children.length > 3) {
      this.notifStack.firstElementChild?.remove();
    }
  }

  private moodEmoji(mood: string): string {
    const map: Record<string, string> = { great: "😊", good: "🙂", neutral: "😐", bad: "😟", awful: "😰" };
    return map[mood] ?? "🙂";
  }

  private requireElement<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Missing required element #${id}`);
    }
    return element as T;
  }

  private optionalElement<T extends HTMLElement>(id: string): T | null {
    return document.getElementById(id) as T | null;
  }
}

export function isGameplayMode(mode: WorldMode): boolean {
  return mode === "running" || mode === "paused";
}
