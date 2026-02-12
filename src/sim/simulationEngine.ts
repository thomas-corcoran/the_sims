import {
  EVENT_LIMIT,
  FIXED_STEP_MS,
  FIXED_STEP_SECONDS,
  NEED_CONFIG,
  NEED_DECAY_PER_SECOND,
  NEEDS,
  OBJECT_EFFECTS,
  OBJECTS,
  PATH_CELL_SIZE,
  ROOMS,
  SIM_BASE_SPEED,
  SIM_COLORS,
  SIM_NAMES,
  SIM_RADIUS,
  TRAITS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from "./constants";
import { GridPathfinder } from "./pathfinding";
import type {
  AIMode,
  AgentTask,
  NeedKey,
  Point,
  SimAgent,
  SimNeeds,
  TalkTask,
  TraitDefinition,
  UseObjectTask,
  WanderTask,
  WorldMode,
  WorldObject,
  WorldState,
} from "./types";
import { clamp, createSeededRng, distance, pickRandom, randomBetween, round2 } from "./utils";

import type { LLMDecision } from "../ai/types";

const TRAIT_MAP: Record<string, TraitDefinition> = Object.fromEntries(TRAITS.map((trait) => [trait.id, trait]));

type StateListener = (state: WorldState) => void;
type AIBrainFn = (simId: string) => Promise<LLMDecision | null>;
type ConversationStartFn = (simAId: string, simBId: string, message?: string) => Promise<void>;
type AddEventFn = (text: string) => void;

export class SimulationEngine {
  private rng = createSeededRng(20260212);

  private readonly listeners = new Set<StateListener>();

  private aiBrain: AIBrainFn | null = null;

  private conversationStarter: ConversationStartFn | null = null;

  private aiMode: AIMode = "classic";

  private pendingLLMSims = new Set<string>();

  private llmRethinkIntervalMs = 8000;

  private readonly pathfinder = new GridPathfinder(WORLD_WIDTH, WORLD_HEIGHT, PATH_CELL_SIZE, ROOMS);

  private state: WorldState = this.createInitialState();

  get worldWidth(): number {
    return WORLD_WIDTH;
  }

  get worldHeight(): number {
    return WORLD_HEIGHT;
  }

  getState(): WorldState {
    return this.state;
  }

  getAIMode(): AIMode {
    return this.aiMode;
  }

  setAIBrain(brain: AIBrainFn | null): void {
    this.aiBrain = brain;
  }

  setConversationStarter(starter: ConversationStartFn | null): void {
    this.conversationStarter = starter;
  }

  setAIMode(mode: AIMode): void {
    this.aiMode = mode;
    for (const sim of this.state.sims) {
      sim.brain.aiMode = mode;
      if (mode === "classic") {
        sim.brain.llmStatus = "idle";
      }
    }
    this.notify();
  }

  getAddEventFn(): AddEventFn {
    return (text: string) => this.addEvent(text);
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    this.setMode("running");
  }

  togglePause(): void {
    if (this.state.mode === "menu") {
      return;
    }
    this.setMode(this.state.mode === "running" ? "paused" : "running");
  }

  reset(): void {
    this.rng = createSeededRng(20260212);
    this.state = this.createInitialState();
    this.notify();
  }

  setSpeed(speed: number): void {
    this.state.speed = speed;
    this.notify();
  }

  selectSimAt(worldPoint: Point): void {
    const nearest = this.state.sims
      .map((sim) => ({ sim, dist: distance(sim, worldPoint) }))
      .sort((a, b) => a.dist - b.dist)[0];
    if (!nearest || nearest.dist > 30) {
      return;
    }
    this.state.selectedSimId = nearest.sim.id;
    this.notify();
  }

  updateRealtime(deltaMs: number): void {
    if (this.state.mode === "running") {
      this.updateWorld((deltaMs / 1000) * this.state.speed);
      this.notify();
    }
  }

  advanceTime(ms: number): void {
    const steps = Math.max(1, Math.round(Math.max(ms, 0) / FIXED_STEP_MS));
    for (let i = 0; i < steps; i += 1) {
      if (this.state.mode === "running") {
        this.updateWorld(FIXED_STEP_SECONDS * this.state.speed);
      }
    }
    this.notify();
  }

  renderStateToText(): string {
    const payload = {
      coordinateSystem: this.state.coordinateSystem,
      mode: this.state.mode,
      simTimeMinutes: round2(this.state.simTimeMs / 60000),
      speed: this.state.speed,
      selectedSimId: this.state.selectedSimId,
      sims: this.state.sims.map((sim) => ({
        id: sim.id,
        name: sim.name,
        x: round2(sim.x),
        y: round2(sim.y),
        vx: round2(sim.vx),
        vy: round2(sim.vy),
        mood: sim.mood,
        needs: Object.fromEntries(NEEDS.map((need) => [need, Math.round(sim.needs[need])])),
        task: sim.brain.task
          ? {
              kind: sim.brain.task.kind,
              stage: sim.brain.task.stage,
              needKey: sim.brain.task.needKey,
              targetObjectId: "targetObjectId" in sim.brain.task ? sim.brain.task.targetObjectId : null,
              targetSimId: "targetSimId" in sim.brain.task ? sim.brain.task.targetSimId : null,
              thought: sim.brain.thought,
            }
          : null,
      })),
      objects: this.state.objects.map((object) => ({
        id: object.id,
        type: object.type,
        x: object.x,
        y: object.y,
        occupiedBy: object.occupiedBy,
      })),
      events: this.state.events.slice(0, 6).map((event) => ({ at: round2(event.atMs / 1000), text: event.text })),
    };
    return JSON.stringify(payload);
  }

  private createInitialState(): WorldState {
    return {
      coordinateSystem: "Origin at top-left; +x moves right; +y moves downward.",
      mode: "menu",
      speed: 1,
      simTimeMs: 0,
      rooms: ROOMS,
      objects: OBJECTS.map((object) => ({ ...object, occupiedBy: null })),
      sims: this.createSims(),
      selectedSimId: "sim-1",
      events: [
        {
          id: "evt-ready",
          text: "Simulation loaded. Press Start to release autonomous agents.",
          atMs: 0,
        },
      ],
    };
  }

  private createSims(): SimAgent[] {
    const takenTraits: string[] = [];
    const sims: SimAgent[] = [];
    for (let i = 0; i < 6; i += 1) {
      const allowedTraits = TRAITS.filter((trait) => !takenTraits.slice(-2).includes(trait.id));
      const trait = pickRandom(this.rng, allowedTraits);
      takenTraits.push(trait.id);
      sims.push({
        id: `sim-${i + 1}`,
        name: SIM_NAMES[i],
        color: SIM_COLORS[i % SIM_COLORS.length],
        x: randomBetween(this.rng, 410, 1120),
        y: randomBetween(this.rng, 380, 620),
        vx: 0,
        vy: 0,
        radius: SIM_RADIUS,
        traitId: trait.id,
        needs: this.createNeeds(),
        mood: "Calm",
        brain: {
          thought: "Waiting for simulation start.",
          rethinkMs: 0,
          lastAnnouncedTask: "",
          task: null,
          aiMode: "classic",
          llmStatus: "idle",
        },
      });
    }
    return sims;
  }

  private createNeeds(): SimNeeds {
    return {
      hunger: randomBetween(this.rng, 54, 86),
      energy: randomBetween(this.rng, 52, 88),
      hygiene: randomBetween(this.rng, 58, 92),
      fun: randomBetween(this.rng, 50, 86),
      social: randomBetween(this.rng, 52, 88),
      bladder: randomBetween(this.rng, 56, 92),
    };
  }

  private setMode(mode: WorldMode): void {
    const previousMode = this.state.mode;
    this.state.mode = mode;
    if (mode === "running" && previousMode === "menu") {
      this.addEvent("Agents released into the simulation.");
    }
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private addEvent(text: string): void {
    this.state.events.unshift({
      id: `evt-${Math.floor(this.rng() * 1e9)}`,
      text,
      atMs: this.state.simTimeMs,
    });
    if (this.state.events.length > EVENT_LIMIT) {
      this.state.events.length = EVENT_LIMIT;
    }
  }

  private traitNeedWeight(sim: SimAgent, need: NeedKey): number {
    return TRAIT_MAP[sim.traitId]?.needWeight[need] ?? 1;
  }

  private traitSpeed(sim: SimAgent): number {
    return TRAIT_MAP[sim.traitId]?.speed ?? 1;
  }

  private updateWorld(dtSeconds: number): void {
    this.state.simTimeMs += dtSeconds * 1000;
    for (const sim of this.state.sims) {
      this.updateSim(sim, dtSeconds);
    }
  }

  private updateSim(sim: SimAgent, dtSeconds: number): void {
    this.decayNeeds(sim, dtSeconds);
    if (!sim.brain.task || sim.brain.rethinkMs <= 0 || this.shouldInterruptForEmergency(sim)) {
      if (this.aiMode === "llm" && this.aiBrain && !this.pendingLLMSims.has(sim.id)) {
        this.requestLLMDecision(sim);
      }
      // Always fall back to classic if no LLM task yet or in classic mode
      if (!sim.brain.task || sim.brain.rethinkMs <= 0) {
        this.assignTask(sim);
      }
    }

    if (sim.brain.task) {
      const taskKind = sim.brain.task.kind;
      if (taskKind === "use_object") {
        this.resolveUseObjectTask(sim, sim.brain.task, dtSeconds);
      } else if (taskKind === "talk") {
        this.resolveTalkTask(sim, sim.brain.task, dtSeconds);
      } else if (taskKind === "wander") {
        this.resolveWanderTask(sim, sim.brain.task, dtSeconds);
      }
    }

    sim.brain.rethinkMs -= dtSeconds * 1000;
    sim.mood = this.evaluateMood(sim);
  }

  private decayNeeds(sim: SimAgent, dtSeconds: number): void {
    for (const need of NEEDS) {
      sim.needs[need] = clamp(sim.needs[need] - NEED_DECAY_PER_SECOND[need] * dtSeconds);
    }
  }

  private shouldInterruptForEmergency(sim: SimAgent): boolean {
    if (!sim.brain.task) {
      return false;
    }
    const emergencyNeed = NEEDS.find((need) => sim.needs[need] < 12);
    if (!emergencyNeed) {
      return false;
    }
    return sim.brain.task.needKey !== emergencyNeed;
  }

  private evaluateMood(sim: SimAgent): string {
    const values = NEEDS.map((need) => sim.needs[need]);
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    const lowest = Math.min(...values);
    if (lowest < 10) return "Critical";
    if (lowest < 24) return "Stressed";
    if (average > 82) return "Inspired";
    if (average > 68) return "Content";
    if (average > 52) return "Calm";
    return "Uneasy";
  }

  private getObjectById(objectId: string): WorldObject | undefined {
    return this.state.objects.find((object) => object.id === objectId);
  }

  private getSimById(simId: string): SimAgent | undefined {
    return this.state.sims.find((candidate) => candidate.id === simId);
  }

  private announceTask(sim: SimAgent, label: string): void {
    if (sim.brain.lastAnnouncedTask === label) {
      return;
    }
    sim.brain.lastAnnouncedTask = label;
    this.addEvent(`${sim.name}: ${label}`);
  }

  private assignTask(sim: SimAgent): void {
    const candidates: Array<{
      kind: "use_object" | "talk" | "wander";
      score: number;
      needKey: NeedKey;
      targetObjectId?: string;
      targetSimId?: string;
      thought: string;
    }> = [];

    for (const need of NEEDS) {
      const deficit = 100 - sim.needs[need];
      if (deficit < 9) {
        continue;
      }
      const baseScore = deficit * NEED_CONFIG[need].weight * this.traitNeedWeight(sim, need);
      if (need === "social") {
        const partner = this.findClosestSocialTarget(sim);
        if (!partner) continue;
        candidates.push({
          kind: "talk",
          needKey: "social",
          targetSimId: partner.id,
          score: baseScore - distance(sim, partner) * 0.09,
          thought: `I should check in with ${partner.name}.`,
        });
        continue;
      }

      const objectType = NEED_CONFIG[need].objectType;
      if (!objectType) {
        continue;
      }
      const target = this.findBestObject(sim, objectType);
      if (!target) {
        continue;
      }

      const travelPenalty = distance(sim, target) * 0.08;
      const occupancyPenalty = target.occupiedBy && target.occupiedBy !== sim.id ? 18 : 0;
      const urgencyBoost = deficit > 70 ? 14 : 0;
      candidates.push({
        kind: "use_object",
        needKey: need,
        targetObjectId: target.id,
        score: baseScore + urgencyBoost - travelPenalty - occupancyPenalty,
        thought: `Need ${NEED_CONFIG[need].label.toLowerCase()}. Heading to ${target.label}.`,
      });
    }

    candidates.push({
      kind: "wander",
      needKey: "fun",
      score: 6 + (100 - sim.needs.fun) * 0.18,
      thought: "Roaming around for new stimuli.",
    });
    candidates.sort((a, b) => b.score - a.score);
    const top = candidates[0];

    if (!top || top.kind === "wander") {
      const destination = this.randomWalkablePoint();
      const wanderTask: WanderTask = {
        kind: "wander",
        needKey: "fun",
        stage: "routing",
        thought: "Looking for something interesting...",
        destination,
        remainingMs: randomBetween(this.rng, 2200, 4500),
        waypoints: [destination],
        waypointIndex: 0,
      };
      sim.brain.task = wanderTask;
      sim.brain.thought = wanderTask.thought;
      sim.brain.rethinkMs = randomBetween(this.rng, 1000, 2200);
      this.announceTask(sim, "wandering to self-regulate.");
      this.planRoute(sim, wanderTask, destination);
      return;
    }

    if (top.kind === "talk" && top.targetSimId) {
      const partner = this.getSimById(top.targetSimId);
      if (!partner) {
        sim.brain.task = null;
        return;
      }
      const task: TalkTask = {
        kind: "talk",
        needKey: "social",
        stage: "moving",
        thought: top.thought,
        targetSimId: partner.id,
        remainingMs: randomBetween(this.rng, 3500, 6500),
        waypoints: [],
        waypointIndex: 0,
      };
      sim.brain.task = task;
      sim.brain.thought = task.thought;
      sim.brain.rethinkMs = randomBetween(this.rng, 1400, 2500);
      this.announceTask(sim, `starting a chat with ${partner.name}.`);
      return;
    }

    if (top.kind === "use_object" && top.targetObjectId) {
      const targetObject = this.getObjectById(top.targetObjectId);
      if (!targetObject) {
        sim.brain.task = null;
        return;
      }
      const task: UseObjectTask = {
        kind: "use_object",
        needKey: top.needKey,
        stage: "routing",
        thought: top.thought,
        targetObjectId: targetObject.id,
        remainingMs: randomBetween(this.rng, 5000, 9000),
        waypoints: [{ x: targetObject.x, y: targetObject.y }],
        waypointIndex: 0,
      };
      sim.brain.task = task;
      sim.brain.thought = task.thought;
      sim.brain.rethinkMs = randomBetween(this.rng, 1200, 2200);
      this.announceTask(sim, top.thought.replace("Need ", "").replace("Heading to ", "heading to "));
      this.planRoute(sim, task, targetObject);
    }
  }

  private requestLLMDecision(sim: SimAgent): void {
    if (!this.aiBrain || this.pendingLLMSims.has(sim.id)) return;
    this.pendingLLMSims.add(sim.id);
    sim.brain.llmStatus = "thinking";

    this.aiBrain(sim.id).then((decision) => {
      this.pendingLLMSims.delete(sim.id);
      if (!decision) {
        sim.brain.llmStatus = "idle";
        return;
      }

      sim.brain.llmStatus = "idle";
      sim.brain.aiMode = "llm";

      if (decision.action === "use_object" && decision.targetObjectId) {
        const targetObject = this.getObjectById(decision.targetObjectId);
        if (!targetObject) return;
        const needKey = this.objectTypeToNeed(targetObject.type);
        const task: UseObjectTask = {
          kind: "use_object",
          needKey,
          stage: "routing",
          thought: decision.thought,
          targetObjectId: targetObject.id,
          remainingMs: randomBetween(this.rng, 5000, 9000),
          waypoints: [{ x: targetObject.x, y: targetObject.y }],
          waypointIndex: 0,
        };
        sim.brain.task = task;
        sim.brain.thought = decision.thought;
        sim.brain.rethinkMs = this.llmRethinkIntervalMs;
        this.announceTask(sim, `🤖 ${decision.thought}`);
        this.planRoute(sim, task, targetObject);
      } else if (decision.action === "talk" && decision.targetSimId) {
        const partner = this.getSimById(decision.targetSimId);
        if (!partner) return;
        const task: TalkTask = {
          kind: "talk",
          needKey: "social",
          stage: "moving",
          thought: decision.thought,
          targetSimId: partner.id,
          remainingMs: randomBetween(this.rng, 3500, 6500),
          waypoints: [],
          waypointIndex: 0,
        };
        sim.brain.task = task;
        sim.brain.thought = decision.thought;
        sim.brain.rethinkMs = this.llmRethinkIntervalMs;
        this.announceTask(sim, `🤖 ${decision.thought}`);

        // Start a conversation if we have a conversation system
        if (this.conversationStarter) {
          this.conversationStarter(sim.id, partner.id, decision.message);
        }
      } else {
        // wander
        const destination = this.randomWalkablePoint();
        const task: WanderTask = {
          kind: "wander",
          needKey: "fun",
          stage: "routing",
          thought: decision.thought,
          destination,
          remainingMs: randomBetween(this.rng, 2200, 4500),
          waypoints: [destination],
          waypointIndex: 0,
        };
        sim.brain.task = task;
        sim.brain.thought = decision.thought;
        sim.brain.rethinkMs = this.llmRethinkIntervalMs;
        this.announceTask(sim, `🤖 ${decision.thought}`);
        this.planRoute(sim, task, destination);
      }

      this.notify();
    }).catch((error) => {
      console.warn(`[Engine] LLM decision failed for ${sim.id}:`, error);
      this.pendingLLMSims.delete(sim.id);
      sim.brain.llmStatus = "error";
    });
  }

  private objectTypeToNeed(type: string): NeedKey {
    const map: Record<string, NeedKey> = {
      fridge: "hunger",
      bed: "energy",
      shower: "hygiene",
      toilet: "bladder",
      tv: "fun",
    };
    return map[type] ?? "fun";
  }

  private findClosestSocialTarget(sim: SimAgent): SimAgent | undefined {
    return this.state.sims
      .filter((candidate) => candidate.id !== sim.id)
      .sort((a, b) => distance(sim, a) - distance(sim, b))[0];
  }

  private findBestObject(sim: SimAgent, type: WorldObject["type"]): WorldObject | undefined {
    return this.state.objects
      .filter((object) => object.type === type)
      .sort((a, b) => distance(sim, a) - distance(sim, b))[0];
  }

  private randomWalkablePoint(): Point {
    const room = pickRandom(this.rng, ROOMS);
    return {
      x: randomBetween(this.rng, room.x + 30, room.x + room.w - 30),
      y: randomBetween(this.rng, room.y + 30, room.y + room.h - 30),
    };
  }

  private planRoute(sim: SimAgent, task: AgentTask, destination: Point): void {
    this.pathfinder.findPath(sim, destination).then((waypoints) => {
      if (sim.brain.task !== task) {
        return;
      }
      task.waypoints = waypoints;
      task.waypointIndex = 0;
      if (task.stage === "routing") {
        task.stage = "moving";
      }
    });
  }

  private resolveUseObjectTask(sim: SimAgent, task: UseObjectTask, dtSeconds: number): void {
    const target = this.getObjectById(task.targetObjectId);
    if (!target) {
      sim.brain.task = null;
      return;
    }

    if (task.stage === "routing" || task.stage === "moving") {
      if (target.occupiedBy && target.occupiedBy !== sim.id) {
        sim.vx = 0;
        sim.vy = 0;
        sim.brain.thought = `${target.label} is busy. Re-evaluating...`;
        sim.brain.rethinkMs = Math.min(sim.brain.rethinkMs, 300);
        return;
      }

      const arrived = this.moveAlongWaypoints(sim, task, { x: target.x, y: target.y }, dtSeconds, sim.radius + target.radius - 8);
      if (arrived) {
        target.occupiedBy = sim.id;
        task.stage = "performing";
        sim.brain.thought = `Using ${target.label} for ${NEED_CONFIG[task.needKey].label.toLowerCase()}.`;
      }
      return;
    }

    if (target.occupiedBy !== sim.id) {
      task.stage = "moving";
      return;
    }

    task.remainingMs -= dtSeconds * 1000;
    for (const [need, delta] of Object.entries(OBJECT_EFFECTS[target.type])) {
      const key = need as NeedKey;
      sim.needs[key] = clamp(sim.needs[key] + delta * dtSeconds);
    }

    if (task.remainingMs <= 0 || sim.needs[task.needKey] > 94) {
      target.occupiedBy = null;
      sim.brain.task = null;
      sim.brain.rethinkMs = 0;
      sim.brain.thought = `Done with ${target.label}. Choosing next goal.`;
    }
  }

  private resolveTalkTask(sim: SimAgent, task: TalkTask, dtSeconds: number): void {
    const partner = this.getSimById(task.targetSimId);
    if (!partner) {
      sim.brain.task = null;
      return;
    }

    if (task.stage === "routing") {
      task.stage = "moving";
    }

    if (task.stage === "moving") {
      const arrived = this.moveSimToward(sim, partner, dtSeconds, sim.radius + partner.radius + 18);
      if (arrived) {
        task.stage = "performing";
        sim.brain.thought = `Talking with ${partner.name}.`;
      }
      return;
    }

    if (distance(sim, partner) > 115) {
      task.stage = "moving";
      return;
    }

    task.remainingMs -= dtSeconds * 1000;
    sim.vx = 0;
    sim.vy = 0;
    sim.needs.social = clamp(sim.needs.social + 16 * dtSeconds);
    sim.needs.fun = clamp(sim.needs.fun + 4 * dtSeconds);
    partner.needs.social = clamp(partner.needs.social + 7 * dtSeconds);
    partner.needs.fun = clamp(partner.needs.fun + 2 * dtSeconds);

    if (task.remainingMs <= 0 || sim.needs.social > 90) {
      sim.brain.task = null;
      sim.brain.rethinkMs = 0;
      sim.brain.thought = "Chat complete. Back to planning.";
    }
  }

  private resolveWanderTask(sim: SimAgent, task: WanderTask, dtSeconds: number): void {
    if (task.stage === "routing") {
      task.stage = "moving";
    }
    const arrived = this.moveAlongWaypoints(sim, task, task.destination, dtSeconds, 10);
    task.remainingMs -= dtSeconds * 1000;
    sim.brain.thought = task.thought;
    if (arrived || task.remainingMs <= 0) {
      sim.brain.task = null;
      sim.brain.rethinkMs = 0;
    }
  }

  private moveAlongWaypoints(
    sim: SimAgent,
    task: AgentTask,
    finalTarget: Point,
    dtSeconds: number,
    arriveDistance: number,
  ): boolean {
    const waypoint = task.waypoints[task.waypointIndex] ?? finalTarget;
    const reached = this.moveSimToward(sim, waypoint, dtSeconds, arriveDistance);
    if (reached) {
      task.waypointIndex += 1;
      const done = task.waypointIndex >= task.waypoints.length;
      if (done) {
        sim.vx = 0;
        sim.vy = 0;
      }
      return done;
    }
    return false;
  }

  private moveSimToward(sim: SimAgent, target: Point, dtSeconds: number, arriveDistance = 6): boolean {
    const dx = target.x - sim.x;
    const dy = target.y - sim.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= arriveDistance) {
      sim.vx = 0;
      sim.vy = 0;
      return true;
    }

    const speed = SIM_BASE_SPEED * this.traitSpeed(sim);
    const step = Math.min(speed * dtSeconds, Math.max(0, dist - arriveDistance));
    const nx = dx / (dist || 1);
    const ny = dy / (dist || 1);

    sim.vx = nx * speed;
    sim.vy = ny * speed;
    sim.x += nx * step;
    sim.y += ny * step;
    sim.x = clamp(sim.x, sim.radius + 8, WORLD_WIDTH - sim.radius - 8);
    sim.y = clamp(sim.y, sim.radius + 8, WORLD_HEIGHT - sim.radius - 8);
    return false;
  }
}
