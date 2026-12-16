/**
 * DOM HUD overlay: economy readout, build bar, tower inspector, speed controls.
 * Reads the game each frame; every mutation goes back through callbacks.
 */

import type { Game } from '../engine/game.ts';
import type { TargetPriority } from '../engine/types.ts';
import { availableNodes } from '../engine/towers.ts';
import { sellValue } from '../engine/economy.ts';

export interface HudCallbacks {
  onSelectTower: (id: string | null) => void;
  onSpeed: (speed: number) => void;
  onNextWave: () => void;
  onToggleAuto: () => void;
  onToggleClear: () => void;
  onSell: (uid: number) => void;
  onBuyNode: (uid: number, nodeId: string) => void;
  onPriority: (uid: number, priority: TargetPriority) => void;
}

const PRIORITIES: { value: TargetPriority; label: string }[] = [
  { value: 'first', label: 'First' },
  { value: 'last', label: 'Last' },
  { value: 'strong', label: 'Strong' },
  { value: 'close', label: 'Close' },
];

export class Hud {
  private game: Game;
  private cb: HudCallbacks;

  private goldEl!: HTMLElement;
  private livesEl!: HTMLElement;
  private waveEl!: HTMLElement;
  private speedButtons: HTMLButtonElement[] = [];
  private nextWaveBtn!: HTMLButtonElement;
  private autoBtn!: HTMLButtonElement;
  private clearBtn!: HTMLButtonElement;
  private towerButtons: { id: string; el: HTMLButtonElement; cost: number }[] = [];
  private inspectEl!: HTMLElement;
  private inspectSig = '';

  constructor(topbar: HTMLElement, sidebar: HTMLElement, game: Game, cb: HudCallbacks) {
    this.game = game;
    this.cb = cb;
    this.buildTopbar(topbar);
    this.buildSidebar(sidebar);
    this.refresh();
  }

  private buildTopbar(host: HTMLElement): void {
    host.innerHTML = '';

    const brand = document.createElement('span');
    brand.className = 'brand';
    brand.textContent = 'Gridline Defense';
    host.append(brand);

    this.goldEl = this.stat('gold', 'Gold');
    this.livesEl = this.stat('lives', 'Lives');
    this.waveEl = this.stat('wave', 'Wave');
    host.append(this.goldEl, this.livesEl, this.waveEl);

    const spacer = document.createElement('span');
    spacer.className = 'spacer';
    host.append(spacer);

    const speedWrap = document.createElement('span');
    speedWrap.className = 'pill';
    for (const speed of [1, 2, 3]) {
      const btn = document.createElement('button');
      btn.textContent = `${speed}x`;
      btn.addEventListener('click', () => this.cb.onSpeed(speed));
      this.speedButtons.push(btn);
      speedWrap.append(btn);
    }
    host.append(speedWrap);

    this.nextWaveBtn = document.createElement('button');
    this.nextWaveBtn.className = 'primary';
    this.nextWaveBtn.textContent = 'Next Wave';
    this.nextWaveBtn.addEventListener('click', () => this.cb.onNextWave());
    host.append(this.nextWaveBtn);

    this.autoBtn = document.createElement('button');
    this.autoBtn.textContent = 'Auto';
    this.autoBtn.title = 'Start the next wave automatically';
    this.autoBtn.addEventListener('click', () => this.cb.onToggleAuto());
    host.append(this.autoBtn);

    this.clearBtn = document.createElement('button');
    this.clearBtn.textContent = 'Clear';
    this.clearBtn.title = `Clear obstacles for ${this.game.map.obstacleCost} gold each`;
    this.clearBtn.addEventListener('click', () => this.cb.onToggleClear());
    host.append(this.clearBtn);
  }

  private stat(kind: string, label: string): HTMLElement {
    const el = document.createElement('span');
    el.className = `stat ${kind}`;
    el.innerHTML = `${label} <b>0</b>`;
    return el;
  }

  private buildSidebar(host: HTMLElement): void {
    host.innerHTML = '';

    const build = document.createElement('div');
    build.className = 'panel';
    const buildTitle = document.createElement('h3');
    buildTitle.textContent = 'Build';
    build.append(buildTitle);

    const stack = document.createElement('div');
    stack.className = 'stack';

    this.game.bundle.towers.forEach((def, index) => {
      const btn = document.createElement('button');
      btn.className = 'tower-btn';
      btn.innerHTML = `
        <span class="row"><span class="name">${def.name}</span><span class="cost">${def.cost}g</span></span>
        <span class="desc">${def.description}</span>
      `;
      btn.title = `${def.name} (${index + 1})`;
      btn.addEventListener('click', () => {
        const next = this.game.selectedTowerType === def.id ? null : def.id;
        this.cb.onSelectTower(next);
      });
      this.towerButtons.push({ id: def.id, el: btn, cost: def.cost });
      stack.append(btn);
    });

    build.append(stack);
    host.append(build);

    this.inspectEl = document.createElement('div');
    host.append(this.inspectEl);

    const tips = document.createElement('div');
    tips.className = 'panel';
    tips.innerHTML = `
      <h3>Controls</h3>
      <div class="muted">
        Click a build button, then a tile, to place.<br />
        Click a tower to inspect, upgrade, or sell it.<br />
        <b>Space</b> next wave · <b>1-6</b> pick tower · <b>Esc</b> cancel<br />
        <b>~</b> developer sandbox
      </div>
    `;
    host.append(tips);
  }

