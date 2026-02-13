import type { SimAgent } from "./types";

export type RelationshipMap = Record<string, number>;

export interface RelationshipEntry {
  simId: string;
  value: number;
}

export function createRelationshipKey(simAId: string, simBId: string): string {
  return [simAId, simBId].sort().join("|");
}

export function initializeRelationships(sims: Pick<SimAgent, "id">[]): RelationshipMap {
  const relationships: RelationshipMap = {};
  for (let i = 0; i < sims.length; i += 1) {
    for (let j = i + 1; j < sims.length; j += 1) {
      relationships[createRelationshipKey(sims[i].id, sims[j].id)] = 0;
    }
  }
  return relationships;
}

export function getRelationshipValue(relationships: RelationshipMap, simAId: string, simBId: string): number {
  if (simAId === simBId) return 0;
  return relationships[createRelationshipKey(simAId, simBId)] ?? 0;
}

export function setRelationshipValue(
  relationships: RelationshipMap,
  simAId: string,
  simBId: string,
  value: number,
): number {
  if (simAId === simBId) return 0;
  const next = Math.max(-100, Math.min(100, Math.round(value)));
  relationships[createRelationshipKey(simAId, simBId)] = next;
  return next;
}

export function adjustRelationshipValue(
  relationships: RelationshipMap,
  simAId: string,
  simBId: string,
  delta: number,
): number {
  const current = getRelationshipValue(relationships, simAId, simBId);
  return setRelationshipValue(relationships, simAId, simBId, current + delta);
}

export function getTopRelationshipsForSim(
  relationships: RelationshipMap,
  sims: Pick<SimAgent, "id">[],
  simId: string,
  limit: number,
): RelationshipEntry[] {
  return sims
    .filter((candidate) => candidate.id !== simId)
    .map((candidate) => ({ simId: candidate.id, value: getRelationshipValue(relationships, simId, candidate.id) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, Math.max(0, limit));
}
