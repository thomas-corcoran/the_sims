/**
 * Furniture renderer — stylized top-down furniture drawn with Phaser graphics.
 * 
 * Design language:
 * - Clean geometric shapes, slightly rounded
 * - Consistent top-left lighting (highlights top/left, shadows bottom/right)
 * - Muted palette derived from room colors
 * - Subtle depth through layered fills
 */

import Phaser from "phaser";

interface FurnitureOpts {
  x: number;
  y: number;
  scale?: number;
}

type DrawFn = (scene: Phaser.Scene, opts: FurnitureOpts) => Phaser.GameObjects.Container;

function hex(color: string): number {
  return Number.parseInt(color.replace("#", ""), 16);
}

/** Fridge — tall rounded rectangle with handle and shelf line */
const drawFridge: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  const shadow = scene.add.rectangle(2 * s, 2 * s, 36 * s, 48 * s, 0x000000, 0.08);
  shadow.setStrokeStyle(0);
  c.add(shadow);

  // Body
  const body = scene.add.rectangle(0, 0, 36 * s, 48 * s, hex("#e8eef2"), 1);
  body.setStrokeStyle(1.5 * s, hex("#b0bec5"), 1);
  c.add(body);

  // Freezer section (top)
  const freezer = scene.add.rectangle(0, -12 * s, 32 * s, 18 * s, hex("#d5dfe6"), 1);
  freezer.setStrokeStyle(1 * s, hex("#b0bec5"), 0.5);
  c.add(freezer);

  // Divider line
  const divider = scene.add.rectangle(0, -2 * s, 30 * s, 1.5 * s, hex("#90a4ae"), 0.6);
  c.add(divider);

  // Handle
  const handle = scene.add.rectangle(12 * s, 4 * s, 2 * s, 14 * s, hex("#78909c"), 1);
  handle.setStrokeStyle(0.5 * s, hex("#607d8b"), 0.5);
  c.add(handle);

  // Highlight (top edge)
  const hl = scene.add.rectangle(0, -23 * s, 34 * s, 2 * s, 0xffffff, 0.15);
  c.add(hl);

  return c;
};

/** Bed — mattress with pillow and blanket */
const drawBed: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  c.add(scene.add.rectangle(2 * s, 2 * s, 50 * s, 38 * s, 0x000000, 0.08));

  // Frame
  c.add(scene.add.rectangle(0, 0, 50 * s, 38 * s, hex("#8d6e63"), 1)
    .setStrokeStyle(1.5 * s, hex("#6d4c41"), 0.8));

  // Mattress
  c.add(scene.add.rectangle(0, 1 * s, 46 * s, 32 * s, hex("#e8e0d8"), 1)
    .setStrokeStyle(1 * s, hex("#d7cfc7"), 1));

  // Blanket (bottom 60%)
  c.add(scene.add.rectangle(0, 7 * s, 44 * s, 18 * s, hex("#7986cb"), 0.7)
    .setStrokeStyle(1 * s, hex("#5c6bc0"), 0.4));

  // Pillow
  const pill = scene.add.ellipse(0, -10 * s, 26 * s, 12 * s, hex("#f5f0eb"), 1);
  pill.setStrokeStyle(1 * s, hex("#e0d8d0"), 0.8);
  c.add(pill);

  // Highlight
  c.add(scene.add.rectangle(0, -18 * s, 48 * s, 2 * s, 0xffffff, 0.1));

  return c;
};

/** Shower — square base with shower head and water lines */
const drawShower: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  c.add(scene.add.rectangle(2 * s, 2 * s, 40 * s, 40 * s, 0x000000, 0.08));

  // Base (tiled floor)
  c.add(scene.add.rectangle(0, 0, 40 * s, 40 * s, hex("#b2dfdb"), 1)
    .setStrokeStyle(1.5 * s, hex("#80cbc4"), 1));

  // Tile grid
  const tg = scene.add.graphics();
  tg.lineStyle(0.5 * s, hex("#80cbc4"), 0.3);
  for (let i = -15; i <= 15; i += 10) {
    tg.lineBetween(x + i * s, y - 18 * s, x + i * s, y + 18 * s);
    tg.lineBetween(x - 18 * s, y + i * s, x + 18 * s, y + i * s);
  }
  // Don't add tg to container — it's in world coords

  // Shower head (circle top-right)
  c.add(scene.add.circle(10 * s, -12 * s, 6 * s, hex("#90a4ae"), 1)
    .setStrokeStyle(1 * s, hex("#78909c"), 0.8));

  // Water drops
  const drops = scene.add.graphics();
  drops.fillStyle(hex("#4dd0e1"), 0.3);
  drops.fillCircle(x + 8 * s, y - 2 * s, 2 * s);
  drops.fillCircle(x + 12 * s, y + 4 * s, 1.5 * s);
  drops.fillCircle(x + 6 * s, y + 6 * s, 1.8 * s);

  // Drain (center)
  c.add(scene.add.circle(0, 4 * s, 3 * s, hex("#78909c"), 0.5));

  return c;
};

