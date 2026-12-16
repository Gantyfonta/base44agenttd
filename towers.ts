/**
 * Tower stat resolution and target selection.
 *
 * A tower's live stats are `base + every purchased node's deltas`. Nothing about a
 * specific tower is hardcoded: adding a tower or a new upgrade branch is pure JSON.
 */

import type { EffectSpec, TargetPriority, TowerDef, TowerNodeDef, TowerStats } from './types.ts';
import type { Vec } from './path.ts';

export interface ResolvedTower {
  stats: TowerStats;
  effects: EffectSpec[];
}

export function resolveTower(def: TowerDef, purchased: string[]): ResolvedTower {
  const stats: TowerStats = { ...def.stats };
  const effects: EffectSpec[] = [...def.effects];

  for (const nodeId of purchased) {
    const node = def.nodes.find((n) => n.id === nodeId);
    if (!node) continue;
    if (node.stats) {
      for (const [key, value] of Object.entries(node.stats)) {
        stats[key] = (stats[key] ?? 0) + value;
      }
    }
    if (node.effects) {
      for (const effect of node.effects) {
        // Damage primitives stack; every other kind upgrades the existing instance
        // (a node that widens an AoE replaces its radius instead of adding a second blast).
        const existing = effect.kind === 'damage' ? -1 : effects.findIndex((e) => e.kind === effect.kind);
        if (existing >= 0) effects[existing] = { ...effects[existing], ...effect };
        else effects.push(effect);
      }
    }
  }

  return { stats, effects };
}

/** Upgrade nodes the player can buy right now. */
export function availableNodes(def: TowerDef, purchased: string[]): TowerNodeDef[] {
  return def.nodes.filter((node) => {
    if (purchased.includes(node.id)) return false;
    return node.requires.every((req) => purchased.includes(req));
  });
}

export interface Targetable {
  uid: number;
  x: number;
  y: number;
  dist: number;
  hp: number;
  alive: boolean;
}

export function pickTarget<T extends Targetable>(
  candidates: T[],
  towerPos: Vec,
  range: number,
  priority: TargetPriority,
): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;

  for (const enemy of candidates) {
    if (!enemy.alive) continue;
    const dx = enemy.x - towerPos.x;
    const dy = enemy.y - towerPos.y;
    if (Math.hypot(dx, dy) > range) continue;

    let score: number;
    switch (priority) {
      case 'first':
        score = enemy.dist;
        break;
      case 'last':
        score = -enemy.dist;
        break;
      case 'strong':
        score = enemy.hp;
        break;
      case 'close':
        score = -Math.hypot(dx, dy);
        break;
      default:
        score = enemy.dist;
    }
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }

  return best;
}

export function effectsOfKind<K extends EffectSpec['kind']>(
  effects: EffectSpec[],
  kind: K,
): Extract<EffectSpec, { kind: K }>[] {
  return effects.filter((e): e is Extract<EffectSpec, { kind: K }> => e.kind === kind);
}

/** Total flat damage from `damage` primitives, added on top of stats.damage. */
export function bonusDamage(effects: EffectSpec[]): number {
  return effectsOfKind(effects, 'damage').reduce((sum, e) => sum + e.amount, 0);
}
