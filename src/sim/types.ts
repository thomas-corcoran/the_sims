import type { RelationshipMap } from "./relationships";

export type NeedKey = "hunger" | "energy" | "hygiene" | "fun" | "social" | "bladder";

export type ObjectType = string;

export type WorldMode = "menu" | "running" | "paused";

export interface Point {
  x: number;
  y: number;
}

export interface RoomDefinition {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

/** A single draw instruction that the renderer interprets */
export interface DrawCommand {
  shape: "rect" | "circle" | "ellipse" | "line" | "triangle";
  x?: number;          // offset from center
  y?: number;
  w?: number;          // width (rect)
  h?: number;          // height (rect)
  r?: number;          // radius (circle)
  rx?: number;         // x radius (ellipse)
  ry?: number;         // y radius (ellipse)
  x2?: number;         // end x (line)
  y2?: number;         // end y (line)
  fill?: string;       // hex color
  alpha?: number;      // 0-1
  stroke?: string;     // hex stroke color
  strokeWidth?: number;
  rotation?: number;   // degrees
}

export interface ObjectDefinition {
  id: string;
  type: ObjectType;
  label: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  description?: string;        // LLM-readable description of what this object is
  emoji?: string;               // legacy, unused
  effects?: Record<string, number>; // per-object need effects (overrides type-level OBJECT_EFFECTS)
  visual?: DrawCommand[];       // LLM-generated draw commands for rendering
}

export interface NeedMeta {
  label: string;
  color: string;
  weight: number;
  objectType?: ObjectType;
}

export interface TraitDefinition {
  id: string;
  label: string;
  speed: number;
  needWeight: Partial<Record<NeedKey, number>>;
}

export interface SimNeeds extends Record<NeedKey, number> {}

export interface WorldObject extends ObjectDefinition {
  occupiedBy: string | null;
}

export type TaskStage = "routing" | "moving" | "performing";

interface TaskBase {
  kind: "use_object" | "talk" | "wander";
  needKey: NeedKey;
  thought: string;
  stage: TaskStage;
  remainingMs: number;
  waypoints: Point[];
  waypointIndex: number;
}

export interface UseObjectTask extends TaskBase {
  kind: "use_object";
  targetObjectId: string;
}

export interface TalkTask extends TaskBase {
  kind: "talk";
  targetSimId: string;
}

export interface WanderTask extends TaskBase {
  kind: "wander";
  destination: Point;
}

export type AgentTask = UseObjectTask | TalkTask | WanderTask;

export type AIMode = "classic" | "llm";

export interface BrainState {
  thought: string;
  rethinkMs: number;
  lastAnnouncedTask: string;
  task: AgentTask | null;
  aiMode: AIMode;
  llmStatus: "idle" | "thinking" | "error";
}

export interface SimProfile {
  background?: string;
  personality?: string;
  likes?: string[];
  dislikes?: string[];
  habits?: string[];
  physicalFeatures?: string;
  voiceStyle?: string;
  aspiration?: string;
}

export interface SimAgent extends Point {
  id: string;
  name: string;
  color: string;
  radius: number;
  vx: number;
  vy: number;
  traitId: string;
  needs: SimNeeds;
  mood: string;
  moodBoost?: number; // temporary mood modifier from events (-30 to +30), decays over time
  profile?: SimProfile;
  brain: BrainState;
}

export interface SimulationEvent {
  id: string;
  text: string;
  atMs: number;
}

export interface WorldState {
  coordinateSystem: string;
  mode: WorldMode;
  speed: number;
  simTimeMs: number;
  rooms: RoomDefinition[];
  objects: WorldObject[];
  sims: SimAgent[];
  selectedSimId: string;
  events: SimulationEvent[];
  relationships: RelationshipMap;
}
