/**
 * MasterAgent — The Game Director AI
 * 
 * Modeled after OpenClaw's architecture: an AI agent that can observe,
 * reason about, and modify the game world through a structured config.
 * 
 * The user talks to the Master Agent naturally:
 *   "Add a pool to the backyard"
 *   "Make Jonas more aggressive"  
 *   "Redesign the kitchen — make it modern"
 *   "Generate pixel art sprites for all the furniture"
 * 
 * The Master Agent:
 * 1. Reads the current WorldConfig
 * 2. Reads the current WorldState (sim positions, needs, events)
 * 3. Generates a config patch (partial WorldConfig)
 * 4. Applies it to the running simulation
 * 
 * Future: can also trigger image generation for custom sprites.
 */

import type { WorldConfig } from "./worldConfig";

export interface MasterAgentContext {
  config: WorldConfig;
  /** Snapshot of current simulation state as text */
  stateText: string;
  /** Recent events */
  recentEvents: string[];
}

export interface ConfigPatch {
  /** JSON merge patch — nested partial of WorldConfig */
  patch: Partial<WorldConfig>;
  /** What the agent changed, in plain English */
  description: string;
}

/**
 * System prompt for the Master Agent.
 * This would be sent to an LLM alongside the current WorldConfig and state.
 */
export const MASTER_AGENT_SYSTEM_PROMPT = `You are the Game Director for Agent Sims — an AI-powered life simulation.

You control the world by modifying a JSON WorldConfig. You can:
- Add, remove, or reposition rooms
- Add, remove, or modify furniture/objects (with emoji icons)
- Change sim personalities, traits, and backstories
- Adjust game rules (need decay rates, social radius, etc.)
- Set visual themes (colors, style)

Current world dimensions: the coordinate system is {width}x{height} pixels.
Rooms should not overlap. Objects must be placed inside rooms.
Sims are autonomous — you don't control their actions, only their setup.

When the user asks you to change something, respond with a JSON patch object:
{
  "patch": { /* partial WorldConfig to merge */ },
  "description": "What I changed"
}

Be creative! You're designing a living world.`;

/**
 * Apply a partial config patch to the current config.
 * Deep merges, with arrays replaced wholesale (not merged by index).
 */
export function applyConfigPatch(base: WorldConfig, patch: Partial<WorldConfig>): WorldConfig {
  return deepMerge(base, patch) as WorldConfig;
}

function deepMerge(target: unknown, source: unknown): unknown {
  if (Array.isArray(source)) return source;
  if (source === null || source === undefined) return target;
  if (typeof source !== "object") return source;
  if (typeof target !== "object" || target === null) return source;

  const result = { ...(target as Record<string, unknown>) };
  for (const key of Object.keys(source as Record<string, unknown>)) {
    result[key] = deepMerge(result[key], (source as Record<string, unknown>)[key]);
  }
  return result;
}
