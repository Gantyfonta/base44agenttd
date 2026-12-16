/**
 * Shared data contracts.
 *
 * Everything the game can be told to do lives here as a plain data shape, so the
 * JSON files in /src/data are the single source of truth for balance and content.
 * The engine never branches on a tower or enemy id.
 */

export type TargetPriority = 'first' | 'last' | 'strong' | 'close';
export type DamageType = 'physical' | 'energy' | 'true';

/**
 * Reusable effect primitives. Every tower ability is composed from these, so new
 * content can be authored in JSON without touching the engine.
 */
export type EffectSpec =
  | { kind: 'damage'; amount: number }
  | { kind: 'aoe'; radius: number; damageScale?: number }
  | { kind: 'slow'; percent: number; duration: number }
  | { kind: 'stun'; chance: number; duration: number }
  | { kind: 'knockback'; chance: number; distance: number }
  | { kind: 'dot'; dps: number; duration: number; maxStacks?: number }
  | { kind: 'buff'; range: number; damageBonus?: number; speedBonus?: number }
  | { kind: 'chain'; jumps: number; falloff: number; range: number }
  | { kind: 'pierce'; count: number };

export interface TowerStats {
  damage: number;
  range: number;
  attackSpeed: number;
  projectileSpeed: number;
  [extra: string]: number;
}

export interface TowerNodeDef {
  id: string;
  name: string;
  description?: string;
  cost: number;
  /** Node ids that must already be purchased before this one unlocks. */
  requires: string[];
  /** Additive deltas applied on top of the tower's base stats. */
  stats?: Record<string, number>;
  /** Effects appended to the tower's base effect list. */
  effects?: EffectSpec[];
}

export interface TowerDef {
  id: string;
  name: string;
  description: string;
  cost: number;
  category: string;
  targeting: { priority: TargetPriority; canHitFlying: boolean; damageType: DamageType };
  stats: TowerStats;
  effects: EffectSpec[];
  nodes: TowerNodeDef[];
}

export interface EnemyDef {
  id: string;
  name: string;
  hp: number;
  speed: number;
  bounty: number;
  armor: number;
  flying: boolean;
  resistances?: { slow?: number; stun?: number; knockback?: number };
  shape?: string;
  scale?: number;
}

export interface WaveGroup {
  enemy: string;
  count: number;
  /** Seconds between spawns inside this group. */
  spacing: number;
  /** Seconds to wait after the previous group before this one starts. */
  delay?: number;
}

export interface WaveDef {
  groups: WaveGroup[];
  reward?: number;
}

export interface ScalingDef {
  mode: 'linear' | 'exponential';
  hpPerWave: number;
  speedPerWave: number;
  bountyPerWave: number;
  armorPerWave: number;
  maxSpeedMultiplier: number;
}

export interface EconomyDef {
  startingGold: number;
  lives: number;
  sellRefundPercent: number;
  waveClearBonusBase: number;
  waveClearBonusPerWave: number;
  interestRate: number;
  interestCap: number;
}

export interface WavesFile {
  economy: EconomyDef;
  scaling: ScalingDef;
  waves: WaveDef[];
  endless: { cycleLength: number; reward: number };
}

export interface MapDef {
  id: string;
  name: string;
  tileSize: number;
  /** '.' buildable, '#' blocked, 'o' clearable obstacle, 'S' start, 'E' end, 'p' path */
  grid: string[];
  /** Tile coordinates the enemy walks through, in order. */
  waypoints: { x: number; y: number }[];
  obstacleCost: number;
}

export interface AssetEntry {
  shape: string;
  color: string;
  accent?: string;
  /** Optional sprite path. When set, the renderer draws this instead of the shape. */
  image?: string | null;
}

export interface AssetsFile {
  tiles: Record<string, AssetEntry>;
  towers: Record<string, AssetEntry>;
  enemies: Record<string, AssetEntry>;
  ui: Record<string, AssetEntry>;
}

export interface DataBundle {
  towers: TowerDef[];
  enemies: EnemyDef[];
  waves: WavesFile;
  maps: MapDef[];
  assets: AssetsFile;
}
