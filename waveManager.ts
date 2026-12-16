/**
 * Wave composition, difficulty scaling and spawn scheduling.
 *
 * Hand-authored waves come from waves.json. Once the authored list runs out, the
 * endless generator cycles those waves and keeps scaling them, so the game never
 * runs out of content and the curve stays configurable from JSON.
 */

import type { ScalingDef, WaveDef, WavesFile } from './types.ts';

export interface WaveScaling {
  hp: number;
  speed: number;
  bounty: number;
  armor: number;
}

/** Multipliers applied to base enemy stats. `waveNumber` is 1-based. */
export function scalingForWave(waveNumber: number, s: ScalingDef): WaveScaling {
  const n = Math.max(1, waveNumber) - 1;
  const growth = s.mode === 'exponential' ? Math.pow(1 + s.hpPerWave, n) : 1 + s.hpPerWave * n;
  return {
    hp: growth,
    speed: Math.min(1 + s.speedPerWave * n, s.maxSpeedMultiplier),
    bounty: 1 + s.bountyPerWave * n,
    armor: s.armorPerWave * n,
  };
}

/** The wave to run at `waveNumber`, cycling the authored list for endless play. */
export function resolveWave(file: WavesFile, waveNumber: number): WaveDef {
  const { waves, endless } = file;
  if (waves.length === 0) return { groups: [] };
  if (waveNumber <= waves.length) return waves[waveNumber - 1];
  const cycle = Math.max(1, endless.cycleLength);
  const index = (waveNumber - waves.length - 1) % cycle;
  const source = waves[Math.min(index, waves.length - 1)];
  return {
    groups: source.groups.map((g) => ({ ...g, count: Math.ceil(g.count * 1.15) })),
    reward: endless.reward,
  };
}

export interface SpawnEvent {
  time: number;
  enemy: string;
}

/** Flatten a wave into absolute spawn times. */
export function buildSpawnSchedule(wave: WaveDef): SpawnEvent[] {
  const events: SpawnEvent[] = [];
  let cursor = 0;
  for (const group of wave.groups) {
    cursor += group.delay ?? 0;
    for (let i = 0; i < group.count; i++) {
      events.push({ time: cursor, enemy: group.enemy });
      cursor += group.spacing;
    }
    cursor += group.spacing;
  }
  return events.sort((a, b) => a.time - b.time);
}

/** Drives a single wave: emits spawn requests as time advances. */
export class WaveManager {
  waveNumber = 0;
  running = false;
  finished = false;
  private schedule: SpawnEvent[] = [];
  private cursor = 0;
  private elapsed = 0;

  start(waveNumber: number, wave: WaveDef): void {
    this.waveNumber = waveNumber;
    this.schedule = buildSpawnSchedule(wave);
    this.cursor = 0;
    this.elapsed = 0;
    this.running = true;
    this.finished = false;
  }

  /** Advances time and returns the enemy ids that should spawn this tick. */
  update(dt: number): string[] {
    if (!this.running) return [];
    this.elapsed += dt;
    const spawned: string[] = [];
    while (this.cursor < this.schedule.length && this.schedule[this.cursor].time <= this.elapsed) {
      spawned.push(this.schedule[this.cursor].enemy);
      this.cursor++;
    }
    if (this.cursor >= this.schedule.length) {
      this.running = false;
      this.finished = true;
    }
    return spawned;
  }

  get allSpawned(): boolean {
    return this.finished;
  }
}
