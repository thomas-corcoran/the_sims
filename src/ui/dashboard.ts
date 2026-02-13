import { NEED_CONFIG, NEEDS, TRAITS } from "../sim/constants";
import type { AIMode, SimAgent, WorldMode, WorldState } from "../sim/types";
import { formatSimClock } from "../sim/utils";
import type { AIConfig } from "../ai/types";
import { PROVIDER_PRESETS } from "../ai/types";
import type { AIService } from "../ai/aiService";
import type { LLMBrain } from "../ai/llmBrain";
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

  private readonly eventLog = this.requireElement<HTMLUListElement>("event-log");

  // AI elements
  private readonly aiModeToggle = this.optionalElement<HTMLButtonElement>("ai-mode-toggle");

  private readonly aiApiKeyInput = this.optionalElement<HTMLInputElement>("ai-api-key");

  private readonly aiProviderSelect = this.optionalElement<HTMLSelectElement>("ai-provider");

  private readonly aiModelSelect = this.optionalElement<HTMLSelectElement>("ai-model");

  private readonly aiStatus = this.optionalElement<HTMLDivElement>("ai-status");

  private readonly aiThinkIntervalMultiplierInput = this.optionalElement<HTMLInputElement>("ai-think-interval-multiplier");

  private aiService: AIService | null = null;

  private llmBrain: LLMBrain | null = null;

  private currentAIMode: AIMode = "classic";

  setAIService(service: AIService): void {
    this.aiService = service;
    this.syncAIConfigUI();
  }

  setLLMBrain(brain: LLMBrain): void {
    this.llmBrain = brain;
  }

  bind(actions: DashboardActions): void {
    this.startBtn.addEventListener("click", actions.start);
    this.pauseBtn.addEventListener("click", actions.pauseToggle);
    this.resetBtn.addEventListener("click", actions.reset);
    this.fullscreenBtn.addEventListener("click", actions.toggleFullscreen);
    this.speedButtons.forEach((button) => {
      button.addEventListener("click", () => actions.setSpeed(Number(button.dataset.speed)));
    });

    // AI bindings
    this.aiModeToggle?.addEventListener("click", () => {
      const newMode: AIMode = this.currentAIMode === "classic" ? "llm" : "classic";
      this.currentAIMode = newMode;
      actions.setAIMode(newMode);
      this.updateModeToggleLabel();
    });

    this.aiApiKeyInput?.addEventListener("change", () => {
      const key = this.aiApiKeyInput?.value.trim() ?? "";
      actions.updateAIConfig({ apiKey: key });
    });

    this.aiProviderSelect?.addEventListener("change", () => {
      const provider = (this.aiProviderSelect?.value ?? "openai") as AIConfig["provider"];
      const preset = PROVIDER_PRESETS[provider];
      if (preset) {
        actions.updateAIConfig({ provider, baseUrl: preset.baseUrl });
        this.populateModels(preset.models);
        if (preset.models.length > 0) {
          actions.updateAIConfig({ model: preset.models[0] });
        }
      }
    });

    this.aiModelSelect?.addEventListener("change", () => {
      const model = this.aiModelSelect?.value ?? "";
      actions.updateAIConfig({ model });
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

    const selected = state.sims.find((sim) => sim.id === state.selectedSimId);
    this.selectedSim.innerHTML = selected ? this.renderSelectedSim(selected, state) : "Click a Sim to inspect its state.";
    this.eventLog.innerHTML = state.events
      .map((event) => `<li>[${formatSimClock(event.atMs)}] ${event.text}</li>`)
      .join("");

    // Update AI status
    this.updateAIStatus(state);
  }

  private renderSelectedSim(sim: SimAgent, state: WorldState): string {
    const trait = TRAITS.find((candidate) => candidate.id === sim.traitId);
    const taskLabel = sim.brain.task ? `${sim.brain.task.kind} (${sim.brain.task.stage})` : "idle";

    const llmBadge = sim.brain.aiMode === "llm"
      ? `<span class="llm-badge llm-${sim.brain.llmStatus}">${sim.brain.llmStatus === "thinking" ? "thinking..." : sim.brain.llmStatus === "error" ? "error" : "LLM"}</span>`
      : "";

    const needs = NEEDS.map((need) => {
      const value = Math.round(sim.needs[need]);
      return `
        <div class="need-row">
          <span>${NEED_CONFIG[need].label}</span>
          <div class="need-bar">
            <div class="need-bar-fill" style="width:${value}%; background:${NEED_CONFIG[need].color}"></div>
          </div>
          <span>${value}</span>
        </div>
      `;
    }).join("");

    // Show memory if available
    let memoryHtml = "";
    let whyHtml = "";
    if (this.llmBrain) {
      const aiState = this.llmBrain.getSimAIState(sim.id);
      if (aiState.lastDecisionWhyMemories.length > 0) {
        whyHtml = `
          <div class="sim-why">
            <strong>Why this decision?</strong>
            <ul>${aiState.lastDecisionWhyMemories.map((m) => `<li>[${m.type}] ${m.text}</li>`).join("")}</ul>
          </div>
        `;
      }
      if (aiState.memory.length > 0) {
        memoryHtml = `<div class="sim-memory"><strong>Memory:</strong><ul>${aiState.memory.slice(-8).reverse().map((m) => `<li>${m.summary ? "[summary]" : `[${m.type}]`} ${m.text}</li>`).join("")}</ul></div>`;
      }
    }

    const relationships = getTopRelationshipsForSim(state.relationships, state.sims, sim.id, 5);
    const friends = relationships.filter((entry) => entry.value > 0).slice(0, 3);
    const rivals = [...relationships].sort((a, b) => a.value - b.value).filter((entry) => entry.value < 0).slice(0, 3);
    const nameFor = (simId: string) => state.sims.find((candidate) => candidate.id === simId)?.name ?? simId;

    const relationshipHtml = `
      <div class="sim-relationships">
        <strong>Social / Relationships</strong>
        <div><em>Top Friends</em></div>
        <ul>${friends.length > 0 ? friends.map((entry) => `<li>${nameFor(entry.simId)}: ${entry.value}</li>`).join("") : "<li>None yet</li>"}</ul>
        <div><em>Top Rivals</em></div>
        <ul>${rivals.length > 0 ? rivals.map((entry) => `<li>${nameFor(entry.simId)}: ${entry.value}</li>`).join("") : "<li>None yet</li>"}</ul>
      </div>
    `;

    return `
      <div class="sim-hero">
        <div class="sim-avatar">${sim.name.slice(0, 1).toUpperCase()}</div>
        <div>
          <div class="sim-header">${sim.name}</div>
          <div class="sim-subtitle">Trait: ${trait?.label ?? sim.traitId}</div>
          <div class="sim-meta-row"><span class="sim-chip">Mood: ${sim.mood}</span><span class="sim-chip">Task: ${taskLabel}</span>${llmBadge}</div>
        </div>
      </div>
      ${needs}
      <div class="sim-thought"><strong>Thought:</strong> ${sim.brain.thought}</div>
      ${whyHtml}
      ${relationshipHtml}
      ${memoryHtml}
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
    rows.push(`<div><strong>Mode:</strong> LLM ${configured ? '<span class="ai-pill ok">API connected</span>' : '<span class="ai-pill bad">No API key</span>'}</div>`);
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

    if (this.aiApiKeyInput) {
      this.aiApiKeyInput.value = config.apiKey;
    }
    if (this.aiProviderSelect) {
      this.aiProviderSelect.value = config.provider;
    }

    const preset = PROVIDER_PRESETS[config.provider];
    if (preset) {
      this.populateModels(preset.models);
    }

    if (this.aiModelSelect) {
      this.aiModelSelect.value = config.model;
    }
    if (this.aiThinkIntervalMultiplierInput) {
      this.aiThinkIntervalMultiplierInput.value = String(config.thinkIntervalMultiplier ?? 1);
    }

    this.updateModeToggleLabel();
  }

  private populateModels(models: string[]): void {
    if (!this.aiModelSelect) return;
    this.aiModelSelect.innerHTML = models.map((m) => `<option value="${m}">${m}</option>`).join("");
  }

  private updateModeToggleLabel(): void {
    if (this.aiModeToggle) {
      this.aiModeToggle.textContent = this.currentAIMode === "classic" ? "Switch to LLM" : "Switch to Classic";
      this.aiModeToggle.classList.toggle("active", this.currentAIMode === "llm");
    }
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
