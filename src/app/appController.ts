import Phaser from "phaser";
import { WORLD_HEIGHT, WORLD_WIDTH } from "../sim/constants";
import { SimulationEngine } from "../sim/simulationEngine";
import type { AIMode, WorldState, SimAgent, WorldObject, RoomDefinition } from "../sim/types";
import { DashboardController, isGameplayMode } from "../ui/dashboard";
import { WorldScene } from "../render/worldScene";
import { AIService } from "../ai/aiService";
import { LLMBrain } from "../ai/llmBrain";
import { ConversationSystem } from "../ai/conversation";
import { DEFAULT_AI_CONFIG } from "../ai/types";
import type { AIConfig } from "../ai/types";
import { SimChatService } from "../ai/simChat";
import { CreatorService } from "../ai/creatorService";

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

  private simChat!: SimChatService;
  private creator!: CreatorService;
  private selectedObjectId: string | null = null;
  private movingObjectId: string | null = null;

  private chatSimId: string | null = null;
  private pendingEnvironment: { rooms: RoomDefinition[]; objects: any[] } | null = null;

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
    this.conversationSystem.setMoodBooster((simId: string, boost: number) => {
      const sim = this.engine.getState().sims.find((s) => s.id === simId);
      if (sim) sim.moodBoost = Math.max(-30, Math.min(30, (sim.moodBoost ?? 0) + boost));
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
    this.engine.setConversationChecker((simId: string) =>
      this.conversationSystem.isInConversation(simId)
    );

    // Wire conversation system to world scene for speech bubbles
    this.worldScene.setConversationSystem(this.conversationSystem);

    // Default to LLM mode — backend handles API key
    // Check backend status and auto-enable LLM when configured
    this.autoEnableLLM();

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
    this.dashboard.setConversationSystem(this.conversationSystem);

    // Initialize sim chat
    this.simChat = new SimChatService(this.aiService, this.llmBrain);
    this.creator = new CreatorService();
    this.bindChat();
    this.bindThoughtModal();
    this.bindObjectMenu();
    this.bindCreatorStudio();

    this.engine.subscribe((state) => this.dashboard.render(state));
    this.bindKeyboard();
    this.bindTestingHooks();
  }

  private bindChat(): void {
    const overlay = document.getElementById("chat-overlay");
    const closeBtn = document.getElementById("chat-close");
    const form = document.getElementById("chat-form") as HTMLFormElement | null;
    const input = document.getElementById("chat-input") as HTMLInputElement | null;
    const simNameEl = document.getElementById("chat-sim-name");

    // Open chat when clicking 💬 button (delegated)
    document.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest(".chat-btn, .chat-btn-big") as HTMLElement | null;
      if (!btn) return;
      const simId = btn.dataset.simId;
      const simName = btn.dataset.simName;
      if (!simId || !overlay) return;

      this.chatSimId = simId;
      if (simNameEl) simNameEl.textContent = `Chat with ${simName}`;
      overlay.classList.remove("hidden");
      this.renderChatHistory(simId);
      input?.focus();
    });

    // Close
    closeBtn?.addEventListener("click", () => {
      overlay?.classList.add("hidden");
      this.chatSimId = null;
    });

    // Send message
    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!input || !this.chatSimId || !input.value.trim()) return;

      const msg = input.value.trim();
      input.value = "";

      // Show user message immediately
      this.appendChatMessage("user", msg);

      // Show typing indicator
      const typingEl = this.appendChatMessage("typing", "...");

      // Get response
      const response = await this.simChat.sendMessage(
        this.chatSimId,
        msg,
        this.engine.getState(),
      );

      // Replace typing with response
      typingEl.remove();
      this.appendChatMessage("sim", response);

      // Nudge the sim to reconsider their next action sooner (player influence)
      const sim = this.engine.getState().sims.find((s) => s.id === this.chatSimId);
      if (sim && sim.brain.rethinkMs > 3000) {
        sim.brain.rethinkMs = Math.min(sim.brain.rethinkMs, 3000);
      }
    });
  }

  private renderChatHistory(simId: string): void {
    const messagesEl = document.getElementById("chat-messages");
    if (!messagesEl) return;
    messagesEl.innerHTML = "";

    const history = this.simChat.getHistory(simId);
    for (const msg of history) {
      this.appendChatMessage(msg.role, msg.text);
    }
  }

  private appendChatMessage(role: "user" | "sim" | "typing", text: string): HTMLElement {
    const messagesEl = document.getElementById("chat-messages");
    const el = document.createElement("div");
    el.className = role === "user" ? "chat-msg chat-msg-user"
      : role === "typing" ? "chat-msg chat-msg-typing"
      : "chat-msg chat-msg-sim";
    el.textContent = text;
    messagesEl?.appendChild(el);
    messagesEl?.scrollTo({ top: messagesEl.scrollHeight, behavior: "smooth" });
    return el;
  }

  private bindThoughtModal(): void {
    const modal = document.getElementById("thought-modal");
    const backdrop = document.querySelector("#thought-modal .thought-modal-backdrop");
    const closeBtn = document.getElementById("thought-modal-close");
    const titleEl = document.getElementById("thought-modal-title");
    const bodyEl = document.getElementById("thought-modal-body");

    if (!modal || !titleEl || !bodyEl) return;

    const close = () => modal.classList.add("hidden");
    closeBtn?.addEventListener("click", close);
    backdrop?.addEventListener("click", close);

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });

    window.addEventListener("sim-thought-open", (event: Event) => {
      const detail = (event as CustomEvent<{ simName?: string; thought?: string }>).detail;
      if (!detail) return;

      titleEl.textContent = `${detail.simName ?? "Sim"}'s Full Thought`;
      bodyEl.textContent = detail.thought?.trim() || "...";
      modal.classList.remove("hidden");
    });
  }

  private bindObjectMenu(): void {
    const menu = document.getElementById("object-menu");
    const menuName = document.getElementById("object-menu-name");
    const menuClose = document.getElementById("object-menu-close");
    const moveBtn = document.getElementById("object-move-btn");
    const editBtn = document.getElementById("object-edit-btn");
    const deleteBtn = document.getElementById("object-delete-btn");
    const editPanel = document.getElementById("object-edit-panel");
    const editInput = document.getElementById("object-edit-input") as HTMLTextAreaElement | null;
    const editSubmit = document.getElementById("object-edit-submit");
    const editStatus = document.getElementById("object-edit-status");
    const addBtn = document.getElementById("add-object-btn");

    if (!menu) return;

    const closeMenu = () => {
      menu.classList.add("hidden");
      editPanel?.classList.add("hidden");
      this.selectedObjectId = null;
    };

    // Right-click on game canvas to select objects
    const canvas = document.querySelector("canvas");
    if (canvas) {
      canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        // Convert screen coords to world coords (accounting for CSS scaling + camera)
        const scaleX = (canvas.width || rect.width) / rect.width;
        const scaleY = (canvas.height || rect.height) / rect.height;
        const camera = this.worldScene.cameras?.main;
        const zoom = camera?.zoom ?? 1;
        const scrollX = camera?.scrollX ?? 0;
        const scrollY = camera?.scrollY ?? 0;
        const worldX = (e.clientX - rect.left) * scaleX / zoom + scrollX;
        const worldY = (e.clientY - rect.top) * scaleY / zoom + scrollY;

        // Find closest object within click radius
        const objects = this.engine.getState().objects;
        let closest: typeof objects[0] | null = null;
        let closestDist = 80; // max click distance
        for (const obj of objects) {
          const dx = obj.x - worldX;
          const dy = obj.y - worldY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < closestDist) {
            closest = obj;
            closestDist = dist;
          }
        }

        if (closest) {
          this.selectedObjectId = closest.id;
          if (menuName) menuName.textContent = closest.label;
          menu.style.left = `${e.clientX}px`;
          menu.style.top = `${e.clientY}px`;
          menu.classList.remove("hidden");
          editPanel?.classList.add("hidden");
        }
      });

      // Move mode: click to place
      canvas.addEventListener("click", (e) => {
        if (!this.movingObjectId) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = (canvas.width || rect.width) / rect.width;
        const scaleY = (canvas.height || rect.height) / rect.height;
        const camera = this.worldScene.cameras?.main;
        const zoom = camera?.zoom ?? 1;
        const scrollX = camera?.scrollX ?? 0;
        const scrollY = camera?.scrollY ?? 0;
        const worldX = (e.clientX - rect.left) * scaleX / zoom + scrollX;
        const worldY = (e.clientY - rect.top) * scaleY / zoom + scrollY;
        this.engine.moveObject(this.movingObjectId, worldX, worldY);
        this.movingObjectId = null;
        canvas.style.cursor = "default";
        // Recreate views to update positions
        this.worldScene.refreshObjectViews?.();
      });
    }

    menuClose?.addEventListener("click", closeMenu);

    moveBtn?.addEventListener("click", () => {
      if (!this.selectedObjectId) return;
      this.movingObjectId = this.selectedObjectId;
      closeMenu();
      if (canvas) canvas.style.cursor = "crosshair";
    });

    deleteBtn?.addEventListener("click", () => {
      if (!this.selectedObjectId) return;
      this.engine.removeObject(this.selectedObjectId);
      this.worldScene.refreshObjectViews?.();
      closeMenu();
    });

    editBtn?.addEventListener("click", () => {
      editPanel?.classList.toggle("hidden");
      editInput?.focus();
    });

    editSubmit?.addEventListener("click", async () => {
      if (!this.selectedObjectId || !editInput?.value.trim()) return;
      const obj = this.engine.getState().objects.find((o) => o.id === this.selectedObjectId);
      if (!obj) return;

      const prompt = editInput.value.trim();
      if (editSubmit) editSubmit.setAttribute("disabled", "true");
      if (editStatus) editStatus.textContent = "Generating...";

      try {
        const result = await this.creator.editObject(
          `Edit this object: "${prompt}"`,
          {
            object: { id: obj.id, type: obj.type, label: obj.label, description: obj.description, effects: obj.effects, x: obj.x, y: obj.y },
            rooms: this.engine.getState().rooms,
          }
        );

        // Apply the edit, keeping position if not specified
        this.engine.updateObject(obj.id, {
          type: result.type ?? obj.type,
          label: result.label ?? obj.label,
          description: result.description,
          color: result.color ?? obj.color,
          radius: result.radius ?? obj.radius,
          effects: result.effects,
          visual: result.visual as any,
        });

        this.worldScene.refreshObjectViews?.();
        if (editStatus) editStatus.textContent = `✅ Updated to "${result.label}"`;
        editInput.value = "";
      } catch (err) {
        if (editStatus) editStatus.textContent = `❌ ${(err as Error).message}`;
      } finally {
        if (editSubmit) editSubmit.removeAttribute("disabled");
      }
    });

    // Add new object button
    addBtn?.addEventListener("click", async () => {
      const prompt = window.prompt("Describe the new object (e.g. 'a hot tub for relaxing'):");
      if (!prompt) return;

      try {
        const result = await this.creator.editObject(
          `Create a new object: "${prompt}"`,
          {
            rooms: this.engine.getState().rooms,
            existingObjects: this.engine.getState().objects.map((o) => ({ id: o.id, type: o.type, label: o.label })),
          }
        );

        // Place in center of world if no position specified
        const x = result.x ?? 600;
        const y = result.y ?? 400;

        this.engine.addObject({
          id: result.id ?? `custom-${Date.now()}`,
          type: result.type,
          label: result.label,
          description: result.description,
          color: result.color ?? "#999999",
          radius: result.radius ?? 24,
          effects: result.effects,
          visual: result.visual as any,
          x,
          y,
          occupiedBy: null,
        });

        this.worldScene.refreshObjectViews?.();
      } catch (err) {
        console.error("Failed to create object:", err);
      }
    });
  }

  private bindCreatorStudio(): void {
    const modal = document.getElementById("creator-modal");
    const close = document.getElementById("creator-close");
    const simOpen = document.getElementById("sim-creator-open");
    const worldOpen = document.getElementById("world-creator-open");
    const backdrop = modal?.querySelector(".settings-modal-backdrop") as HTMLDivElement | null;

    const simPrompt = document.getElementById("sim-creator-prompt") as HTMLTextAreaElement | null;
    const simGenerate = document.getElementById("sim-creator-generate");
    const simRemix = document.getElementById("sim-creator-remix");
    const simStatus = document.getElementById("sim-creator-status");

    const envPrompt = document.getElementById("env-creator-prompt") as HTMLTextAreaElement | null;
    const envGenerate = document.getElementById("env-creator-generate");
    const envApplyObjects = document.getElementById("env-creator-apply-objects");
    const envApplyFull = document.getElementById("env-creator-apply-full");
    const envStatus = document.getElementById("env-creator-status");

    const openModal = () => modal?.classList.remove("hidden");
    const closeModal = () => modal?.classList.add("hidden");
    simOpen?.addEventListener("click", openModal);
    worldOpen?.addEventListener("click", openModal);
    close?.addEventListener("click", closeModal);
    backdrop?.addEventListener("click", closeModal);

    simGenerate?.addEventListener("click", async () => {
      const prompt = simPrompt?.value.trim();
      if (!prompt) return;
      if (simStatus) simStatus.textContent = "Generating sim...";
      try {
        const result = await this.creator.createSim(prompt, {
          existingNames: this.engine.getState().sims.map((s) => s.name),
        });

        const traitId = ["foodie", "neat", "loner", "socialite", "active", "nightowl"].includes(result.traitId ?? "")
          ? result.traitId!
          : "socialite";

        const sim: SimAgent = {
          id: result.id ?? `sim-${Date.now()}`,
          name: result.name,
          color: result.color ?? "#6fa8dc",
          x: 600 + Math.random() * 120 - 60,
          y: 420 + Math.random() * 120 - 60,
          vx: 0,
          vy: 0,
          radius: 14,
          traitId,
          needs: { hunger: 72, energy: 70, hygiene: 76, fun: 74, social: 68, bladder: 75 },
          mood: "neutral",
          moodBoost: 0,
          profile: result.profile,
          brain: {
            thought: "New life, new chapter.",
            rethinkMs: 0,
            lastAnnouncedTask: "",
            task: null,
            aiMode: this.engine.getAIMode(),
            llmStatus: "idle",
          },
        };

        this.engine.addSim(sim);
        this.worldScene.refreshSimViews();
        if (simStatus) simStatus.textContent = `✅ Added ${sim.name}`;
        if (simPrompt) simPrompt.value = "";
      } catch (error) {
        if (simStatus) simStatus.textContent = `❌ ${(error as Error).message}`;
      }
    });

    const clampNum = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

    simRemix?.addEventListener("click", async () => {
      const prompt = simPrompt?.value.trim();
      const selected = this.engine.getState().sims.find((s) => s.id === this.engine.getState().selectedSimId);
      if (!prompt || !selected) return;
      if (simStatus) simStatus.textContent = `Remixing ${selected.name}...`;
      try {
        const result = await this.creator.createSim(`Remix existing sim ${selected.name}. Keep identity but evolve details.\n\n` + prompt, {
          existingNames: this.engine.getState().sims.map((s) => s.name),
        });
        this.engine.patchSim(selected.id, {
          name: result.name || selected.name,
          traitId: result.traitId && ["foodie","neat","loner","socialite","active","nightowl"].includes(result.traitId) ? result.traitId : selected.traitId,
          color: result.color || selected.color,
          profile: { ...selected.profile, ...result.profile },
        });
        this.worldScene.refreshSimViews();
        if (simStatus) simStatus.textContent = `✅ Remixed ${result.name || selected.name}`;
      } catch (error) {
        if (simStatus) simStatus.textContent = `❌ ${(error as Error).message}`;
      }
    });

    envGenerate?.addEventListener("click", async () => {
      const prompt = envPrompt?.value.trim();
      if (!prompt) return;
      if (envStatus) envStatus.textContent = "Generating environment...";
      try {
        const env = await this.creator.createEnvironment(prompt, { existingRooms: this.engine.getState().rooms });
        this.pendingEnvironment = env;
        if (envStatus) envStatus.textContent = `✅ Generated ${env.rooms.length} rooms, ${env.objects.length} objects`;
      } catch (error) {
        if (envStatus) envStatus.textContent = `❌ ${(error as Error).message}`;
      }
    });

    envApplyObjects?.addEventListener("click", () => {
      if (!this.pendingEnvironment) return;
      const objects: WorldObject[] = this.pendingEnvironment.objects.map((obj, i) => ({
        id: obj.id ?? `obj-${Date.now()}-${i}`,
        type: obj.type ?? "custom",
        label: obj.label ?? "Object",
        x: clampNum(obj.x ?? 600, 24, WORLD_WIDTH - 24),
        y: clampNum(obj.y ?? 380, 24, WORLD_HEIGHT - 24),
        radius: clampNum(obj.radius ?? 24, 12, 48),
        color: obj.color ?? "#999999",
        description: obj.description,
        effects: obj.effects,
        visual: obj.visual,
        occupiedBy: null,
      }));
      this.engine.replaceObjects(objects);
      this.worldScene.refreshObjectViews();
      if (envStatus) envStatus.textContent = `✅ Applied ${objects.length} objects`;
    });

    envApplyFull?.addEventListener("click", () => {
      if (!this.pendingEnvironment) return;
      const rooms = this.pendingEnvironment.rooms.map((r) => ({
        ...r,
        x: clampNum(r.x, 0, WORLD_WIDTH - 80),
        y: clampNum(r.y, 0, WORLD_HEIGHT - 80),
        w: clampNum(r.w, 80, WORLD_WIDTH),
        h: clampNum(r.h, 80, WORLD_HEIGHT),
      }));
      const objects: WorldObject[] = this.pendingEnvironment.objects.map((obj, i) => ({
        id: obj.id ?? `obj-${Date.now()}-${i}`,
        type: obj.type ?? "custom",
        label: obj.label ?? "Object",
        x: clampNum(obj.x ?? 600, 24, WORLD_WIDTH - 24),
        y: clampNum(obj.y ?? 380, 24, WORLD_HEIGHT - 24),
        radius: clampNum(obj.radius ?? 24, 12, 48),
        color: obj.color ?? "#999999",
        description: obj.description,
        effects: obj.effects,
        visual: obj.visual,
        occupiedBy: null,
      }));
      if (rooms.length > 0) this.engine.replaceRooms(rooms);
      this.engine.replaceObjects(objects);
      this.worldScene.rebuildWorldVisuals();
      if (envStatus) envStatus.textContent = `✅ Applied full environment`;
    });
  }

  private async autoEnableLLM(): Promise<void> {
    await this.aiService.ready;
    if (this.aiService.isConfigured()) {
      this.engine.setAIMode("llm");
      this.dashboard.setAIMode("llm");
    }
  }

  destroy(): void {
    this.game.destroy(true);
  }

  private loadAIConfig(): AIConfig {
    // Config is managed by the backend now — just use defaults
    // Only thinkIntervalMultiplier is user-configurable
    const saved = localStorage.getItem("agent-sims-ai-config");
    const base = { ...DEFAULT_AI_CONFIG };
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (typeof parsed.thinkIntervalMultiplier === "number") {
          base.thinkIntervalMultiplier = parsed.thinkIntervalMultiplier;
        }
      } catch {
        // ignore
      }
    }
    return base;
  }

  private saveAIConfig(): void {
    const config = this.aiService.getConfig();
    localStorage.setItem("agent-sims-ai-config", JSON.stringify({
      thinkIntervalMultiplier: config.thinkIntervalMultiplier,
    }));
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
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;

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

// end