/** Toilet — bowl shape from top */
const drawToilet: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  c.add(scene.add.ellipse(2 * s, 2 * s, 28 * s, 34 * s, 0x000000, 0.08));

  // Tank (back rectangle)
  c.add(scene.add.rectangle(0, -12 * s, 22 * s, 10 * s, hex("#e0e0e0"), 1)
    .setStrokeStyle(1 * s, hex("#bdbdbd"), 0.8));

  // Bowl (oval)
  c.add(scene.add.ellipse(0, 4 * s, 26 * s, 28 * s, hex("#f5f5f5"), 1)
    .setStrokeStyle(1.5 * s, hex("#e0e0e0"), 1));

  // Inner bowl
  c.add(scene.add.ellipse(0, 5 * s, 18 * s, 20 * s, hex("#e3f2fd"), 0.6)
    .setStrokeStyle(1 * s, hex("#bbdefb"), 0.5));

  // Seat line
  c.add(scene.add.ellipse(0, 4 * s, 24 * s, 26 * s, 0x000000, 0)
    .setStrokeStyle(1 * s, hex("#bdbdbd"), 0.4));

  // Flush handle
  c.add(scene.add.rectangle(8 * s, -12 * s, 6 * s, 2 * s, hex("#90a4ae"), 0.8));

  return c;
};

/** TV — screen with stand */
const drawTV: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  c.add(scene.add.rectangle(2 * s, 2 * s, 48 * s, 32 * s, 0x000000, 0.08));

  // Screen body
  c.add(scene.add.rectangle(0, 0, 48 * s, 32 * s, hex("#263238"), 1)
    .setStrokeStyle(1.5 * s, hex("#37474f"), 1));

  // Screen display
  c.add(scene.add.rectangle(0, -1 * s, 42 * s, 26 * s, hex("#1a237e"), 0.3)
    .setStrokeStyle(0));

  // Screen glare
  c.add(scene.add.rectangle(-8 * s, -6 * s, 12 * s, 8 * s, 0xffffff, 0.06));

  // Stand
  c.add(scene.add.rectangle(0, 18 * s, 20 * s, 4 * s, hex("#455a64"), 1)
    .setStrokeStyle(1 * s, hex("#37474f"), 0.6));

  // Power LED
  c.add(scene.add.circle(18 * s, 12 * s, 1.5 * s, hex("#4caf50"), 0.8));

  return c;
};

/** Arcade — retro cabinet from top */
const drawArcade: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow
  c.add(scene.add.rectangle(2 * s, 2 * s, 34 * s, 42 * s, 0x000000, 0.08));

  // Cabinet body
  c.add(scene.add.rectangle(0, 0, 34 * s, 42 * s, hex("#4a148c"), 1)
    .setStrokeStyle(1.5 * s, hex("#6a1b9a"), 0.8));

  // Screen
  c.add(scene.add.rectangle(0, -6 * s, 26 * s, 18 * s, hex("#1b5e20"), 0.6)
    .setStrokeStyle(1 * s, hex("#2e7d32"), 0.4));

  // Pixel art dots on screen
  const pixels = scene.add.graphics();
  pixels.fillStyle(hex("#76ff03"), 0.5);
  const px = [-6, -2, 2, 6];
  const py = [-10, -6];
  for (const pxi of px) for (const pyi of py) {
    if (Math.random() > 0.4) pixels.fillRect(x + pxi * s, y + pyi * s, 2 * s, 2 * s);
  }

  // Joystick
  c.add(scene.add.circle(-4 * s, 10 * s, 3 * s, hex("#f44336"), 1)
    .setStrokeStyle(0.5 * s, hex("#d32f2f"), 0.6));

  // Buttons
  c.add(scene.add.circle(6 * s, 9 * s, 2.5 * s, hex("#2196f3"), 0.8));
  c.add(scene.add.circle(12 * s, 11 * s, 2.5 * s, hex("#ffeb3b"), 0.8));

  // Coin slot
  c.add(scene.add.rectangle(0, 17 * s, 8 * s, 2 * s, hex("#ffd54f"), 0.6));

  return c;
};

