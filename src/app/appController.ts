import Phaser from "phaser";
import { WORLD_HEIGHT, WORLD_WIDTH } from "../sim/constants";
import { SimulationEngine } from "../sim/simulationEngine";
import type { AIMode, WorldState } from "../sim/types";
import { DashboardController, isGameplayMode } from "../ui/dashboard";
import { WorldScene } from "../render/worldScene";
import { AIService } from "../ai/aiService";
import { LLMBrain } from "../ai/llmBrain";
import { ConversationSystem } from "../ai/conversation";
import { DEFAULT_AI_CONFIG, PROVIDER_PRESETS } from "../ai/types";
import type { AIConfig } from "../ai/types";

declare global {
  interface Window {
    render_game_to_text: () => string;
    advanceTime: (ms: number) => void;
  }
}

export class AppController {
  private readonly engine = new SimulationEngine();

  private readonly aiService: AIService;

  private readonly llmBrain: LLMBrain;

  private readonly conversationSystem: ConversationSystem;

  private readonly dashboard: DashboardController;

  private readonly worldScene = new WorldScene(this.engine);

  private readonly game = new Phaser.Game({
    type: Phaser.AUTO,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    parent: "phaser-root",
    backgroundColor: "#ccb28f",
    scene: [this.worldScene],
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: WORLD_WIDTH,
      height: WORLD_HEIGHT,
    },
    fps: {
      target: 60,
      forceSetTimeOut: true,
    },
  });

  constructor() {
    // Initialize AI service with saved config
    const savedConfig = this.loadAIConfig();
    this.aiService = new AIService(savedConfig);

    // Initialize LLM brain
    this.llmBrain = new LLMBrain(this.aiService);
    this.llmBrain.setStateRenderer(() => this.engine.renderStateToText());
    this.llmBrain.setWorldStateGetter(() => this.engine.getState());

    // Initialize conversation system
    this.conversationSystem = new ConversationSystem(this.aiService, this.llmBrain);
    this.conversationSystem.setWorldStateGetter(() => this.engine.getState());
    this.conversationSystem.setEventCallback((text: string) => {
      this.engine.getAddEventFn()(text);
    });
    this.conversationSystem.setRelationshipAdjuster((simAId, simBId, delta, reason) =>
      this.engine.adjustRelationship(simAId, simBId, delta, reason)
    );

    // Connect brain to engine
    this.engine.setAIBrain((simId: string) => this.llmBrain.decideAction(simId));
    this.engine.setAIHealthGetter(() => this.aiService.getHealth());
    this.engine.setLLMThinkIntervalMultiplier(savedConfig.thinkIntervalMultiplier ?? 1);
    this.engine.setConversationStarter((simA: string, simB: string, msg?: string) =>
      this.conversationSystem.startConversation(simA, simB, msg)
    );

    // Restore AI mode from localStorage
    const savedMode = localStorage.getItem("agent-sims-ai-mode") as AIMode | null;
    if (savedMode === "llm" && this.aiService.isConfigured()) {
      this.engine.setAIMode("llm");
    }

    // Dashboard with AI controls
    this.dashboard = new DashboardController();
    this.dashboard.bind({
      start: () => this.engine.start(),
      pauseToggle: () => this.engine.togglePause(),
      reset: () => this.engine.reset(),
      toggleFullscreen: () => this.toggleFullscreen(),
      setSpeed: (speed) => this.engine.setSpeed(speed),
      setAIMode: (mode: AIMode) => {
        this.engine.setAIMode(mode);
        localStorage.setItem("agent-sims-ai-mode", mode);
      },
      updateAIConfig: (config: Partial<AIConfig>) => {
        this.aiService.updateConfig(config);
        if (typeof config.thinkIntervalMultiplier === "number") {
          this.engine.setLLMThinkIntervalMultiplier(config.thinkIntervalMultiplier);
        }
        this.saveAIConfig();
      },
    });

    this.dashboard.setAIService(this.aiService);
    this.dashboard.setLLMBrain(this.llmBrain);

    this.engine.subscribe((state) => this.dashboard.render(state));
    this.bindKeyboard();
    this.bindTestingHooks();
  }

  destroy(): void {
    this.game.destroy(true);
  }

  private loadAIConfig(): AIConfig {
    const saved = localStorage.getItem("agent-sims-ai-config");
    if (saved) {
      try {
        return { ...DEFAULT_AI_CONFIG, ...JSON.parse(saved) };
      } catch {
        // ignore
      }
    }
    return { ...DEFAULT_AI_CONFIG };
  }

  private saveAIConfig(): void {
    const config = this.aiService.getConfig();
    localStorage.setItem("agent-sims-ai-config", JSON.stringify(config));
  }

  private bindTestingHooks(): void {
    window.render_game_to_text = () => this.engine.renderStateToText();
    window.advanceTime = (ms: number) => {
      this.engine.advanceTime(ms);
      this.worldScene.refreshFromState();
    };
  }

  private bindKeyboard(): void {
    document.addEventListener("keydown", (event) => {
      // Don't capture keys when typing in inputs
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;

      const state = this.engine.getState();
      if (event.key === " ") {
        event.preventDefault();
        if (isGameplayMode(state.mode)) {
          this.engine.togglePause();
        }
      } else if (event.key === "1") {
        this.engine.setSpeed(1);
      } else if (event.key === "2") {
        this.engine.setSpeed(2);
      } else if (event.key === "3") {
        this.engine.setSpeed(4);
      } else if (event.key.toLowerCase() === "r") {
        this.engine.reset();
      } else if (event.key.toLowerCase() === "f") {
        this.toggleFullscreen();
      }
    });
  }

  private toggleFullscreen(): void {
    const shell = document.getElementById("app-shell");
    if (!shell) {
      return;
    }
    if (!document.fullscreenElement) {
      shell.requestFullscreen().catch(() => {});
      return;
    }
    document.exitFullscreen().catch(() => {});
  }
}

export function snapshotState(state: WorldState): WorldState {
  return structuredClone(state);
}

// Re-export for use elsewhere
export { PROVIDER_PRESETS };
