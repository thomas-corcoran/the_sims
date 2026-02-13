import Phaser from "phaser";
import { NEED_CONFIG } from "../sim/constants";
import { SimulationEngine } from "../sim/simulationEngine";
import type { SimAgent, WorldObject, RoomDefinition } from "../sim/types";
import { drawFurniture } from "./furniture";
import type { ConversationSystem } from "../ai/conversation";

interface ObjectView {
  container: Phaser.GameObjects.Container;
}

interface SpeechBubble {
  container: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  fadeTimer: number;
}

interface SimView {
  shadow: Phaser.GameObjects.Ellipse;
  selectionRing: Phaser.GameObjects.Arc;
  body: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  speechBubble: SpeechBubble | null;
}

export class WorldScene extends Phaser.Scene {
  private readonly objectViews = new Map<string, ObjectView>();
  private readonly simViews = new Map<string, SimView>();
  private backgroundLayer?: Phaser.GameObjects.Container;
  private pauseBanner?: Phaser.GameObjects.Container;
  private thoughtBubble?: Phaser.GameObjects.Container;
  private thoughtBubbleBounds: { x: number; y: number; w: number; h: number } | null = null;
  private conversationSystem: ConversationSystem | null = null;
  private objectLabels = new Map<string, Phaser.GameObjects.Text>();
  /** Track last speech text per sim to avoid re-rendering */
  private lastSpeechText = new Map<string, string>();

  constructor(private readonly engine: SimulationEngine) {
    super({ key: "world" });
  }

  setConversationSystem(system: ConversationSystem): void {
    this.conversationSystem = system;
  }