/** Couch — top-down L-shaped sofa */
const drawCouch: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.rectangle(2 * s, 2 * s, 56 * s, 32 * s, 0x000000, 0.08));
  // Back
  c.add(scene.add.rectangle(0, -8 * s, 56 * s, 14 * s, hex("#8d6e63"), 1)
    .setStrokeStyle(1.5 * s, hex("#6d4c41"), 0.8));
  // Seat cushions
  c.add(scene.add.rectangle(-12 * s, 6 * s, 24 * s, 18 * s, hex("#a1887f"), 1)
    .setStrokeStyle(1 * s, hex("#8d6e63"), 0.5));
  c.add(scene.add.rectangle(12 * s, 6 * s, 24 * s, 18 * s, hex("#a1887f"), 1)
    .setStrokeStyle(1 * s, hex("#8d6e63"), 0.5));
  // Pillows
  c.add(scene.add.ellipse(-18 * s, -4 * s, 12 * s, 10 * s, hex("#c8e6c9"), 0.8));
  c.add(scene.add.ellipse(18 * s, -4 * s, 12 * s, 10 * s, hex("#bbdefb"), 0.8));
  return c;
};

/** Bookshelf — top-down rectangular shelf with book spines */
const drawBookshelf: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.rectangle(2 * s, 2 * s, 38 * s, 20 * s, 0x000000, 0.08));
  c.add(scene.add.rectangle(0, 0, 38 * s, 20 * s, hex("#5d4037"), 1)
    .setStrokeStyle(1.5 * s, hex("#4e342e"), 0.8));
  // Book spines
  const colors = ["#e53935", "#1e88e5", "#43a047", "#fb8c00", "#8e24aa", "#00acc1"];
  for (let i = 0; i < 6; i++) {
    c.add(scene.add.rectangle((-13 + i * 5.2) * s, 0, 4 * s, 16 * s, hex(colors[i]), 0.85));
  }
  return c;
};

/** Stereo — speaker system */
const drawStereo: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.rectangle(2 * s, 2 * s, 34 * s, 24 * s, 0x000000, 0.08));
  c.add(scene.add.rectangle(0, 0, 34 * s, 24 * s, hex("#37474f"), 1)
    .setStrokeStyle(1.5 * s, hex("#263238"), 0.8));
  // Speaker cones
  c.add(scene.add.circle(-8 * s, 0, 6 * s, hex("#455a64"), 1)
    .setStrokeStyle(1 * s, hex("#546e7a"), 0.6));
  c.add(scene.add.circle(8 * s, 0, 6 * s, hex("#455a64"), 1)
    .setStrokeStyle(1 * s, hex("#546e7a"), 0.6));
  // LED
  c.add(scene.add.circle(0, -8 * s, 2 * s, hex("#76ff03"), 0.7));
  return c;
};

/** Piano — top-down grand piano shape */
const drawPiano: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.rectangle(2 * s, 2 * s, 44 * s, 36 * s, 0x000000, 0.08));
  // Body
  c.add(scene.add.rectangle(0, 0, 44 * s, 36 * s, hex("#212121"), 1)
    .setStrokeStyle(1.5 * s, hex("#424242"), 0.8));
  // Keys area
  c.add(scene.add.rectangle(0, 10 * s, 38 * s, 10 * s, hex("#fafafa"), 1)
    .setStrokeStyle(0.5 * s, hex("#e0e0e0"), 0.5));
  // Black keys
  for (let i = 0; i < 5; i++) {
    c.add(scene.add.rectangle((-14 + i * 7) * s, 9 * s, 3 * s, 6 * s, hex("#212121"), 1));
  }
  // Lid shine
  c.add(scene.add.rectangle(-6 * s, -8 * s, 20 * s, 4 * s, 0xffffff, 0.06));
  return c;
};

/** Bench — simple garden bench from top */
const drawBench: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.rectangle(2 * s, 2 * s, 46 * s, 18 * s, 0x000000, 0.08));
  // Seat planks
  c.add(scene.add.rectangle(0, 0, 46 * s, 18 * s, hex("#a1887f"), 1)
    .setStrokeStyle(1.5 * s, hex("#8d6e63"), 0.8));
  c.add(scene.add.rectangle(0, -3 * s, 42 * s, 1.5 * s, hex("#6d4c41"), 0.3));
  c.add(scene.add.rectangle(0, 3 * s, 42 * s, 1.5 * s, hex("#6d4c41"), 0.3));
  // Legs
  c.add(scene.add.rectangle(-18 * s, 0, 3 * s, 16 * s, hex("#6d4c41"), 0.6));
  c.add(scene.add.rectangle(18 * s, 0, 3 * s, 16 * s, hex("#6d4c41"), 0.6));
  return c;
};

/** Plant — potted plant from top */
const drawPlant: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  // Pot
  c.add(scene.add.circle(0, 4 * s, 10 * s, hex("#8d6e63"), 1)
    .setStrokeStyle(1 * s, hex("#6d4c41"), 0.8));
  // Soil
  c.add(scene.add.circle(0, 4 * s, 7 * s, hex("#3e2723"), 0.6));
  // Leaves
  c.add(scene.add.ellipse(-6 * s, -6 * s, 14 * s, 10 * s, hex("#4caf50"), 0.8));
  c.add(scene.add.ellipse(6 * s, -4 * s, 12 * s, 10 * s, hex("#66bb6a"), 0.7));
  c.add(scene.add.ellipse(0, -10 * s, 10 * s, 12 * s, hex("#43a047"), 0.75));
  return c;
};

