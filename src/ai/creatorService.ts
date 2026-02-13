/**
 * CreatorService — Calls the larger "creator" LLM for world/sim editing.
 */

import type { WorldObject, RoomDefinition, SimProfile } from "../sim/types";

interface CreatorContext {
  object?: Partial<WorldObject>;
  rooms?: RoomDefinition[];
  existingObjects?: Array<{ id: string; type: string; label: string }>;
}

interface CreatorObjectResult {
  id: string;
  type: string;
  label: string;
  description?: string;
  color: string;
  radius: number;
  effects?: Record<string, number>;
  visual?: Array<Record<string, unknown>>;
  x?: number;
  y?: number;
}

export interface CreatorSimResult {
  id?: string;
  name: string;
  traitId?: string;
  color?: string;
  profile: SimProfile;
}

export interface CreatorEnvironmentResult {
  rooms: RoomDefinition[];
  objects: CreatorObjectResult[];
}

export class CreatorService {
  private readonly apiBase: string;

  constructor(apiBase = "") {
    this.apiBase = apiBase || `${window.location.protocol}//${window.location.hostname}:3001`;
  }

  async editObject(prompt: string, context?: CreatorContext): Promise<CreatorObjectResult> {
    const response = await fetch(`${this.apiBase}/v1/creator/edit-object`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any)?.error?.message ?? `Creator API error ${response.status}`);
    }

    const data = await response.json() as { object: CreatorObjectResult };
    return data.object;
  }

  async createSim(prompt: string, context?: { existingNames?: string[] }): Promise<CreatorSimResult> {
    const response = await fetch(`${this.apiBase}/v1/creator/create-sim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any)?.error?.message ?? `Creator API error ${response.status}`);
    }

    const data = await response.json() as { sim: CreatorSimResult };
    return data.sim;
  }

  async createEnvironment(prompt: string, context?: { existingRooms?: RoomDefinition[] }): Promise<CreatorEnvironmentResult> {
    const response = await fetch(`${this.apiBase}/v1/creator/edit-environment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as any)?.error?.message ?? `Creator API error ${response.status}`);
    }

    const data = await response.json() as { environment: CreatorEnvironmentResult };
    return data.environment;
  }
}
