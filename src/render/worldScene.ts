import Phaser from "phaser";
import { NEED_CONFIG } from "../sim/constants";
import { SimulationEngine } from "../sim/simulationEngine";
import type { SimAgent, WorldObject } from "../sim/types";
import { formatSimClock } from "../sim/utils";

interface ObjectView {
  circle: Phaser.GameObjects.Arc;
}

interface SimView {
  shadow: Phaser.GameObjects.Ellipse;
  body: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
}

export class WorldScene extends Phaser.Scene {
  private readonly objectViews = new Map<string, ObjectView>();

  private readonly simViews = new Map<string, SimView>();

  private hudLabel?: Phaser.GameObjects.Text;

  private pauseBanner?: Phaser.GameObjects.Container;

  private thoughtBubble?: Phaser.GameObjects.Container;

  constructor(private readonly engine: SimulationEngine) {
    super({ key: "world" });
  }

  create(): void {
    this.cameras.main.setBackgroundColor("#ccb28f");
    this.drawStaticBackground();
    this.createObjectViews();
    this.createSimViews();
    this.createHud();

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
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
    for (const object of state.objects) {
      this.syncObjectView(object);
    }
    for (const sim of state.sims) {
      this.syncSimView(sim, state.selectedSimId === sim.id);
    }
    this.syncHud();
    this.syncThoughtBubble();
  }

  private drawStaticBackground(): void {
    const gfx = this.add.graphics();

    gfx.fillStyle(0xefe4d1, 1);
    gfx.fillRect(0, 0, this.engine.worldWidth, this.engine.worldHeight);

    gfx.lineStyle(1, 0x4e3f2f, 0.08);
    for (let x = 0; x < this.engine.worldWidth; x += 48) {
      gfx.lineBetween(x, 0, x, this.engine.worldHeight);
    }
    for (let y = 0; y < this.engine.worldHeight; y += 48) {
      gfx.lineBetween(0, y, this.engine.worldWidth, y);
    }

    for (const room of this.engine.getState().rooms) {
      gfx.fillStyle(Number.parseInt(room.fill.replace("#", "0x"), 16), 1);
      gfx.fillRoundedRect(room.x, room.y, room.w, room.h, 16);
      gfx.lineStyle(2, 0x30281f, 0.34);
      gfx.strokeRoundedRect(room.x, room.y, room.w, room.h, 16);

      this.add
        .text(room.x + 14, room.y + 12, room.name, {
          fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
          fontSize: "32px",
          fontStyle: "700",
          color: "#40372f",
        })
        .setScale(0.55)
        .setResolution(2);
    }
  }

  private createObjectViews(): void {
    for (const object of this.engine.getState().objects) {
      const fillColor = Number.parseInt(object.color.replace("#", "0x"), 16);
      const circle = this.add.circle(object.x, object.y, object.radius, fillColor, 1).setStrokeStyle(2, 0x272b31, 0.5);
      this.add
        .text(object.x, object.y + object.radius + 13, object.label, {
          fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
          fontSize: "18px",
          fontStyle: "600",
          color: "#1d2128",
        })
        .setScale(0.55)
        .setOrigin(0.5, 0)
        .setResolution(2);
      this.objectViews.set(object.id, { circle });
    }
  }

  private createSimViews(): void {
    for (const sim of this.engine.getState().sims) {
      const shadow = this.add.ellipse(sim.x, sim.y + sim.radius + 5, sim.radius * 1.7, 8, 0x2a1d12, 0.28);
      const body = this.add.circle(sim.x, sim.y, sim.radius, Number.parseInt(sim.color.replace("#", "0x"), 16), 1);
      body.setStrokeStyle(2, 0x181d22, 0.55);
      const label = this.add
        .text(sim.x, sim.y - sim.radius - 8, sim.name, {
          fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
          fontSize: "17px",
          fontStyle: "700",
          color: "#1f1b18",
        })
        .setScale(0.55)
        .setOrigin(0.5, 1)
        .setResolution(2);
      this.simViews.set(sim.id, { shadow, body, label });
    }
  }