/** Generic fallback — simple colored circle with label-based icon */
const drawGeneric: DrawFn = (scene, { x, y, scale = 1 }) => {
  const c = scene.add.container(x, y);
  const s = scale;
  c.add(scene.add.circle(0, 0, 16 * s, hex("#78909c"), 0.4)
    .setStrokeStyle(1.5 * s, hex("#546e7a"), 0.6));
  c.add(scene.add.circle(0, 0, 10 * s, hex("#90a4ae"), 0.3));
  return c;
};

/** Map of object type → sub-type → draw function */
const DRAW_MAP: Record<string, DrawFn> = {
  fridge: drawFridge,
  bed: drawBed,
  shower: drawShower,
  toilet: drawToilet,
  tv: drawTV,
  couch: drawCouch,
  bookshelf: drawBookshelf,
  stereo: drawStereo,
  piano: drawPiano,
  bench: drawBench,
  plant: drawPlant,
};

/** Special overrides for specific object IDs */
const ID_OVERRIDES: Record<string, DrawFn> = {
  "tv-arcade": drawArcade,
  "bed-nap": (scene, opts) => drawBed(scene, { ...opts, scale: (opts.scale ?? 1) * 0.8 }),
  "fridge-snacks": (scene, opts) => drawFridge(scene, { ...opts, scale: (opts.scale ?? 1) * 0.85 }),
};

/** Render LLM-generated draw commands into a Phaser container */
function drawFromCommands(
  scene: Phaser.Scene,
  commands: DrawCommand[],
  x: number,
  y: number,
  scale: number,
): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const s = scale;

  // Shadow (always add one for consistency)
  c.add(scene.add.ellipse(2 * s, 2 * s, 40 * s, 12 * s, 0x000000, 0.06));

  for (const cmd of commands) {
    const cx = (cmd.x ?? 0) * s;
    const cy = (cmd.y ?? 0) * s;
    const alpha = cmd.alpha ?? 1;
    const fillColor = cmd.fill ? hex(cmd.fill) : 0x888888;
    const strokeColor = cmd.stroke ? hex(cmd.stroke) : undefined;
    const strokeWidth = (cmd.strokeWidth ?? 0) * s;

    let obj: Phaser.GameObjects.Shape | undefined;

    switch (cmd.shape) {
      case "rect": {
        const w = (cmd.w ?? 30) * s;
        const h = (cmd.h ?? 20) * s;
        obj = scene.add.rectangle(cx, cy, w, h, fillColor, alpha);
        break;
      }
      case "circle": {
        const r = (cmd.r ?? 10) * s;
        obj = scene.add.circle(cx, cy, r, fillColor, alpha);
        break;
      }
      case "ellipse": {
        const rx = (cmd.rx ?? 15) * s;
        const ry = (cmd.ry ?? 10) * s;
        obj = scene.add.ellipse(cx, cy, rx * 2, ry * 2, fillColor, alpha);
        break;
      }
      case "triangle": {
        const r = (cmd.r ?? 12) * s;
        obj = scene.add.triangle(cx, cy, 0, r, r, -r, -r, -r, fillColor, alpha);
        break;
      }
      case "line": {
        const x2 = (cmd.x2 ?? 10) * s;
        const y2 = (cmd.y2 ?? 0) * s;
        const gfx = scene.add.graphics();
        gfx.lineStyle(strokeWidth || 1.5 * s, fillColor, alpha);
        gfx.lineBetween(x + cx, y + cy, x + x2, y + y2);
        // Lines don't go in container (world coords)
        continue;
      }
    }

    if (obj) {
      if (strokeColor !== undefined && strokeWidth > 0) {
        obj.setStrokeStyle(strokeWidth, strokeColor, alpha);
      }
      if (cmd.rotation) {
        obj.setAngle(cmd.rotation);
      }
      c.add(obj);
    }
  }

  return c;
}

import type { DrawCommand } from "../sim/types";

export function drawFurniture(
  scene: Phaser.Scene,
  objectId: string,
  objectType: string,
  x: number,
  y: number,
  radius: number,
  visual?: DrawCommand[],
): Phaser.GameObjects.Container {
  const scale = radius / 24; // normalize around a 24px base radius

  // If the object has LLM-generated visual commands, use those
  if (visual && visual.length > 0) {
    return drawFromCommands(scene, visual, x, y, scale);
  }

  // Fall back to built-in renderers
  const drawFn = ID_OVERRIDES[objectId] ?? DRAW_MAP[objectType] ?? drawGeneric;
  return drawFn(scene, { x, y, scale });
}
