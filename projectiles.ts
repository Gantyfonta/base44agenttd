/**
 * Homing projectiles.
 *
 * A projectile tracks a target uid and asks the game for its position each tick.
 * If the target dies first it keeps flying to the last known point, so splash
 * damage still lands where the shot was going.
 */

import type { DamageType, EffectSpec } from './types.ts';
import type { Vec } from './path.ts';

export type ProjectileStatus = 'flying' | 'impact' | 'lost';

export interface ProjectileOptions {
  x: number;
  y: number;
  targetUid: number;
  speed: number;
  damage: number;
  damageType: DamageType;
  effects: EffectSpec[];
  color: string;
  radius?: number;
  ownerUid: number;
}

export class Projectile {
  x: number;
  y: number;
  targetUid: number;
  speed: number;
  damage: number;
  damageType: DamageType;
  effects: EffectSpec[];
  color: string;
  radius: number;
  ownerUid: number;
  alive = true;
  lastKnown: Vec | null = null;

  constructor(opts: ProjectileOptions) {
    this.x = opts.x;
    this.y = opts.y;
    this.targetUid = opts.targetUid;
    this.speed = opts.speed;
    this.damage = opts.damage;
    this.damageType = opts.damageType;
    this.effects = opts.effects;
    this.color = opts.color;
    this.radius = opts.radius ?? 3.5;
    this.ownerUid = opts.ownerUid;
  }

  /** `targetPos` is null when the target is gone. */
  update(dt: number, targetPos: Vec | null): ProjectileStatus {
    if (targetPos) this.lastKnown = targetPos;
    const dest = targetPos ?? this.lastKnown;
    if (!dest) {
      this.alive = false;
      return 'lost';
    }

    const dx = dest.x - this.x;
    const dy = dest.y - this.y;
    const distance = Math.hypot(dx, dy);
    const step = this.speed * dt;

    if (distance <= step + 2) {
      this.x = dest.x;
      this.y = dest.y;
      this.alive = false;
      return 'impact';
    }

    this.x += (dx / distance) * step;
    this.y += (dy / distance) * step;
    return 'flying';
  }
}

/** Radius damage falloff: full damage at the centre, `damageScale` at the edge. */
export function splashAmount(base: number, damageScale: number, radius: number, distance: number): number {
  if (distance > radius) return 0;
  const t = radius === 0 ? 0 : distance / radius;
  return base * (1 - t * (1 - damageScale));
}