  private createHud(): void {
    const hudBg = this.add
      .rectangle(143, 40, 258, 52, 0x0d1824, 0.72)
      .setStrokeStyle(1, 0xfef0d6, 0.42)
      .setOrigin(0.5, 0.5);
    hudBg.setDepth(70);

    this.hudLabel = this.add
      .text(24, 18, "", {
        fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
        fontSize: "20px",
        fontStyle: "700",
        color: "#fff3de",
      })
      .setScale(0.55)
      .setResolution(2)
      .setDepth(71);

    const pauseRect = this.add.rectangle(600, 36, 240, 38, 0x0d1824, 0.72).setStrokeStyle(1, 0xfff1dc, 0.45);
    const pauseText = this.add
      .text(600, 36, "Paused (Space to Resume)", {
        fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
        fontSize: "20px",
        fontStyle: "700",
        color: "#fff2dd",
      })
      .setScale(0.55)
      .setResolution(2)
      .setOrigin(0.5, 0.5);
    this.pauseBanner = this.add.container(0, 0, [pauseRect, pauseText]).setDepth(72).setVisible(false);

    const bubbleRect = this.add.rectangle(0, 0, 0, 0, 0x0d1824, 0.84).setStrokeStyle(1, 0xfff1d8, 0.42).setOrigin(0, 0);
    const bubbleText = this.add
      .text(0, 0, "", {
        fontFamily: "Avenir Next, Trebuchet MS, sans-serif",
        fontSize: "18px",
        fontStyle: "600",
        color: "#fff4df",
        wordWrap: { width: 240 },
      })
      .setScale(0.55)
      .setResolution(2)
      .setOrigin(0, 0);
    this.thoughtBubble = this.add.container(0, 0, [bubbleRect, bubbleText]).setDepth(73).setVisible(false);
  }

  private syncObjectView(object: WorldObject): void {
    const view = this.objectViews.get(object.id);
    if (!view) return;
    if (object.occupiedBy) {
      view.circle.setStrokeStyle(3, 0x8d1b1b, 0.95);
    } else {
      view.circle.setStrokeStyle(2, 0x272b31, 0.5);
    }
  }

  private syncSimView(sim: SimAgent, isSelected: boolean): void {
    const view = this.simViews.get(sim.id);
    if (!view) return;
    view.shadow.setPosition(sim.x, sim.y + sim.radius + 5);
    view.body.setPosition(sim.x, sim.y);
    view.label.setPosition(sim.x, sim.y - sim.radius - 8);

    if (isSelected) {
      view.body.setStrokeStyle(4, 0xfff3d2, 1);
    } else {
      view.body.setStrokeStyle(2, 0x181d22, 0.55);
    }
  }

  private syncHud(): void {
    const state = this.engine.getState();
    if (this.hudLabel) {
      this.hudLabel.setText([formatSimClock(state.simTimeMs), `Mode: ${state.mode.toUpperCase()}    Speed: ${state.speed}x`]);
    }
    this.pauseBanner?.setVisible(state.mode === "paused");
  }

  private syncThoughtBubble(): void {
    const bubble = this.thoughtBubble;
    if (!bubble) {
      return;
    }
    const state = this.engine.getState();
    const selected = state.sims.find((sim) => sim.id === state.selectedSimId);
    if (!selected) {
      bubble.setVisible(false);
      return;
    }

    const rect = bubble.list[0] as Phaser.GameObjects.Rectangle;
    const text = bubble.list[1] as Phaser.GameObjects.Text;
    const content = `${selected.name}: ${selected.brain.thought}\nMood: ${selected.mood}`;
    text.setText(content);

    const width = 280;
    const height = 54;
    rect.width = width;
    rect.height = height;
    rect.setDisplaySize(width, height);
    text.setPosition(10, 8);

    const bubbleX = Phaser.Math.Clamp(selected.x - width / 2, 12, this.engine.worldWidth - width - 12);
    const bubbleY = Phaser.Math.Clamp(selected.y - 86, 10, this.engine.worldHeight - height - 12);
    bubble.setPosition(bubbleX, bubbleY);
    bubble.setVisible(true);
  }
}

export function resolveNeedColor(need: keyof typeof NEED_CONFIG): string {
  return NEED_CONFIG[need].color;
}
