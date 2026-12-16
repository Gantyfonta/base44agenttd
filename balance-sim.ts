/**
 * Balance simulator.
 *
 * Runs a simple greedy bot through the authored waves and prints how far it gets.
 * Not a test: a tuning tool. Change numbers in /src/data and re-run:
 *
 *   npm run sim
 *   npm run sim -- 20        # simulate 20 waves
 *
 * A healthy curve: the bot survives the authored waves with lives to spare, and
 * starts leaking once scaling outruns its build.
 */

import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.ts';
import type { AssetsFile, DataBundle, EnemyDef, MapDef, TowerDef, WavesFile } from '../src/engine/types.ts';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8'));

const bundle: DataBundle = {
  towers: read('towers.json').towers as TowerDef[],
  enemies: read('enemies.json').enemies as EnemyDef[],
  waves: read('waves.json') as WavesFile,
  maps: read('maps.json').maps as MapDef[],
  assets: read('assets.json') as AssetsFile,
};

const BUILD_ORDER = ['arc-coil', 'arc-coil', 'slag-mortar', 'frost-veil', 'slag-mortar', 'kinetic-pylon', 'rail', 'beacon'];

function bestSpots(game: Game): { x: number; y: number }[] {
  const spots: { x: number; y: number; score: number }[] = [];
  for (let y = 0; y < game.tiles.length; y++) {
    for (let x = 0; x < game.tiles[y].length; x++) {
      if (!game.isBuildable(x, y)) continue;
      let adjacent = 0;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
        if (game.tiles[y + dy]?.[x + dx]?.kind === 'path') adjacent++;
      }
      if (adjacent > 0) spots.push({ x, y, score: adjacent });
    }
  }
  return spots.sort((a, b) => b.score - a.score);
}

export function simulate(waveLimit = bundle.waves.waves.length, mapId = bundle.maps[0].id): Game {
  const game = new Game(bundle, mapId);
  const spots = bestSpots(game);
  let buildIndex = 0;

  for (let wave = 0; wave < waveLimit; wave++) {
    if (game.phase === 'defeat') break;

    // Spend: place the next tower in the queue, then buy the cheapest upgrades.
    while (buildIndex < BUILD_ORDER.length * 4) {
      const def = bundle.towers.find((t) => t.id === BUILD_ORDER[buildIndex % BUILD_ORDER.length]);
      if (!def) break;
      if (game.gold < def.cost) break;
      const spot = spots.find((s) => game.isBuildable(s.x, s.y));
      if (!spot) break;
      game.placeTower(def.id, spot.x, spot.y);
      buildIndex++;
    }

    let upgraded = true;
    while (upgraded) {
      upgraded = false;
      for (const tower of game.towers) {
        const nodes = tower.def.nodes
          .filter((n) => !tower.purchased.includes(n.id))
          .filter((n) => n.requires.every((r) => tower.purchased.includes(r)))
          .sort((a, b) => a.cost - b.cost);
        const next = nodes[0];
        if (next && game.gold >= next.cost) {
          game.buyNode(tower.uid, next.id);
          upgraded = true;
        }
      }
    }

    game.startWave();
    for (let step = 0; step < 60 * 180; step++) {
      game.update(1 / 60);
      if (game.phase !== 'wave') break;
    }
    console.log(
      `wave ${String(game.waveNumber).padStart(2)}  lives ${String(game.lives).padStart(3)}  ` +
        `gold ${String(Math.floor(game.gold)).padStart(5)}  towers ${game.towers.length}`,
    );
  }

  console.log(`\nresult: wave ${game.waveNumber}, ${game.phase}, lives ${game.lives}, towers ${game.towers.length}`);
  return game;
}

if (process.argv[1]?.endsWith('balance-sim.ts')) {
  const limit = Number(process.argv[2] ?? bundle.waves.waves.length);
  simulate(Number.isFinite(limit) ? limit : bundle.waves.waves.length);
}
