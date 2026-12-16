/**
 * Developer sandbox panel (toggle with `~`).
 *
 * Deliberately dumb: it pokes the same public methods the game uses, so anything
 * you can do here is something the rules already allow. The JSON box round-trips
 * the live balance data, which is the fast loop for tuning without a rebuild.
 */

import type { Game } from '../engine/game.ts';
import type { EnemyDef, TowerDef, WavesFile } from '../engine/types.ts';
import { resolveTower } from '../engine/towers.ts';

interface BalancePayload {
  towers?: TowerDef[];
  enemies?: EnemyDef[];
  waves?: WavesFile;
}

export class DevPanel {
  private host: HTMLElement;
  private game: Game;
  private logEl!: HTMLElement;

  constructor(host: HTMLElement, game: Game) {
    this.host = host;
    this.game = game;
    this.render();
  }

  get visible(): boolean {
    return !this.host.hidden;
  }

  toggle(): void {
    this.host.hidden = !this.host.hidden;
    if (!this.host.hidden) this.render();
  }

  private note(message: string): void {
    if (!this.logEl) return;
    this.logEl.textContent = message;
  }

  private render(): void {
    this.host.innerHTML = '';

    const title = document.createElement('h4');
    title.textContent = 'Dev Sandbox  (`)';
    this.host.append(title);

    // ------------------------------------------------------------ gold + lives
    const goldSection = document.createElement('div');
    goldSection.className = 'section';
    goldSection.innerHTML = '<label>Gold</label>';
    const goldGrid = document.createElement('div');
    goldGrid.className = 'grid2';

    const goldInput = document.createElement('input');
    goldInput.type = 'number';
    goldInput.value = '500';
    goldInput.min = '0';

    const addGold = document.createElement('button');
    addGold.textContent = 'Add gold';
    addGold.addEventListener('click', () => {
      const amount = Number(goldInput.value) || 0;
      this.game.addGold(amount);
      this.note(`Added ${amount} gold.`);
    });

    const addLives = document.createElement('button');
    addLives.textContent = 'Add 5 lives';
    addLives.addEventListener('click', () => {
      this.game.lives += 5;
      this.note('Lives +5.');
    });

    const setWave = document.createElement('button');
    setWave.textContent = 'Set wave = next';
    setWave.addEventListener('click', () => {
      this.game.skipWave();
      this.note('Wave advanced.');
    });

    goldGrid.append(goldInput, addGold, addLives, setWave);
    goldSection.append(goldGrid);
    this.host.append(goldSection);

    // ------------------------------------------------------------ spawning
    const spawnSection = document.createElement('div');
    spawnSection.className = 'section';
    spawnSection.innerHTML = '<label>Spawn enemy</label>';
    const spawnGrid = document.createElement('div');
    spawnGrid.className = 'grid2';

    const enemySelect = document.createElement('select');
    for (const enemy of this.game.bundle.enemies) {
      const option = document.createElement('option');
      option.value = enemy.id;
      option.textContent = `${enemy.name} (${enemy.hp}hp)`;
      enemySelect.append(option);
    }

    const countInput = document.createElement('input');
    countInput.type = 'number';
    countInput.value = '1';
    countInput.min = '1';

    const spawnBtn = document.createElement('button');
    spawnBtn.textContent = 'Spawn';
    spawnBtn.addEventListener('click', () => {
      const count = Math.max(1, Number(countInput.value) || 1);
      this.game.spawnEnemy(enemySelect.value, count);
      this.note(`Spawned ${count}x ${enemySelect.value}.`);
    });

    const killBtn = document.createElement('button');
    killBtn.className = 'danger';
    killBtn.textContent = 'Kill all';
    killBtn.addEventListener('click', () => {
      for (const enemy of this.game.enemies) {
        enemy.hp = 0;
        enemy.alive = false;
      }
      this.game.enemies = [];
      this.note('Cleared enemies.');
    });

    spawnGrid.append(enemySelect, countInput, spawnBtn, killBtn);
    spawnSection.append(spawnGrid);
    this.host.append(spawnSection);

    // ------------------------------------------------------------ balance JSON
    const jsonSection = document.createElement('div');
    jsonSection.className = 'section';
    jsonSection.innerHTML = '<label>Balance JSON (towers / enemies / waves)</label>';

    const textarea = document.createElement('textarea');
    textarea.placeholder = 'Press Export to dump live balance data, edit it, then Load.';

    const jsonGrid = document.createElement('div');
    jsonGrid.className = 'grid2';

    const exportBtn = document.createElement('button');
    exportBtn.textContent = 'Export';
    exportBtn.addEventListener('click', () => {
      const payload: BalancePayload = {
        towers: this.game.bundle.towers,
        enemies: this.game.bundle.enemies,
        waves: this.game.bundle.waves,
      };
      textarea.value = JSON.stringify(payload, null, 2);
      this.note('Exported live balance data.');
    });

    const loadBtn = document.createElement('button');
    loadBtn.textContent = 'Load';
    loadBtn.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(textarea.value) as BalancePayload;
        this.apply(parsed);
      } catch (error) {
        this.note(`Load failed: ${(error as Error).message}`);
      }
    });

    jsonGrid.append(exportBtn, loadBtn);
    jsonSection.append(textarea, jsonGrid);
    this.host.append(jsonSection);

    this.logEl = document.createElement('div');
    this.logEl.className = 'hint';
    this.logEl.textContent = 'Ready.';
    this.host.append(this.logEl);
  }

  private apply(payload: BalancePayload): void {
    const bundle = this.game.bundle;

    if (payload.towers) {
      if (!Array.isArray(payload.towers)) throw new Error('towers must be an array');
      for (const tower of payload.towers) {
        if (!tower.id || !tower.stats || !Array.isArray(tower.nodes)) {
          throw new Error(`tower ${String(tower.id)} needs id, stats and nodes`);
        }
      }
      bundle.towers = payload.towers;
      // Re-resolve existing towers so live instances pick up the new numbers.
      for (const instance of this.game.towers) {
        const def = bundle.towers.find((t) => t.id === instance.typeId);
        if (!def) continue;
        instance.def = def;
        const resolved = resolveTower(def, instance.purchased);
        instance.stats = resolved.stats;
        instance.effects = resolved.effects;
      }
    }

    if (payload.enemies) {
      if (!Array.isArray(payload.enemies)) throw new Error('enemies must be an array');
      for (const enemy of payload.enemies) {
        if (!enemy.id || typeof enemy.hp !== 'number') throw new Error(`enemy ${String(enemy.id)} needs id and hp`);
      }
      bundle.enemies = payload.enemies;
    }

    if (payload.waves) {
      if (!payload.waves.economy || !payload.waves.scaling || !Array.isArray(payload.waves.waves)) {
        throw new Error('waves needs economy, scaling and waves[]');
      }
      bundle.waves = payload.waves;
    }

    this.note('Balance loaded. Existing towers re-resolved.');
  }
}
