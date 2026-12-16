/**
 * Content validation against the real JSON files.
 *
 * These catch the mistakes that hurt most when you author an update: a wave that
 * references a missing enemy, an upgrade pointing at a node that does not exist,
 * a sprite-less entity, a waypoint outside the grid, or a balance change that makes
 * the game throw during a long simulation.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import type { AssetsFile, DataBundle, EnemyDef, MapDef, TowerDef, WavesFile } from '../src/engine/types.ts';
import { Game } from '../src/engine/game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'src', 'data');

const read = <T>(file: string): T => JSON.parse(readFileSync(join(dataDir, file), 'utf8')) as T;

const towers = read<{ towers: TowerDef[] }>('towers.json').towers;
const enemies = read<{ enemies: EnemyDef[] }>('enemies.json').enemies;
const waves = read<WavesFile>('waves.json');
const maps = read<{ maps: MapDef[] }>('maps.json').maps;
const assets = read<AssetsFile>('assets.json');

const bundle: DataBundle = { towers, enemies, waves, maps, assets };

test('every wave references a real enemy', () => {
  const ids = new Set(enemies.map((e) => e.id));
  for (const [index, wave] of waves.waves.entries()) {
    for (const group of wave.groups) {
      assert.ok(ids.has(group.enemy), `wave ${index + 1} uses unknown enemy "${group.enemy}"`);
      assert.ok(group.count > 0 && group.spacing > 0, `wave ${index + 1} has a non-positive count or spacing`);
    }
  }
});

test('upgrade trees are internally consistent', () => {
  for (const tower of towers) {
    const ids = new Set(tower.nodes.map((n) => n.id));
    assert.equal(ids.size, tower.nodes.length, `${tower.id} has duplicate node ids`);
    for (const node of tower.nodes) {
      assert.ok(node.cost > 0, `${tower.id}/${node.id} needs a positive cost`);
      for (const req of node.requires) {
        assert.ok(ids.has(req), `${tower.id}/${node.id} requires missing node "${req}"`);
      }
      assert.ok(!node.requires.includes(node.id), `${tower.id}/${node.id} requires itself`);
    }
    // A branching tower should offer at least two tier-one choices.
    const roots = tower.nodes.filter((n) => n.requires.length === 0);
    assert.ok(roots.length >= 2, `${tower.id} should have at least two opening upgrade branches`);
    assert.ok(tower.stats.attackSpeed >= 0 && tower.stats.range >= 0, `${tower.id} has negative stats`);
  }
});

test('every entity has a visual entry', () => {
  for (const tower of towers) {
    assert.ok(assets.towers[tower.id], `assets.json is missing tower "${tower.id}"`);
  }
  for (const enemy of enemies) {
    assert.ok(assets.enemies[enemy.id], `assets.json is missing enemy "${enemy.id}"`);
  }
});

test('map waypoints stay inside the grid', () => {
  for (const map of maps) {
    const height = map.grid.length;
    const width = map.grid[0].length;
    assert.ok(map.waypoints.length >= 2, `${map.id} needs at least two waypoints`);
    for (const row of map.grid) assert.equal(row.length, width, `${map.id} has ragged rows`);
    for (const point of map.waypoints) {
      assert.ok(point.x >= 0 && point.x < width, `${map.id} waypoint x out of range`);
      assert.ok(point.y >= 0 && point.y < height, `${map.id} waypoint y out of range`);
      const cell = map.grid[point.y][point.x];
      assert.ok(['S', 'E', 'p'].includes(cell), `${map.id} waypoint (${point.x},${point.y}) is not on the path`);
    }
  }
});

test('every map can be loaded and simulated without throwing', () => {
  for (const map of maps) {
    const game = new Game(bundle, map.id);
    assert.ok(game.path.length > 0, `${map.id} produced an empty path`);

    game.startWave();
    game.spawnEnemy('husk', 3);
    for (let i = 0; i < 120; i++) game.update(1 / 30);
    assert.ok(Number.isFinite(game.gold) && Number.isFinite(game.lives), `${map.id} produced invalid state`);
  }
});

test('a defended map actually kills enemies and earns gold', () => {
  const game = new Game(bundle, maps[0].id);
  game.addGold(3000);

  // Ring the path with cheap towers until the budget runs out.
  const pathTiles: { x: number; y: number }[] = [];
  for (let y = 0; y < game.tiles.length; y++) {
    for (let x = 0; x < game.tiles[y].length; x++) {
      if (game.tiles[y][x].kind === 'path') pathTiles.push({ x, y });
    }
  }
  let built = 0;
  for (const tile of pathTiles) {
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      if (game.placeTower('arc-coil', tile.x + dx, tile.y + dy)) built++;
    }
  }
  assert.ok(built >= 4, `expected to build towers, built ${built}`);

  game.startWave();
  const goldBefore = game.gold;
  const livesBefore = game.lives;
  for (let i = 0; i < 1800; i++) game.update(1 / 30);

  assert.ok(game.gold > goldBefore, 'towers should earn bounty from kills');
  assert.ok(game.lives >= livesBefore, 'lives should not drop while the path is defended');
});

test('endless waves keep producing spawns past the authored list', () => {
  const game = new Game(bundle, maps[0].id);
  const authored = waves.waves.length;
  for (let wave = 0; wave < authored + 2; wave++) {
    assert.ok(game.startWave(), `wave ${wave + 1} should start`);
    game.skipWave();
    game.update(1 / 30);
    game.enemies = []; // clear the board so the wave resolves
    game.update(1 / 30);
  }
  assert.ok(game.waveNumber > authored, 'wave counter should pass the authored waves');
});
