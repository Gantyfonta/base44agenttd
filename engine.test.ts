/**
 * Engine unit tests. Run with `npm test` (Node's built-in runner, no extra deps).
 *
 * These cover the four rule areas that break silently when you retune JSON:
 * wave scaling, currency/sell math, status stacking, and path completion.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildPath, hasReachedEnd, positionAt } from '../src/engine/path.ts';
import { StatusSet } from '../src/engine/status.ts';
import { interestFor, sellValue, waveClearBonus } from '../src/engine/economy.ts';
import { buildSpawnSchedule, resolveWave, scalingForWave } from '../src/engine/waveManager.ts';
import { availableNodes, resolveTower } from '../src/engine/towers.ts';
import { splashAmount } from '../src/engine/projectiles.ts';
import { Game } from '../src/engine/game.ts';
import type { AssetsFile, DataBundle, EconomyDef, EnemyDef, MapDef, ScalingDef, TowerDef, WavesFile } from '../src/engine/types.ts';

// ------------------------------------------------------------------ fixtures

const economy: EconomyDef = {
  startingGold: 100,
  lives: 3,
  sellRefundPercent: 0.7,
  waveClearBonusBase: 20,
  waveClearBonusPerWave: 5,
  interestRate: 0.1,
  interestCap: 15,
};

const scaling: ScalingDef = {
  mode: 'linear',
  hpPerWave: 0.5,
  speedPerWave: 0.1,
  bountyPerWave: 0.02,
  armorPerWave: 1,
  maxSpeedMultiplier: 1.3,
};

const waves: WavesFile = {
  economy,
  scaling,
  endless: { cycleLength: 2, reward: 40 },
  waves: [
    { groups: [{ enemy: 'husk', count: 2, spacing: 0.5 }] },
    { groups: [{ enemy: 'husk', count: 3, spacing: 0.5 }] },
  ],
};

const tower: TowerDef = {
  id: 'test-tower',
  name: 'Test Tower',
  description: 'fixture',
  cost: 50,
  category: 'damage',
  targeting: { priority: 'first', canHitFlying: true, damageType: 'true' },
  stats: { damage: 10, range: 200, attackSpeed: 2, projectileSpeed: 500 },
  effects: [{ kind: 'aoe', radius: 40, damageScale: 0.5 }],
  nodes: [
    { id: 'a', name: 'A', cost: 30, requires: [], stats: { damage: 5 }, effects: [{ kind: 'damage', amount: 4 }] },
    { id: 'b', name: 'B', cost: 30, requires: ['a'], stats: { damage: 5 } },
    { id: 'wide', name: 'Wide', cost: 30, requires: [], effects: [{ kind: 'aoe', radius: 90, damageScale: 0.7 }] },
  ],
};

const enemy: EnemyDef = { id: 'husk', name: 'Husk', hp: 50, speed: 40, bounty: 5, armor: 0, flying: false };

const map: MapDef = {
  id: 'fixture',
  name: 'Fixture',
  tileSize: 40,
  grid: ['.....', 'SpppE', '.....'],
  waypoints: [
    { x: 0, y: 1 },
    { x: 4, y: 1 },
  ],
  obstacleCost: 10,
};

const assets: AssetsFile = { tiles: {}, towers: {}, enemies: {}, ui: {} };

const bundle: DataBundle = { towers: [tower], enemies: [enemy], waves, maps: [map], assets };

function makeGame(): Game {
  return new Game(bundle, map.id);
}

// ------------------------------------------------------------------ scaling

test('linear scaling grows HP by the configured step and caps speed', () => {
  const w1 = scalingForWave(1, scaling);
  const w3 = scalingForWave(3, scaling);
  assert.equal(w1.hp, 1);
  assert.equal(w3.hp, 2); // 1 + 0.5 * 2
  assert.ok(w3.speed > w1.speed);
  assert.ok(scalingForWave(99, scaling).speed <= scaling.maxSpeedMultiplier);
});

test('exponential scaling compounds and stays above linear at high waves', () => {
  const exp: ScalingDef = { ...scaling, mode: 'exponential' };
  const w5 = scalingForWave(5, exp).hp;
  assert.ok(Math.abs(w5 - Math.pow(1.5, 4)) < 1e-9);
  assert.ok(w5 > scalingForWave(5, scaling).hp);
});

test('bounty and armor scale from the same wave index', () => {
  const w2 = scalingForWave(2, scaling);
  assert.ok(Math.abs(w2.bounty - 1.02) < 1e-9);
  assert.equal(w2.armor, 1);
});

// ------------------------------------------------------------------ waves

test('endless waves cycle the authored list once it runs out', () => {
  assert.equal(resolveWave(waves, 1).groups[0].count, 2);
  assert.equal(resolveWave(waves, 2).groups[0].count, 3);
  const w3 = resolveWave(waves, 3);
  assert.equal(w3.reward, 40);
  assert.equal(w3.groups[0].count, Math.ceil(2 * 1.15));
});

test('spawn schedule is ordered and respects group delays', () => {
  const schedule = buildSpawnSchedule({
    groups: [
      { enemy: 'husk', count: 2, spacing: 1 },
      { enemy: 'runner', count: 1, spacing: 1, delay: 2 },
    ],
  });
  assert.deepEqual(
    schedule.map((s) => s.enemy),
    ['husk', 'husk', 'runner'],
  );
  assert.ok(schedule[0].time <= schedule[1].time);
  assert.ok(schedule[2].time > schedule[1].time);
});

// ------------------------------------------------------------------ economy

test('sell value floors the refund and clamps the percentage', () => {
  assert.equal(sellValue(100, 0.7), 70);
  assert.equal(sellValue(95, 0.7), 66); // 66.5 floors
  assert.equal(sellValue(100, 2), 100);
  assert.equal(sellValue(100, -1), 0);
});

test('wave bonus grows per wave and interest is capped', () => {
  assert.equal(waveClearBonus(1, economy), 20);
  assert.equal(waveClearBonus(3, economy), 30);
  assert.equal(interestFor(100, economy), 10);
  assert.equal(interestFor(1000, economy), economy.interestCap);
});

// ------------------------------------------------------------------ status

test('strongest slow wins by default, stacking mode sums to the cap', () => {
  const status = new StatusSet();
  status.applySlow(0.3, 5, 0);
  status.applySlow(0.5, 5, 0);
  assert.ok(Math.abs(status.speedMultiplier(1) - 0.5) < 1e-9);

  status.slowStacking = 'stacking';
  assert.ok(Math.abs(status.speedMultiplier(1) - 0.2) < 1e-9);

  status.applySlow(0.9, 5, 0);
  assert.ok(Math.abs(status.speedMultiplier(1) - (1 - status.slowCap)) < 1e-9);
});

test('slow expires and stun pins speed to zero until it ends', () => {
  const status = new StatusSet();
  status.applySlow(0.5, 1, 0);
  assert.equal(status.speedMultiplier(2), 1);

  status.applyStun(2, 0);
  assert.equal(status.speedMultiplier(1), 0);
  assert.equal(status.speedMultiplier(3), 1);
});

test('dots stack up to their cap and stop after expiry', () => {
  const status = new StatusSet();
  status.applyDot(10, 2, 0, 3);
  status.applyDot(10, 2, 0, 3);
  status.applyDot(10, 2, 0, 3);
  status.applyDot(10, 2, 0, 3); // capped at 3 stacks
  assert.equal(status.tickDot(1, 1), 30);
  assert.equal(status.tickDot(5, 1), 0);
});

// ------------------------------------------------------------------ path

test('path builds a spline with monotonic distances and correct endpoints', () => {
  const path = buildPath([
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ]);
  assert.ok(path.length > 190 && path.length < 220);
  assert.equal(positionAt(path, 0).x, 0);
  const end = positionAt(path, path.length);
  assert.ok(Math.abs(end.x - 100) < 0.001 && Math.abs(end.y - 100) < 0.001);

  for (let i = 1; i < path.points.length; i++) {
    assert.ok(path.points[i].dist >= path.points[i - 1].dist);
  }
});

test('path completion is detected at the end and never before', () => {
  const path = buildPath([
    { x: 0, y: 0 },
    { x: 50, y: 0 },
  ]);
  assert.equal(hasReachedEnd(path, 0), false);
  assert.equal(hasReachedEnd(path, path.length - 1), false);
  assert.equal(hasReachedEnd(path, path.length), true);
  assert.equal(hasReachedEnd(path, path.length + 500), true);
});

test('splash damage falls off to the configured edge scale', () => {
  assert.equal(splashAmount(100, 0.5, 10, 0), 100);
  assert.equal(splashAmount(100, 0.5, 10, 10), 50);
  assert.equal(splashAmount(100, 0.5, 10, 11), 0);
});

// ------------------------------------------------------------------ towers

test('upgrade nodes stack damage but replace same-kind effects', () => {
  const base = resolveTower(tower, []);
  const withA = resolveTower(tower, ['a']);
  assert.equal(withA.stats.damage, base.stats.damage + 5);

  const wide = resolveTower(tower, ['wide']);
  const aoe = wide.effects.filter((e) => e.kind === 'aoe');
  assert.equal(aoe.length, 1, 'widening an AoE must not add a second blast');
  assert.equal(aoe[0].kind === 'aoe' ? aoe[0].radius : 0, 90);
});

test('node unlocks respect requires chains', () => {
  assert.deepEqual(
    availableNodes(tower, []).map((n) => n.id).sort(),
    ['a', 'wide'],
  );
  assert.deepEqual(
    availableNodes(tower, ['a']).map((n) => n.id).sort(),
    ['b', 'wide'],
  );
});

// ------------------------------------------------------------------ game rules

test('placing and selling a tower moves gold by cost and refunded value', () => {
  const game = makeGame();
  const start = game.gold;
  assert.equal(game.placeTower(tower.id, 1, 0), true);
  assert.equal(game.gold, start - tower.cost);

  const uid = game.towers[0].uid;
  const refund = game.sellTower(uid);
  assert.equal(refund, sellValue(tower.cost, economy.sellRefundPercent));
  assert.equal(game.gold, start - tower.cost + refund);
  assert.equal(game.towers.length, 0);
});

test('cannot build on path tiles, obstacles, or occupied tiles', () => {
  const game = makeGame();
  assert.equal(game.placeTower(tower.id, 1, 1), false, 'path tile');
  assert.equal(game.placeTower(tower.id, 1, 0), true);
  assert.equal(game.placeTower(tower.id, 1, 0), false, 'occupied');
});

test('upgrade purchases deduct gold and are gated by requirements', () => {
  const game = makeGame();
  game.addGold(200); // enough to cover the tower plus both nodes
  game.placeTower(tower.id, 1, 0);
  const uid = game.towers[0].uid;
  const before = game.gold;
  assert.equal(game.buyNode(uid, 'b'), false, 'locked node');
  assert.equal(game.buyNode(uid, 'a'), true);
  assert.equal(game.gold, before - 30);
  assert.equal(game.buyNode(uid, 'b'), true);
});

test('an enemy that walks the whole path costs a life', () => {
  const game = makeGame();
  game.startWave();
  game.spawnEnemy('husk', 1);
  const lives = game.lives;
  for (let i = 0; i < 40; i++) game.update(0.25);
  assert.ok(game.lives < lives, 'expected a leak to cost a life');
});

test('clearing a wave pays the bonus plus interest', () => {
  const game = makeGame();
  game.startWave();
  game.spawnEnemy('husk', 1);
  game.enemies.forEach((e) => {
    e.hp = 0;
    e.alive = false;
  });
  game.enemies = [];

  const before = game.gold;
  game.update(0.1);
  // Wave 1 has 2 enemies queued, so finish them too.
  for (let i = 0; i < 20; i++) {
    game.update(0.25);
    game.enemies.forEach((e) => {
      e.hp = 0;
      e.alive = false;
    });
    game.enemies = [];
  }

  assert.equal(game.phase, 'idle');
  assert.ok(game.gold > before, 'expected wave clear income');
});

test('defeat stops the simulation at zero lives', () => {
  const game = makeGame();
  game.lives = 1;
  game.startWave();
  game.spawnEnemy('husk', 1);
  for (let i = 0; i < 40 && game.phase !== 'defeat'; i++) game.update(0.25);
  assert.equal(game.phase, 'defeat');
  const goldAtDefeat = game.gold;
  game.update(1);
  assert.equal(game.gold, goldAtDefeat, 'no simulation after defeat');
});
