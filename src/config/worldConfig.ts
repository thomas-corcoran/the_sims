/**
 * WorldConfig — The single source of truth for the entire game world.
 * 
 * This is the JSON document that the Master Agent reads and writes.
 * Everything in the simulation derives from this config.
 * 
 * The Master Agent can:
 * - Redesign room layouts
 * - Add/remove/modify furniture
 * - Change sim personalities and appearances
 * - Adjust game rules and parameters
 * - Set visual themes
 * 
 * Changes are hot-applied — no restart needed.
 */

export interface WorldConfig {
  meta: {
    name: string;
    description: string;
    version: number;
    theme: ThemeConfig;
  };
  world: {
    width: number;
    height: number;
  };
  rooms: RoomConfig[];
  objects: ObjectConfig[];
  sims: SimConfig[];
  rules: RulesConfig;
}

export interface ThemeConfig {
  /** Visual style hint for the renderer */
  style: "modern" | "cozy" | "retro" | "futuristic" | "custom";
  /** Floor color (hex) */
  floorColor: string;
  /** Wall color/opacity */
  wallColor: string;
  /** Background music mood */
  musicMood?: string;
  /** Custom CSS variables to inject */
  cssOverrides?: Record<string, string>;
}

export interface RoomConfig {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  /** Optional emoji/icon shown in room */
  icon?: string;
  /** Room purpose — affects what objects make sense here */
  purpose?: "kitchen" | "living" | "bedroom" | "bathroom" | "hallway" | "outdoor" | "custom";
}

export interface ObjectConfig {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  /** Emoji to render (overrides type default) */
  emoji?: string;
  /** Which needs this object satisfies (key → rate) */
  needEffects?: Record<string, number>;
  /** Optional sprite URL (AI-generated) */
  spriteUrl?: string;
}

export interface SimConfig {
  id: string;
  name: string;
  color: string;
  radius: number;
  traitId: string;
  /** Personality description for LLM prompting */
  personality?: string;
  /** Backstory for richer AI behavior */
  backstory?: string;
  /** Optional avatar URL (AI-generated) */
  avatarUrl?: string;
}

export interface RulesConfig {
  /** Need decay multiplier (higher = needs drop faster) */
  needDecayRate: number;
  /** How often sims rethink their goals (ms) */
  rethinkIntervalMs: number;
  /** Social interaction radius */
  socialRadius: number;
  /** Max relationship value */
  maxRelationship: number;
}

/** Default config — matches the current hardcoded values */
export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  meta: {
    name: "Starter Home",
    description: "A cozy starter home for 6 autonomous AI sims",
    version: 1,
    theme: {
      style: "cozy",
      floorColor: "#d4c4a0",
      wallColor: "#3a2e22",
    },
  },
  world: {
    width: 1200,
    height: 760,
  },
  rooms: [
    { id: "kitchen", name: "Kitchen", x: 20, y: 20, w: 370, h: 340, fill: "#f3d5ad", purpose: "kitchen", icon: "🍳" },
    { id: "lounge", name: "Lounge", x: 410, y: 20, w: 370, h: 340, fill: "#f8c6a6", purpose: "living", icon: "🛋️" },
    { id: "bedroom", name: "Bedroom", x: 800, y: 20, w: 380, h: 340, fill: "#d4cde4", purpose: "bedroom", icon: "🌙" },
    { id: "bathroom", name: "Bathroom", x: 20, y: 380, w: 370, h: 360, fill: "#b9dbe0", purpose: "bathroom", icon: "🚿" },
    { id: "hall", name: "Hall", x: 410, y: 380, w: 770, h: 360, fill: "#edd8b0", purpose: "hallway" },
  ],
  objects: [
    { id: "fridge-main", type: "fridge", label: "Fridge", x: 130, y: 140, radius: 28, color: "#d9effd", emoji: "🍔" },
    { id: "fridge-snacks", type: "fridge", label: "Snack Bar", x: 280, y: 260, radius: 26, color: "#d6eef9", emoji: "🍕" },
    { id: "bed-main", type: "bed", label: "Bed", x: 950, y: 150, radius: 30, color: "#b8b0d8", emoji: "🛏️" },
    { id: "bed-nap", type: "bed", label: "Nap Pod", x: 1080, y: 260, radius: 25, color: "#a79fd1", emoji: "😴" },
    { id: "shower-main", type: "shower", label: "Shower", x: 130, y: 500, radius: 27, color: "#92d4e0", emoji: "🚿" },
    { id: "toilet-main", type: "toilet", label: "Toilet", x: 280, y: 640, radius: 24, color: "#84bccc", emoji: "🚽" },
    { id: "tv-main", type: "tv", label: "TV", x: 560, y: 160, radius: 30, color: "#f7ab7f", emoji: "📺" },
    { id: "tv-arcade", type: "tv", label: "Arcade", x: 680, y: 260, radius: 26, color: "#f1a47a", emoji: "🕹️" },
  ],
  sims: [
    { id: "sim-1", name: "Mina", color: "#5c8ab5", radius: 14, traitId: "active", personality: "Energetic and curious, always the first to try something new" },
    { id: "sim-2", name: "Jonas", color: "#6aad72", radius: 14, traitId: "chill", personality: "Laid-back philosopher who loves deep conversations" },
    { id: "sim-3", name: "Luna", color: "#c77dba", radius: 14, traitId: "nightowl", personality: "Creative night owl, a bit moody but fiercely loyal" },
    { id: "sim-4", name: "Rex", color: "#d4845a", radius: 14, traitId: "active", personality: "Competitive and loud, treats everything like a sport" },
    { id: "sim-5", name: "Aya", color: "#5db8b0", radius: 14, traitId: "chill", personality: "Quiet and observant, remembers everything" },
    { id: "sim-6", name: "Bren", color: "#c95c5c", radius: 14, traitId: "nightowl", personality: "Dramatic storyteller who exaggerates everything" },
  ],
  rules: {
    needDecayRate: 1.0,
    rethinkIntervalMs: 4000,
    socialRadius: 80,
    maxRelationship: 100,
  },
};
