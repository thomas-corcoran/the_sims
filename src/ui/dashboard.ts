import { NEED_CONFIG, NEEDS, TRAITS } from "../sim/constants";
import type { SimAgent, WorldMode, WorldState } from "../sim/types";
import { formatSimClock } from "../sim/utils";

interface DashboardActions {
  start: () => void;
  pauseToggle: () => void;
  reset: () => void;
  toggleFullscreen: () => void;
  setSpeed: (speed: number) => void;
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

  bind(actions: DashboardActions): void {
    this.startBtn.addEventListener("click", actions.start);
    this.pauseBtn.addEventListener("click", actions.pauseToggle);
    this.resetBtn.addEventListener("click", actions.reset);
    this.fullscreenBtn.addEventListener("click", actions.toggleFullscreen);
    this.speedButtons.forEach((button) => {
      button.addEventListener("click", () => actions.setSpeed(Number(button.dataset.speed)));
    });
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
    this.selectedSim.innerHTML = selected ? this.renderSelectedSim(selected) : "Click a Sim to inspect its state.";
    this.eventLog.innerHTML = state.events
      .map((event) => `<li>[${formatSimClock(event.atMs)}] ${event.text}</li>`)
      .join("");
  }

  private renderSelectedSim(sim: SimAgent): string {
    const trait = TRAITS.find((candidate) => candidate.id === sim.traitId);
    const taskLabel = sim.brain.task ? `${sim.brain.task.kind} (${sim.brain.task.stage})` : "idle";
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

    return `
      <div class="sim-header">${sim.name}</div>
      <div class="sim-subtitle">Trait: ${trait?.label ?? sim.traitId} | Mood: ${sim.mood} | Task: ${taskLabel}</div>
      ${needs}
      <div class="sim-thought"><strong>Thought:</strong> ${sim.brain.thought}</div>
    `;
  }

  private requireElement<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Missing required element #${id}`);
    }
    return element as T;
  }
}

export function isGameplayMode(mode: WorldMode): boolean {
  return mode === "running" || mode === "paused";
}
