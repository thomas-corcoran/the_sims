import type { Point } from "./types";

export function createSeededRng(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomBetween(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

export function pickRandom<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

export function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function formatSimClock(ms: number): string {
  const totalMinutes = Math.floor(ms / 60000);
  const day = Math.floor(totalMinutes / (24 * 60)) + 1;
  const hour = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minute = totalMinutes % 60;
  return `Day ${day} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
