/**
 * Status effects: slow, stun and damage-over-time.
 *
 * All methods take an explicit `now` timestamp (seconds) so behaviour is
 * deterministic and unit-testable. Knockback is instantaneous and handled by the
 * game loop, which just rewinds an enemy's distance along the path.
 */

export type SlowStacking = 'strongest' | 'stacking';

interface SlowInstance {
  percent: number;
  until: number;
}

interface StunInstance {
  until: number;
}

interface DotInstance {
  dps: number;
  until: number;
  maxStacks: number;
  stacks: number;
}

export class StatusSet {
  slows: SlowInstance[] = [];
  stuns: StunInstance[] = [];
  dots: DotInstance[] = [];

  /** Hard ceiling on combined slow, so enemies never fully stop. */
  slowCap = 0.85;
  slowStacking: SlowStacking = 'strongest';

  applySlow(percent: number, duration: number, now: number): void {
    if (percent <= 0 || duration <= 0) return;
    this.slows.push({ percent: Math.min(percent, this.slowCap), until: now + duration });
  }

  applyStun(duration: number, now: number): void {
    if (duration <= 0) return;
    this.stuns.push({ until: now + duration });
  }

  applyDot(dps: number, duration: number, now: number, maxStacks = 1): void {
    if (dps <= 0 || duration <= 0) return;
    const existing = this.dots.find((d) => d.dps === dps && d.maxStacks === maxStacks);
    if (existing) {
      existing.until = Math.max(existing.until, now + duration);
      existing.stacks = Math.min(existing.maxStacks, existing.stacks + 1);
      return;
    }
    this.dots.push({ dps, until: now + duration, maxStacks, stacks: 1 });
  }

  isStunned(now: number): boolean {
    return this.stuns.some((s) => s.until > now);
  }

  /** Multiplier applied to enemy speed, 0 when stunned. */
  speedMultiplier(now: number): number {
    if (this.isStunned(now)) return 0;
    const active = this.slows.filter((s) => s.until > now);
    if (active.length === 0) return 1;
    const raw =
      this.slowStacking === 'stacking'
        ? active.reduce((sum, s) => sum + s.percent, 0)
        : Math.max(...active.map((s) => s.percent));
    return 1 - Math.min(raw, this.slowCap);
  }

  /** Damage accumulated from all active DoTs over `dt` seconds. */
  tickDot(now: number, dt: number): number {
    let damage = 0;
    for (const dot of this.dots) {
      if (dot.until > now) damage += dot.dps * dot.stacks * dt;
    }
    return damage;
  }

  prune(now: number): void {
    this.slows = this.slows.filter((s) => s.until > now);
    this.stuns = this.stuns.filter((s) => s.until > now);
    this.dots = this.dots.filter((d) => d.until > now);
  }

  clear(): void {
    this.slows = [];
    this.stuns = [];
    this.dots = [];
  }
}
