import { describe, it, expect, vi } from "vitest";

// Mock the pathfinding module before importing the engine
vi.mock("../pathfinding", () => {
  return {
    GridPathfinder: class {
      findPath() {
        return Promise.resolve([]);
      }
    },
  };
});

import { SimulationEngine } from "../simulationEngine";

describe("SimulationEngine", () => {
  function createEngine() {
    return new SimulationEngine();
  }

  describe("createInitialState", () => {
    it("creates 6 sims", () => {
      const engine = createEngine();
      expect(engine.getState().sims).toHaveLength(6);
    });

    it("creates the expected objects", () => {
      const engine = createEngine();
      expect(engine.getState().objects.length).toBe(8);
    });

    it("creates the expected rooms", () => {
      const engine = createEngine();
      expect(engine.getState().rooms.length).toBe(5);
    });

    it("starts in menu mode", () => {
      const engine = createEngine();
      expect(engine.getState().mode).toBe("menu");
    });

    it("each sim has valid needs between 0 and 100", () => {
      const engine = createEngine();
      for (const sim of engine.getState().sims) {
        for (const val of Object.values(sim.needs)) {
          expect(val).toBeGreaterThanOrEqual(0);
          expect(val).toBeLessThanOrEqual(100);
        }
      }
    });

    it("initializes relationships for all sim pairs at 0", () => {
      const engine = createEngine();
      const { sims, relationships } = engine.getState();
      const expectedPairs = (sims.length * (sims.length - 1)) / 2;
      expect(Object.keys(relationships)).toHaveLength(expectedPairs);
      expect(engine.getRelationship(sims[0].id, sims[1].id)).toBe(0);
    });
  });

  describe("need decay", () => {
    it("needs decrease after updateRealtime", () => {
      const engine = createEngine();
      engine.start();
      const simBefore = { ...engine.getState().sims[0].needs };
      // Run 5 seconds of simulation
      engine.updateRealtime(5000);
      const simAfter = engine.getState().sims[0].needs;
      expect(simAfter.hunger).toBeLessThan(simBefore.hunger);
      expect(simAfter.energy).toBeLessThan(simBefore.energy);
      expect(simAfter.bladder).toBeLessThan(simBefore.bladder);
    });
  });

  describe("task assignment", () => {
    it("sims get assigned tasks when running", () => {
      const engine = createEngine();
      engine.start();
      engine.updateRealtime(1000);
      const simsWithTasks = engine.getState().sims.filter((s) => s.brain.task !== null);
      expect(simsWithTasks.length).toBeGreaterThan(0);
    });
  });

  describe("setSpeed", () => {
    it("changes speed", () => {
      const engine = createEngine();
      engine.setSpeed(3);
      expect(engine.getState().speed).toBe(3);
    });
  });

  describe("relationships", () => {
    it("clamps adjustments to [-100, 100]", () => {
      const engine = createEngine();
      const [a, b] = engine.getState().sims;
      expect(engine.adjustRelationship(a.id, b.id, 250)).toBe(100);
      expect(engine.adjustRelationship(a.id, b.id, -500)).toBe(-100);
    });
  });

  describe("reset", () => {
    it("returns to initial state", () => {
      const engine = createEngine();
      engine.start();
      engine.updateRealtime(5000);
      engine.reset();
      expect(engine.getState().mode).toBe("menu");
      expect(engine.getState().simTimeMs).toBe(0);
    });

    it("reset produces deterministic state", () => {
      const engine = createEngine();
      const initialSims = engine.getState().sims.map((s) => ({ id: s.id, x: s.x, y: s.y }));
      engine.start();
      engine.updateRealtime(10000);
      engine.reset();
      const resetSims = engine.getState().sims.map((s) => ({ id: s.id, x: s.x, y: s.y }));
      expect(resetSims).toEqual(initialSims);
    });
  });

  describe("selectSimAt", () => {
    it("selects nearest sim within range", () => {
      const engine = createEngine();
      const sim = engine.getState().sims[0];
      engine.selectSimAt({ x: sim.x, y: sim.y });
      expect(engine.getState().selectedSimId).toBe(sim.id);
    });

    it("does not select if too far", () => {
      const engine = createEngine();
      const prev = engine.getState().selectedSimId;
      engine.selectSimAt({ x: -1000, y: -1000 });
      expect(engine.getState().selectedSimId).toBe(prev);
    });
  });
});
