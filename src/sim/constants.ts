import { z } from "zod";
import type { NeedKey, NeedMeta, ObjectDefinition, RoomDefinition, TraitDefinition } from "./types";

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 760;

export const FIXED_STEP_SECONDS = 1 / 60;
export const FIXED_STEP_MS = 1000 / 60;
export const SIM_RADIUS = 14;
export const SIM_BASE_SPEED = 92;
export const EVENT_LIMIT = 16;
export const PATH_CELL_SIZE = 20;

export const NEEDS: NeedKey[] = ["hunger", "energy", "hygiene", "fun", "social", "bladder"];

export const NEED_CONFIG: Record<NeedKey, NeedMeta> = {
  hunger: { label: "Hunger", color: "#d85b1f", weight: 1.34, objectType: "fridge" },
  energy: { label: "Energy", color: "#4c78a8", weight: 1.1, objectType: "bed" },
  hygiene: { label: "Hygiene", color: "#1f936f", weight: 1.03, objectType: "shower" },
  fun: { label: "Fun", color: "#ef7f44", weight: 0.96, objectType: "tv" },
  social: { label: "Social", color: "#227c9d", weight: 1.16 },
  bladder: { label: "Bladder", color: "#9c6b30", weight: 1.54, objectType: "toilet" },
};

export const NEED_DECAY_PER_SECOND: Record<NeedKey, number> = {
  hunger: 0.56,
  energy: 0.39,
  hygiene: 0.28,
  fun: 0.31,
  social: 0.45,
  bladder: 0.63,
};

export const OBJECT_EFFECTS = {
  fridge: { hunger: 18.5, bladder: -2.8, fun: 1.4 },
  bed: { energy: 21.0, bladder: -1.2, hygiene: -0.45 },
  shower: { hygiene: 20.0, fun: 1.8 },
  toilet: { bladder: 28.0, hygiene: -0.75 },
  tv: { fun: 16.0, social: -0.2 },
};

const roomSchema = z.object({
  name: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  fill: z.string(),
});

const objectSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["fridge", "bed", "shower", "toilet", "tv"]),
  label: z.string().min(1),
  x: z.number(),
  y: z.number(),
  radius: z.number().positive(),
  color: z.string(),
});

const traitSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  speed: z.number().positive(),
  needWeight: z.object({
    hunger: z.number().positive().optional(),
    energy: z.number().positive().optional(),
    hygiene: z.number().positive().optional(),
    fun: z.number().positive().optional(),
    social: z.number().positive().optional(),
    bladder: z.number().positive().optional(),
  }),
});

const roomsRaw = [
  { name: "Kitchen", x: 34, y: 54, w: 330, h: 264, fill: "#f3d5ad" },
  { name: "Lounge", x: 384, y: 54, w: 380, h: 264, fill: "#f8c6a6" },
  { name: "Bedroom", x: 784, y: 54, w: 380, h: 264, fill: "#d4cde4" },
  { name: "Bathroom", x: 34, y: 338, w: 330, h: 312, fill: "#b9dbe0" },
  { name: "Hall", x: 384, y: 338, w: 780, h: 312, fill: "#edd8b0" },
] as const;

const objectsRaw = [
  { id: "fridge-main", type: "fridge", label: "Fridge", x: 118, y: 134, radius: 28, color: "#d9effd" },
  { id: "fridge-snacks", type: "fridge", label: "Snack Bar", x: 264, y: 238, radius: 26, color: "#d6eef9" },
  { id: "bed-main", type: "bed", label: "Bed", x: 940, y: 172, radius: 30, color: "#b8b0d8" },
  { id: "bed-nap", type: "bed", label: "Nap Pod", x: 1084, y: 240, radius: 25, color: "#a79fd1" },
  { id: "shower-main", type: "shower", label: "Shower", x: 118, y: 438, radius: 27, color: "#92d4e0" },
  { id: "toilet-main", type: "toilet", label: "Toilet", x: 268, y: 560, radius: 24, color: "#84bccc" },
  { id: "tv-main", type: "tv", label: "TV", x: 552, y: 172, radius: 30, color: "#f7ab7f" },
  { id: "tv-arcade", type: "tv", label: "Arcade", x: 668, y: 250, radius: 26, color: "#f1a47a" },
] as const;

const traitsRaw = [
  { id: "foodie", label: "Foodie", speed: 1.0, needWeight: { hunger: 1.33 } },
  { id: "neat", label: "Neat", speed: 1.0, needWeight: { hygiene: 1.28 } },
  { id: "loner", label: "Loner", speed: 1.02, needWeight: { social: 0.62, fun: 1.15 } },
  { id: "socialite", label: "Socialite", speed: 1.0, needWeight: { social: 1.44 } },
  { id: "active", label: "Active", speed: 1.14, needWeight: { energy: 1.12, fun: 1.18 } },
  { id: "nightowl", label: "Night Owl", speed: 1.0, needWeight: { energy: 0.86, fun: 1.2 } },
] as const;

export const ROOMS: RoomDefinition[] = z.array(roomSchema).parse(roomsRaw);
export const OBJECTS: ObjectDefinition[] = z.array(objectSchema).parse(objectsRaw);
export const TRAITS: TraitDefinition[] = z.array(traitSchema).parse(traitsRaw);

export const SIM_NAMES = ["Mina", "Jonas", "Leah", "Ravi", "Aya", "Bren", "Nora", "Kian", "Moss", "Iris"] as const;

export const SIM_COLORS = ["#d1495b", "#2a9d8f", "#8f6ad6", "#efb632", "#4c78a8", "#f28482", "#43aa8b"] as const;