  create(): void {
    this.cameras.main.setBackgroundColor("#d4c4a0");
    this.drawBackground();
    this.createObjectViews();
    this.createSimViews();
    this.createOverlays();

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (this.openThoughtModalFromPointer(pointer)) {
        this.refreshFromState();
        return;
      }
      this.engine.selectSimAt({ x: pointer.worldX, y: pointer.worldY });
      this.refreshFromState();
    });

    this.refreshFromState();
  }

  update(_: number, delta: number): void {
    this.engine.updateRealtime(delta);
    this.refreshFromState();
  }

  refreshFromState(): void {
    const state = this.engine.getState();
    for (const object of state.objects) this.syncObjectView(object);
    for (const sim of state.sims) this.syncSimView(sim, state.selectedSimId === sim.id);
    this.syncOverlays();
    this.syncSpeechBubbles(state);
  }

  // ─── Background: rooms with depth ───────────────────────
  private drawBackground(): void {
    this.backgroundLayer?.destroy(true);
    this.backgroundLayer = this.add.container(0, 0);

    const gfx = this.add.graphics();
    this.backgroundLayer.add(gfx);
    const { worldWidth, worldHeight } = this.engine;

    // Floor
    gfx.fillStyle(0xd4c4a0, 1);
    gfx.fillRect(0, 0, worldWidth, worldHeight);

    // Subtle floor planks
    gfx.lineStyle(1, 0xc0ad86, 0.3);
    for (let y = 0; y < worldHeight; y += 24) {
      gfx.lineBetween(0, y, worldWidth, y);
    }
    // Offset plank seams
    for (let y = 0; y < worldHeight; y += 24) {
      const offset = (y / 24) % 2 === 0 ? 0 : 60;
      for (let x = offset; x < worldWidth; x += 120) {
        gfx.lineBetween(x, y, x, y + 24);
      }
    }

    for (const room of this.engine.getState().rooms) {
      this.drawRoom(gfx, room);
    }
  }

  private drawRoom(gfx: Phaser.GameObjects.Graphics, room: RoomDefinition): void {
    const { x, y, w, h, name, fill } = room;
    const fillColor = Number.parseInt(fill.replace("#", ""), 16);
    const r = 12;

    // Room shadow
    gfx.fillStyle(0x000000, 0.08);
    gfx.fillRoundedRect(x + 3, y + 3, w, h, r);

    // Room fill
    gfx.fillStyle(fillColor, 1);
    gfx.fillRoundedRect(x, y, w, h, r);

    // Inner highlight (top-left light)
    gfx.lineStyle(1, 0xffffff, 0.2);
    gfx.strokeRoundedRect(x + 1, y + 1, w - 2, h - 2, r);

    // Outer border
    gfx.lineStyle(2, 0x3a2e22, 0.25);
    gfx.strokeRoundedRect(x, y, w, h, r);

    // Wall line (thick top/left edges for "wall" feel)
    gfx.lineStyle(4, 0x3a2e22, 0.15);
    gfx.lineBetween(x + r, y, x + w - r, y);
    gfx.lineBetween(x, y + r, x, y + h - r);

    // Room name
    const roomText = this.add.text(x + 14, y + 10, name, {
      fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
      fontSize: "13px",
      fontStyle: "700",
      color: "rgba(50, 40, 30, 0.45)",
    }).setResolution(2);
    this.backgroundLayer?.add(roomText);
  }

  // ─── Objects: stylized furniture ─────────────────────────
  private createObjectViews(): void {
    for (const object of this.engine.getState().objects) {
      const container = drawFurniture(this, object.id, object.type, object.x, object.y, object.radius, object.visual);

      // Label below
      const label = this.add.text(object.x, object.y + object.radius + 12, object.label, {
        fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
        fontSize: "10px",
        fontStyle: "600",
        color: "rgba(40, 35, 28, 0.5)",
      }).setOrigin(0.5, 0).setResolution(2);

      this.objectViews.set(object.id, { container });
      this.objectLabels.set(object.id, label);
    }
  }

  /** Destroy and recreate all object views (after add/remove/edit) */
  refreshObjectViews(): void {
    for (const [, view] of this.objectViews) {
      view.container.destroy();
    }
    for (const [, label] of this.objectLabels) {
      label.destroy();
    }
    this.objectViews.clear();
    this.objectLabels.clear();
    this.createObjectViews();
  }

  refreshSimViews(): void {
    for (const [, view] of this.simViews) {
      view.shadow.destroy();
      view.selectionRing.destroy();
      view.body.destroy();
      view.label.destroy();
      view.speechBubble?.container.destroy();
    }
    this.simViews.clear();
    this.createSimViews();
  }

  rebuildWorldVisuals(): void {
    this.drawBackground();
    this.refreshObjectViews();
  }

  // ─── Sims: little people ─────────────────────────────────
  private createSimViews(): void {
    for (const sim of this.engine.getState().sims) {
      const simColor = Number.parseInt(sim.color.replace("#", "0x"), 16);
      const r = sim.radius;

      // Shadow
      const shadow = this.add.ellipse(sim.x, sim.y + r + 4, r * 2, 6, 0x1a1008, 0.18);

      // Selection ring
      const selectionRing = this.add.circle(sim.x, sim.y, r + 6, 0x000000, 0)
        .setStrokeStyle(2.5, 0xef7f44, 0);

      // Body container
      const body = this.add.container(sim.x, sim.y);

      // Torso (rounded body)
      const torso = this.add.ellipse(0, r * 0.15, r * 1.3, r * 1.4, simColor, 1)
        .setStrokeStyle(1.5, 0x202831, 0.35);
      body.add(torso);

      // Head
      const head = this.add.circle(0, -r * 0.5, r * 0.52, 0xf5dbb8, 1)
        .setStrokeStyle(1.5, 0x202831, 0.25);
      body.add(head);

      // Eyes
      const eyeOff = r * 0.16;
      body.add(this.add.circle(-eyeOff, -r * 0.54, 1.5, 0x2a1f17, 0.7));
      body.add(this.add.circle(eyeOff, -r * 0.54, 1.5, 0x2a1f17, 0.7));

      // Smile
      const smile = this.add.graphics();
      smile.lineStyle(1, 0x2a1f17, 0.3);
      smile.beginPath();
      smile.arc(0, -r * 0.42, r * 0.15, 0.2, Math.PI - 0.2, false);
      smile.strokePath();
      body.add(smile);

      // Name label
      const label = this.add.text(sim.x, sim.y - r - 10, sim.name, {
        fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
        fontSize: "11px",
        fontStyle: "700",
        color: "#2a2218",
        backgroundColor: "rgba(255, 248, 235, 0.92)",
        padding: { x: 5, y: 2 },
        shadow: { offsetX: 0, offsetY: 1, color: "rgba(0,0,0,0.15)", blur: 2, fill: false, stroke: true },
      }).setOrigin(0.5, 1).setResolution(2);

      this.simViews.set(sim.id, { shadow, selectionRing, body, label, speechBubble: null });
    }
  }

  // ─── Overlays ──────────────────────────────────────────
  private createOverlays(): void {
    // Pause banner
    const pauseRect = this.add.rectangle(this.engine.worldWidth / 2, 30, 200, 32, 0x0d1824, 0.75)
      .setStrokeStyle(1, 0xfff1dc, 0.35);
    const pauseText = this.add.text(this.engine.worldWidth / 2, 30, "⏸ PAUSED", {
      fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
      fontSize: "12px",
      fontStyle: "700",
      color: "#fff2dd",
    }).setOrigin(0.5, 0.5).setResolution(2);
    this.pauseBanner = this.add.container(0, 0, [pauseRect, pauseText]).setDepth(72).setVisible(false);

    // Thought bubble
    const bubbleRect = this.add.rectangle(0, 0, 0, 0, 0x0d1824, 0.82)
      .setStrokeStyle(1, 0xfff1d8, 0.3).setOrigin(0, 0);
    const bubbleText = this.add.text(0, 0, "", {
      fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
      fontSize: "9px",
      fontStyle: "600",
      color: "#fff4df",
      wordWrap: { width: 280 },
    }).setOrigin(0, 0);
    this.thoughtBubble = this.add.container(0, 0, [bubbleRect, bubbleText]).setDepth(73).setVisible(false);

  }

  // ─── Sync methods ────────────────────────────────────────
  private syncObjectView(object: WorldObject): void {
    const view = this.objectViews.get(object.id);
    if (!view) return;
    // Subtle scale pulse when occupied
    if (object.occupiedBy) {
      view.container.setScale(1.05);
      view.container.setAlpha(0.9);
    } else {
      view.container.setScale(1);
      view.container.setAlpha(1);
    }
  }

  private syncSimView(sim: SimAgent, isSelected: boolean): void {
    const view = this.simViews.get(sim.id);
    if (!view) return;

    view.shadow.setPosition(sim.x, sim.y + sim.radius + 4);
    view.selectionRing.setPosition(sim.x, sim.y);
    view.body.setPosition(sim.x, sim.y);
    view.label.setPosition(sim.x, sim.y - sim.radius - 10);

    if (isSelected) {
      view.selectionRing.setStrokeStyle(2.5, 0xef7f44, 1);
    } else {
      view.selectionRing.setStrokeStyle(2.5, 0xef7f44, 0);
    }
  }

  private syncOverlays(): void {
    const state = this.engine.getState();
    this.pauseBanner?.setVisible(state.mode === "paused");
    this.syncThoughtBubble(state);
  }

  private openThoughtModalFromPointer(pointer: Phaser.Input.Pointer): boolean {
    const state = this.engine.getState();
    const selected = state.sims.find((sim) => sim.id === state.selectedSimId);
    const bounds = this.thoughtBubbleBounds;
    if (!selected || !bounds) return false;

    const x = pointer.worldX;
    const y = pointer.worldY;
    const inside = x >= bounds.x && x <= bounds.x + bounds.w && y >= bounds.y && y <= bounds.y + bounds.h;
    if (!inside) return false;

    window.dispatchEvent(new CustomEvent("sim-thought-open", {
      detail: { simName: selected.name, thought: selected.brain.thought ?? "" },
    }));
    return true;
  }

  private syncThoughtBubble(state: ReturnType<SimulationEngine["getState"]>): void {
    const bubble = this.thoughtBubble;
    if (!bubble) return;

    const selected = state.sims.find((sim) => sim.id === state.selectedSimId);
    if (!selected || state.mode === "menu") {
      bubble.setVisible(false);
      this.thoughtBubbleBounds = null;
      return;
    }

    const rect = bubble.list[0] as Phaser.GameObjects.Rectangle;
    const text = bubble.list[1] as Phaser.GameObjects.Text;

    const fullThought = (selected.brain.thought ?? "").replace(/\s+/g, " ").trim() || "...";
    const normalizedThought = fullThought.replace(/^\[[^\]]+\]\s*/, "");
    const compactLimit = 28;
    const compactThought = normalizedThought.length > compactLimit
      ? `${normalizedThought.slice(0, compactLimit - 1)}…`
      : normalizedThought;

    // Avoid emoji glyph sizing issues across browsers; keep bubble text compact and stable.
    const content = compactThought;

    text.setText(content);
    text.setWordWrapWidth(1000);
    text.setCrop();

    const padX = 7;
    const padY = 4;
    const maxW = 186;
    const maxH = 30;
    const bounds = text.getBounds();
    const w = Math.min(maxW, Math.max(96, bounds.width + padX * 2));
    const h = Math.min(maxH, Math.max(22, bounds.height + padY * 2));

    rect.setPosition(0, 0);
    rect.width = w;
    rect.height = h;
    rect.setDisplaySize(w, h);
    rect.setFillStyle(0x0d1824, 0.9);

    const textY = Math.max(padY, (h - bounds.height) / 2);
    text.setPosition(padX, textY);

    const bx = Phaser.Math.Clamp(selected.x - w / 2, 4, this.engine.worldWidth - w - 4);
    const by = Phaser.Math.Clamp(selected.y - selected.radius - h - 6, 4, this.engine.worldHeight - h - 4);

    bubble.setPosition(bx, by);
    bubble.setDepth(73);
    bubble.setVisible(true);
    this.thoughtBubbleBounds = { x: bx, y: by, w, h };
  }

  // ─── Speech Bubbles ──────────────────────────────────────
  private syncSpeechBubbles(state: ReturnType<SimulationEngine["getState"]>): void {
    if (!this.conversationSystem) return;

    // Collect latest speech line per sim from active conversations
    const activeSpeech = new Map<string, string>();
    for (const convo of this.conversationSystem.getActiveConversations()) {
      if (convo.exchanges.length === 0) continue;
      const last = convo.exchanges[convo.exchanges.length - 1];
      activeSpeech.set(last.speakerId, last.text);
      // Show partner is listening
      const partnerId = last.speakerId === convo.simA ? convo.simB : convo.simA;
      if (!activeSpeech.has(partnerId)) {
        activeSpeech.set(partnerId, ""); // empty = listening indicator
      }
    }

    for (const sim of state.sims) {
      const view = this.simViews.get(sim.id);
      if (!view) continue;

      const speech = activeSpeech.get(sim.id);
      const prevText = this.lastSpeechText.get(sim.id);

      if (speech === undefined) {
        // No active conversation — fade out bubble if exists
        if (view.speechBubble) {
          view.speechBubble.fadeTimer -= 1;
          if (view.speechBubble.fadeTimer <= 0) {
            view.speechBubble.container.destroy();
            view.speechBubble = null;
            this.lastSpeechText.delete(sim.id);
          } else {
            view.speechBubble.container.setAlpha(view.speechBubble.fadeTimer / 60);
            const fbx = Phaser.Math.Clamp(sim.x, 60, this.engine.worldWidth - 60);
            const fby = Phaser.Math.Clamp(sim.y - sim.radius - 48, 20, this.engine.worldHeight - 20);
            view.speechBubble.container.setPosition(fbx, fby);
          }
        }
        continue;
      }

      if (speech === "") {
        // Listening — show small indicator
        if (view.speechBubble && prevText === "") {
          const lbx = Phaser.Math.Clamp(sim.x, 30, this.engine.worldWidth - 30);
          const lby = Phaser.Math.Clamp(sim.y - sim.radius - 38, 16, this.engine.worldHeight - 16);
          view.speechBubble.container.setPosition(lbx, lby);
          continue;
        }
        this.showSpeechBubble(view, sim, "👂", true);
        this.lastSpeechText.set(sim.id, "");
        continue;
      }

      // Speaking — show speech text
      if (prevText !== speech) {
        this.showSpeechBubble(view, sim, speech, false);
        this.lastSpeechText.set(sim.id, speech);
      } else if (view.speechBubble) {
        const sbx = Phaser.Math.Clamp(sim.x, 60, this.engine.worldWidth - 60);
        const sby = Phaser.Math.Clamp(sim.y - sim.radius - 48, 20, this.engine.worldHeight - 20);
        view.speechBubble.container.setPosition(sbx, sby);
        view.speechBubble.fadeTimer = 120; // keep alive while active
      }
    }
  }

  private showSpeechBubble(view: SimView, sim: SimAgent, text: string, isSmall: boolean): void {
    // Destroy old
    if (view.speechBubble) {
      view.speechBubble.container.destroy();
    }

    const maxWidth = isSmall ? 30 : 180;
    const padding = isSmall ? 4 : 8;
    const fontSize = isSmall ? "12px" : "10px";

    const textObj = this.add.text(0, 0, text, {
      fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
      fontSize,
      fontStyle: "600",
      color: "#2a2218",
      wordWrap: { width: maxWidth - padding * 2 },
      maxLines: 2,
    }).setOrigin(0.5, 0.5).setResolution(2);

    const w = Math.min(maxWidth, textObj.width + padding * 2 + 4);
    const h = textObj.height + padding * 2;

    const bg = this.add.graphics();
    // Bubble background
    bg.fillStyle(0xfff8eb, 0.95);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 8);
    bg.lineStyle(1.5, 0x3a2e22, 0.2);
    bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 8);
    // Tail triangle
    bg.fillStyle(0xfff8eb, 0.95);
    bg.fillTriangle(-4, h / 2, 4, h / 2, 0, h / 2 + 6);

    const bx = Phaser.Math.Clamp(sim.x, w / 2 + 4, this.engine.worldWidth - w / 2 - 4);
    const by = Phaser.Math.Clamp(sim.y - sim.radius - 48, h / 2 + 4, this.engine.worldHeight - h / 2 - 4);
    const container = this.add.container(bx, by, [bg, textObj]);
    container.setDepth(80);

    view.speechBubble = { container, bg, text: textObj, fadeTimer: 120 };
  }
}

export function resolveNeedColor(need: keyof typeof NEED_CONFIG): string {
  return NEED_CONFIG[need].color;
}