  refresh(): void {
    const game = this.game;

    const goldB = this.goldEl.querySelector('b');
    if (goldB) goldB.textContent = String(Math.floor(game.gold));
    const livesB = this.livesEl.querySelector('b');
    if (livesB) livesB.textContent = String(game.lives);
    const waveB = this.waveEl.querySelector('b');
    if (waveB) waveB.textContent = String(game.waveNumber);

    this.speedButtons.forEach((btn, i) => btn.classList.toggle('active', game.speed === i + 1));

    this.nextWaveBtn.disabled = game.phase === 'wave' || game.phase === 'defeat';
    this.nextWaveBtn.textContent = game.phase === 'wave' ? 'Wave running' : `Next Wave (${game.waveNumber + 1})`;
    this.autoBtn.classList.toggle('active', game.autoStart);
    this.clearBtn.classList.toggle('active', game.clearMode);
    this.clearBtn.textContent = `Clear (${game.map.obstacleCost}g)`;

    for (const tb of this.towerButtons) {
      tb.el.classList.toggle('selected', game.selectedTowerType === tb.id);
      tb.el.classList.toggle('unaffordable', game.gold < tb.cost);
    }

    this.refreshInspector();
  }

  private refreshInspector(): void {
    const game = this.game;
    const tower = game.towerByUid(game.selectedTowerUid);
    const sig = tower ? `${tower.uid}:${tower.purchased.join(',')}` : 'none';
    if (sig === this.inspectSig) {
      this.syncAffordability();
      return;
    }
    this.inspectSig = sig;

    if (!tower) {
      this.inspectEl.innerHTML = '';
      return;
    }

    const panel = document.createElement('div');
    panel.className = 'panel';

    const title = document.createElement('h3');
    title.textContent = tower.def.name;
    panel.append(title);

    const stats = document.createElement('div');
    stats.className = 'stack';
    const rows: [string, string][] = [
      ['Damage', tower.stats.damage.toFixed(0)],
      ['Range', tower.stats.range.toFixed(0)],
      ['Rate', `${tower.stats.attackSpeed.toFixed(2)}/s`],
      ['Upgrades', String(tower.purchased.length)],
    ];
    for (const [label, value] of rows) {
      const kv = document.createElement('div');
      kv.className = 'kv';
      kv.innerHTML = `<span>${label}</span><span>${value}</span>`;
      stats.append(kv);
    }
    panel.append(stats);

    const priorityRow = document.createElement('div');
    priorityRow.className = 'kv';
    priorityRow.innerHTML = '<span>Priority</span>';
    const select = document.createElement('select');
    select.style.font = 'inherit';
    select.style.fontSize = '12px';
    select.style.background = '#0b1220';
    select.style.color = '#e2e8f0';
    select.style.border = '1px solid #23304a';
    select.style.borderRadius = '6px';
    for (const p of PRIORITIES) {
      const option = document.createElement('option');
      option.value = p.value;
      option.textContent = p.label;
      option.selected = tower.priority === p.value;
      select.append(option);
    }
    select.addEventListener('change', () => this.cb.onPriority(tower.uid, select.value as TargetPriority));
    priorityRow.append(select);
    panel.append(priorityRow);

    const upgrades = availableNodes(tower.def, tower.purchased);
    const owned = tower.def.nodes.filter((n) => tower.purchased.includes(n.id));

    const upgradeTitle = document.createElement('h3');
    upgradeTitle.textContent = 'Upgrades';
    upgradeTitle.style.marginTop = '10px';
    panel.append(upgradeTitle);

    const upgradeStack = document.createElement('div');
    upgradeStack.className = 'stack';

    for (const node of owned) {
      const el = document.createElement('div');
      el.className = 'upgrade owned';
      el.innerHTML = `<span class="row"><b>${node.name}</b><small>owned</small></span>`;
      upgradeStack.append(el);
    }

    if (upgrades.length === 0 && owned.length === 0) {
      const none = document.createElement('div');
      none.className = 'muted';
      none.textContent = 'No upgrades defined for this tower.';
      upgradeStack.append(none);
    }

    for (const node of upgrades) {
      const btn = document.createElement('button');
      btn.className = 'upgrade';
      btn.dataset.cost = String(node.cost);
      btn.innerHTML = `
        <span class="row"><b>${node.name}</b><span style="color:#fbbf24">${node.cost}g</span></span>
        <small>${node.description ?? ''}</small>
      `;
      btn.addEventListener('click', () => this.cb.onBuyNode(tower.uid, node.id));
      upgradeStack.append(btn);
    }
    panel.append(upgradeStack);

    const sell = document.createElement('button');
    sell.className = 'danger';
    sell.style.width = '100%';
    sell.style.marginTop = '10px';
    const refund = sellValue(tower.spent, game.bundle.waves.economy.sellRefundPercent);
    sell.textContent = `Sell for ${refund}g`;
    sell.addEventListener('click', () => this.cb.onSell(tower.uid));
    panel.append(sell);

    const close = document.createElement('button');
    close.className = 'small';
    close.style.width = '100%';
    close.style.marginTop = '6px';
    close.textContent = 'Deselect';
    close.addEventListener('click', () => this.cb.onSelectTower(null));
    panel.append(close);

    this.inspectEl.innerHTML = '';
    this.inspectEl.append(panel);
    this.syncAffordability();
  }

  private syncAffordability(): void {
    const gold = this.game.gold;
    for (const btn of this.inspectEl.querySelectorAll<HTMLButtonElement>('button.upgrade[data-cost]')) {
      const cost = Number(btn.dataset.cost ?? '0');
      btn.disabled = gold < cost;
    }
  }
}
