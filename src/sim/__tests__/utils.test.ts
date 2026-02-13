import { describe, it, expect } from "vitest";
import { clamp, distance, formatSimClock, createSeededRng, randomBetween, pickRandom } from "../utils";

describe("clamp", () => {
  it("returns value when in range", () => {
    expect(clamp(50)).toBe(50);
  });
  it("clamps to min", () => {
    expect(clamp(-5)).toBe(0);
  });
  it("clamps to max", () => {
    expect(clamp(110)).toBe(100);
  });
  it("uses custom min/max", () => {
    expect(clamp(5, 10, 20)).toBe(10);
    expect(clamp(25, 10, 20)).toBe(20);
  });
});

describe("distance", () => {
  it("returns 0 for same point", () => {
    expect(distance({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
  it("calculates correct distance", () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe("formatSimClock", () => {
  it("formats 0ms as Day 1 00:00", () => {
    expect(formatSimClock(0)).toBe("Day 1 00:00");
  });
  it("formats 90 minutes correctly", () => {
    expect(formatSimClock(90 * 60000)).toBe("Day 1 01:30");
  });
  it("wraps to day 2 after 24 hours", () => {
    expect(formatSimClock(24 * 60 * 60000)).toBe("Day 2 00:00");
  });
});

describe("createSeededRng", () => {
  it("is deterministic", () => {
    const rng1 = createSeededRng(42);
    const rng2 = createSeededRng(42);
    const values1 = Array.from({ length: 10 }, () => rng1());
    const values2 = Array.from({ length: 10 }, () => rng2());
    expect(values1).toEqual(values2);
  });
  it("produces values between 0 and 1", () => {
    const rng = createSeededRng(123);
    for (let i = 0; i < 100; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it("different seeds produce different sequences", () => {
    const rng1 = createSeededRng(1);
    const rng2 = createSeededRng(2);
    const v1 = rng1();
    const v2 = rng2();
    expect(v1).not.toBe(v2);
  });
});

describe("randomBetween", () => {
  it("returns values in range", () => {
    const rng = createSeededRng(99);
    for (let i = 0; i < 50; i++) {
      const v = randomBetween(rng, 10, 20);
      expect(v).toBeGreaterThanOrEqual(10);
      expect(v).toBeLessThanOrEqual(20);
    }
  });
});

describe("pickRandom", () => {
  it("picks from the list", () => {
    const rng = createSeededRng(7);
    const list = ["a", "b", "c"] as const;
    for (let i = 0; i < 20; i++) {
      expect(list).toContain(pickRandom(rng, list));
    }
  });
});
