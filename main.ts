/**
 * Entry point: wires the JSON data into the engine, renderer and HUD.
 *
 * This is the only file that knows about the DOM document, and the only place the
 * data files are imported, so the engine stays portable (and testable in Node).
 */

import './styles.css';

import towersJson from './data/towers.json';
import enemiesJson from './data/enemies.json';
import wavesJson from './data/waves.json';
import mapsJson from './data/maps.json';
import assetsJson from './data/assets.json';

import type { AssetsFile, DataBundle, EnemyDef, MapDef, TowerDef, WavesFile } from './engine/types.ts';
import { Game } from './engine/game.ts';
import { Renderer } from './engine/renderer.ts';
import { Hud } from './ui/hud.ts';
import { DevPanel } from './ui/devPanel.ts';

const bundle: DataBundle = {
  towers: (towersJson as { towers: TowerDef[] }).towers,
  enemies: (enemiesJson as { enemies: EnemyDef[] }).enemies,
  waves: wavesJson as unknown as WavesFile,
  maps: (mapsJson as { maps: MapDef[] }).maps,
  assets: assetsJson as unknown as AssetsFile,
};

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const topbar = document.querySelector<HTMLElement>('#topbar');
const sidebar = document.querySelector<HTMLElement>('#sidebar');
const devHost = document.querySelector<HTMLElement>('#dev-panel');
if (!canvas || !topbar || !sidebar || !devHost) throw new Error('Missing HUD elements in index.html');
const canvasEl: HTMLCanvasElement = canvas;

const game = new Game(bundle, bundle.maps[0].id);
const renderer = new Renderer(canvasEl);
renderer.resize(game.width, game.height);

let hoverTile: { x: number; y: number } | null = null;

const hud = new Hud(topbar, sidebar, game, {
  onSelectTower: (id) => {
    game.selectedTowerType = id;
    if (id) {
      game.selectedTowerUid = null;
      game.clearMode = false;
    }
  },
  onSpeed: (speed) => {
    game.speed = speed;
  },
  onNextWave: () => {
    game.startWave();
  },
  onToggleAuto: () => {
    game.autoStart = !game.autoStart;
  },
  onToggleClear: () => {
    game.clearMode = !game.clearMode;
    if (game.clearMode) {
      game.selectedTowerType = null;
      game.selectedTowerUid = null;
    }
  },
  onSell: (uid) => {
    game.sellTower(uid);
  },
  onBuyNode: (uid, nodeId) => {
    game.buyNode(uid, nodeId);
  },
  onPriority: (uid, priority) => {
    game.setPriority(uid, priority);
  },
});

const devPanel = new DevPanel(devHost, game);

function toCanvas(event: MouseEvent): { x: number; y: number } {
  const rect = canvasEl.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (game.width / rect.width),
    y: (event.clientY - rect.top) * (game.height / rect.height),
  };
}

canvasEl.addEventListener('mousemove', (event) => {
  const pos = toCanvas(event);
  hoverTile = game.tileAtPixel(pos.x, pos.y);
});

canvasEl.addEventListener('mouseleave', () => {
  hoverTile = null;
});

canvasEl.addEventListener('click', (event) => {
  const pos = toCanvas(event);
  const tile = game.tileAtPixel(pos.x, pos.y);
  if (!tile) return;

  if (game.clearMode) {
    game.clearObstacle(tile.x, tile.y);
    return;
  }

  const existing = game.towerAt(tile.x, tile.y);
  if (existing) {
    game.selectedTowerUid = existing.uid;
    game.selectedTowerType = null;
    return;
  }

  if (game.selectedTowerType) {
    if (game.placeTower(game.selectedTowerType, tile.x, tile.y)) return;
    // Not buildable or too expensive: keep the build selection, do not clear it.
    return;
  }

  game.selectedTowerUid = null;
});

canvasEl.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  game.selectedTowerType = null;
  game.selectedTowerUid = null;
  game.clearMode = false;
});

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;

  if (event.key === '`' || event.key === '~') {
    event.preventDefault();
    devPanel.toggle();
    return;
  }
  if (event.key === 'Escape') {
    game.selectedTowerType = null;
    game.selectedTowerUid = null;
    game.clearMode = false;
    return;
  }
  if (event.code === 'Space') {
    event.preventDefault();
    game.startWave();
    return;
  }
  const index = Number(event.key);
  if (index >= 1 && index <= bundle.towers.length) {
    const def = bundle.towers[index - 1];
    game.selectedTowerType = game.selectedTowerType === def.id ? null : def.id;
    game.selectedTowerUid = null;
    game.clearMode = false;
  }
});


// Screenshot / demo hook: `?autoplay=1` seeds a defended board and starts wave 1.
// Handy for capturing a running frame in CI or a headless browser.
if (new URLSearchParams(window.location.search).get('autoplay') === '1') {
  game.addGold(2000);
  const layout: [number, number, string][] = [
    [5, 1, 'arc-coil'],
    [8, 1, 'slag-mortar'],
    [11, 1, 'frost-veil'],
    [14, 3, 'kinetic-pylon'],
    [16, 4, 'beacon'],
    [16, 7, 'rail'],
  ];
  for (const [x, y, id] of layout) game.placeTower(id, x, y);
  const firstTower = game.towers[0];
  if (firstTower) {
    game.buyNode(firstTower.uid, 'overcharge');
    game.selectedTowerUid = firstTower.uid;
  }
  game.speed = 2;
  game.startWave();
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  game.update(dt);
  game.tickAutoStart(dt);
  renderer.draw(game, hoverTile);
  hud.refresh();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
