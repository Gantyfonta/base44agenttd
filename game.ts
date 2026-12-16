/**
 * Game state and simulation. No DOM, no canvas, no globals: the whole match is
 * driven by `update(dt)` so it can be unit-tested or run headless.
 *
 * Rendering lives in renderer.ts, UI in /src/ui. This file only owns rules.
 */

import type { DataBundle, DamageType, EffectSpec, MapDef, TargetPriority, TowerDef, TowerStats } from './types.ts';
import { buildPath, hasReachedEnd, positionAt, type Path } from './path.ts';
import { StatusSet } from './status.ts';
import { availableNodes, bonusDamage, effectsOfKind, pickTarget, resolveTower, type Targetable } from './towers.ts';
import { Projectile, splashAmount } from './projectiles.ts';
import { WaveManager, resolveWave, scalingForWave } from './waveManager.ts';
import { interestFor, sellValue, waveClearBonus } from './economy.ts';

export type GamePhase = 'idle' | 'wave' | 'defeat';

export interface Tile {
  kind: 'buildable' | 'blocked' | 'path' | 'obstacle' | 'start' | 'end';
  towerUid: number | null;
  cleared: boolean;
}

export interface EnemyInstance extends Targetable {
  typeId: string;
  maxHp: number;
  speed: number;
  bounty: number;
  armor: number;
  flying: boolean;
  statuses: StatusSet;
  angle: number;
  scale: number;
  hitFlash: number;
}

export interface TowerInstance {
  uid: number;
  typeId: string;
  def: TowerDef;
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  purchased: string[];
  spent: number;
  cooldown: number;
  priority: TargetPriority;
  stats: TowerStats;
  effects: EffectSpec[];
  buffDamage: number;
  buffSpeed: number;
  flash: number;
}

export interface Blast {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  life: number;
  color: string;
}

const TILE_KINDS: Record<string, Tile['kind']> = {
  '.': 'buildable',
  '#': 'blocked',
  o: 'obstacle',
  p: 'path',
  S: 'start',
  E: 'end',
};

export class Game {
  readonly bundle: DataBundle;
  readonly map: MapDef;
  readonly path: Path;
  readonly tileSize: number;
  readonly width: number;
  readonly height: number;
  readonly tiles: Tile[][];

  gold: number;
  lives: number;
  waveNumber = 0;
  phase: GamePhase = 'idle';
  speed = 1;
  autoStart = false;
  time = 0;

  enemies: EnemyInstance[] = [];
  towers: TowerInstance[] = [];
  projectiles: Projectile[] = [];
  blasts: Blast[] = [];
  floats: FloatText[] = [];

  selectedTowerType: string | null = null;
  selectedTowerUid: number | null = null;
  clearMode = false;

  private waves = new WaveManager();
  private nextUid = 1;
  private autoStartTimer = 0;

  constructor(bundle: DataBundle, mapId: string) {
    this.bundle = bundle;
    this.map = bundle.maps.find((m) => m.id === mapId) ?? bundle.maps[0];
    this.tileSize = this.map.tileSize;
    this.width = (this.map.grid[0]?.length ?? 0) * this.tileSize;
    this.height = this.map.grid.length * this.tileSize;
    this.path = buildPath(
      this.map.waypoints.map((w) => ({ x: (w.x + 0.5) * this.tileSize, y: (w.y + 0.5) * this.tileSize })),
    );
    this.tiles = this.map.grid.map((row) =>
      [...row].map((char) => ({ kind: TILE_KINDS[char] ?? 'blocked', towerUid: null, cleared: false })),
    );
    this.gold = bundle.waves.economy.startingGold;
    this.lives = bundle.waves.economy.lives;
  }

  // ---------------------------------------------------------------- helpers

  towerDef(id: string): TowerDef | undefined {
    return this.bundle.towers.find((t) => t.id === id);
  }

  enemyDef(id: string) {
    return this.bundle.enemies.find((e) => e.id === id);
  }

  tileAtPixel(px: number, py: number): { x: number; y: number } | null {
    const x = Math.floor(px / this.tileSize);
    const y = Math.floor(py / this.tileSize);
    if (y < 0 || y >= this.tiles.length || x < 0 || x >= this.tiles[0].length) return null;
    return { x, y };
  }

  isBuildable(x: number, y: number): boolean {
    const tile = this.tiles[y]?.[x];
    if (!tile) return false;
    if (tile.towerUid !== null) return false;
    if (tile.kind === 'obstacle') return false;
    return tile.kind === 'buildable';
  }

  towerAt(x: number, y: number): TowerInstance | undefined {
    return this.towers.find((t) => t.tileX === x && t.tileY === y);
  }

  towerByUid(uid: number | null): TowerInstance | undefined {
    return uid === null ? undefined : this.towers.find((t) => t.uid === uid);
  }

  get isDefeated(): boolean {
    return this.phase === 'defeat';
  }

  // ---------------------------------------------------------------- actions

  placeTower(towerId: string, tileX: number, tileY: number): boolean {
    const def = this.towerDef(towerId);
    if (!def) return false;
    if (!this.isBuildable(tileX, tileY)) return false;
    if (this.gold < def.cost) return false;

    this.gold -= def.cost;
    const resolved = resolveTower(def, []);
    const tower: TowerInstance = {
      uid: this.nextUid++,
      typeId: def.id,
      def,
      tileX,
      tileY,
      x: (tileX + 0.5) * this.tileSize,
      y: (tileY + 0.5) * this.tileSize,
      purchased: [],
      spent: def.cost,
      cooldown: 1,
      priority: def.targeting.priority,
      stats: resolved.stats,
      effects: resolved.effects,
      buffDamage: 0,
      buffSpeed: 0,
      flash: 0,
    };
    this.towers.push(tower);
    this.tiles[tileY][tileX].towerUid = tower.uid;
    return true;
  }

  sellTower(uid: number): number {
    const index = this.towers.findIndex((t) => t.uid === uid);
    if (index === -1) return 0;
    const tower = this.towers[index];
    const refund = sellValue(tower.spent, this.bundle.waves.economy.sellRefundPercent);
    this.gold += refund;
    this.tiles[tower.tileY][tower.tileX].towerUid = null;
    this.towers.splice(index, 1);
    if (this.selectedTowerUid === uid) this.selectedTowerUid = null;
    return refund;
  }

  buyNode(uid: number, nodeId: string): boolean {
    const tower = this.towerByUid(uid);
    if (!tower) return false;
    const node = availableNodes(tower.def, tower.purchased).find((n) => n.id === nodeId);
    if (!node || this.gold < node.cost) return false;

    this.gold -= node.cost;
    tower.purchased.push(node.id);
    tower.spent += node.cost;
    const resolved = resolveTower(tower.def, tower.purchased);
    tower.stats = resolved.stats;
    tower.effects = resolved.effects;
    return true;
  }

  setPriority(uid: number, priority: TargetPriority): void {
    const tower = this.towerByUid(uid);
    if (tower) tower.priority = priority;
  }

  clearObstacle(tileX: number, tileY: number): boolean {
    const tile = this.tiles[tileY]?.[tileX];
    if (!tile || tile.kind !== 'obstacle') return false;
    const cost = this.map.obstacleCost;
    if (this.gold < cost) return false;
    this.gold -= cost;
    tile.kind = 'buildable';
    tile.cleared = true;
    return true;
  }

  addGold(amount: number): void {
    this.gold = Math.max(0, this.gold + amount);
  }

  startWave(): boolean {
    if (this.phase === 'wave' || this.phase === 'defeat') return false;
    this.waveNumber += 1;
    const wave = resolveWave(this.bundle.waves, this.waveNumber);
    this.waves.start(this.waveNumber, wave);
    this.phase = 'wave';
    return true;
  }

  /** Ends the current wave immediately: remaining enemies still have to be killed. */
  skipWave(): void {
    if (this.phase !== 'wave') {
      this.startWave();
      return;
    }
    this.waves.update(1e6);
  }

  spawnEnemy(typeId: string, count = 1): void {
    const def = this.enemyDef(typeId);
    if (!def) return;
    const scaling = scalingForWave(Math.max(1, this.waveNumber), this.bundle.waves.scaling);
    for (let i = 0; i < count; i++) {
      this.spawnWithScaling(typeId, def.hp * scaling.hp, def.speed * scaling.speed, def.bounty * scaling.bounty, def.armor + scaling.armor);
    }
  }

  private spawnWithScaling(typeId: string, hp: number, speed: number, bounty: number, armor: number): void {
    const def = this.enemyDef(typeId);
    if (!def) return;
    const start = positionAt(this.path, 0);
    this.enemies.push({
      uid: this.nextUid++,
      typeId,
      x: start.x,
      y: start.y,
      dist: 0,
      hp,
      maxHp: hp,
      speed,
      bounty,
      armor,
      flying: def.flying,
      statuses: new StatusSet(),
      angle: start.angle,
      scale: def.scale ?? 1,
      alive: true,
      hitFlash: 0,
    });
  }

  // ---------------------------------------------------------------- simulation

  update(rawDt: number): void {
    if (this.phase === 'defeat') return;
    const dt = rawDt * this.speed;
    this.time += dt;

    for (const typeId of this.waves.update(dt)) {
      const def = this.enemyDef(typeId);
      if (!def) continue;
      const scaling = scalingForWave(this.waveNumber, this.bundle.waves.scaling);
      this.spawnWithScaling(typeId, def.hp * scaling.hp, def.speed * scaling.speed, def.bounty * scaling.bounty, def.armor + scaling.armor);
    }

    this.updateEnemies(dt);
    this.recomputeBuffs();
    this.updateTowers(dt);
    this.updateProjectiles(dt);
    this.updateVisuals(dt);
    this.checkWaveComplete();
  }

  private updateEnemies(dt: number): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;

      const dot = enemy.statuses.tickDot(this.time, dt);
      if (dot > 0) this.damageEnemy(enemy, dot, 'true');

      const multiplier = enemy.statuses.speedMultiplier(this.time);
      enemy.dist += enemy.speed * multiplier * dt;

      if (hasReachedEnd(this.path, enemy.dist)) {
        enemy.alive = false;
        this.lives = Math.max(0, this.lives - 1);
        if (this.lives <= 0) this.phase = 'defeat';
        continue;
      }

      const pos = positionAt(this.path, enemy.dist);
      enemy.x = pos.x;
      enemy.y = pos.y;
      enemy.angle = pos.angle;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt * 4);
      enemy.statuses.prune(this.time);
    }

    this.enemies = this.enemies.filter((e) => e.alive);
  }

  private recomputeBuffs(): void {
    for (const tower of this.towers) {
      tower.buffDamage = 0;
      tower.buffSpeed = 0;
      tower.flash = Math.max(0, tower.flash - 0.05);
    }

    for (const source of this.towers) {
      for (const buff of effectsOfKind(source.effects, 'buff')) {
        for (const target of this.towers) {
          if (target.uid === source.uid) continue;
          if (Math.hypot(target.x - source.x, target.y - source.y) > buff.range) continue;
          target.buffDamage += buff.damageBonus ?? 0;
          target.buffSpeed += buff.speedBonus ?? 0;
        }
      }
    }
  }

  private updateTowers(dt: number): void {
    for (const tower of this.towers) {
      if (tower.stats.attackSpeed <= 0) continue;
      tower.cooldown -= dt * tower.stats.attackSpeed * (1 + tower.buffSpeed);

      if (tower.cooldown > 0) continue;

      const canHitFlying = tower.def.targeting.canHitFlying;
      const candidates = this.enemies.filter((e) => e.alive && (canHitFlying || !e.flying));
      const target = pickTarget(candidates, tower, tower.stats.range, tower.priority);
      if (!target) {
        tower.cooldown = 0;
        continue;
      }

      tower.cooldown = 1;
      tower.flash = 1;
      this.fire(tower, target);
    }
  }

  private fire(tower: TowerInstance, target: EnemyInstance): void {
    const damage = (tower.stats.damage + bonusDamage(tower.effects)) * (1 + tower.buffDamage);
    const color = this.bundle.assets.towers[tower.typeId]?.color ?? '#7dd3fc';

    if (tower.stats.projectileSpeed > 0) {
      this.projectiles.push(
        new Projectile({
          x: tower.x,
          y: tower.y,
          targetUid: target.uid,
          speed: tower.stats.projectileSpeed,
          damage,
          damageType: tower.def.targeting.damageType,
          effects: tower.effects,
          color,
          ownerUid: tower.uid,
        }),
      );
      return;
    }

    // Instant beam: no travel time, used by support/beam towers.
    this.blasts.push({ x: target.x, y: target.y, radius: 14, life: 0.18, maxLife: 0.18, color });
    this.applyEffects(tower, target, damage);
  }

  private updateProjectiles(dt: number): void {
    for (const projectile of this.projectiles) {
      if (!projectile.alive) continue;
      const target = this.enemies.find((e) => e.uid === projectile.targetUid && e.alive);
      const status = projectile.update(dt, target ? { x: target.x, y: target.y } : null);
      if (status !== 'impact') continue;

      const owner = this.towerByUid(projectile.ownerUid);
      const primary = target ?? this.enemies.find((e) => Math.hypot(e.x - projectile.x, e.y - projectile.y) < 18);
      if (owner && primary) this.applyEffects(owner, primary, projectile.damage);
      else if (owner) this.blasts.push({ x: projectile.x, y: projectile.y, radius: 12, life: 0.2, maxLife: 0.2, color: projectile.color });
    }

    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  private applyEffects(tower: TowerInstance, target: EnemyInstance, baseDamage: number): void {
    const effects = tower.effects;
    const damageType = tower.def.targeting.damageType;

    this.damageEnemy(target, baseDamage, damageType);

    for (const aoe of effectsOfKind(effects, 'aoe')) {
      this.blasts.push({ x: target.x, y: target.y, radius: aoe.radius, life: 0.32, maxLife: 0.32, color: '#fbbf24' });
      const scale = aoe.damageScale ?? 0.5;
      for (const enemy of this.enemies) {
        if (enemy.uid === target.uid || !enemy.alive) continue;
        const distance = Math.hypot(enemy.x - target.x, enemy.y - target.y);
        const amount = splashAmount(baseDamage, scale, aoe.radius, distance);
        if (amount > 0) this.damageEnemy(enemy, amount, damageType);
      }
    }

    for (const chain of effectsOfKind(effects, 'chain')) {
      let source = target;
      let damage = baseDamage;
      const hit = new Set<number>([target.uid]);
      for (let jump = 0; jump < chain.jumps; jump++) {
        damage *= chain.falloff;
        const next = this.enemies
          .filter((e) => e.alive && !hit.has(e.uid) && Math.hypot(e.x - source.x, e.y - source.y) <= chain.range)
          .sort((a, b) => Math.hypot(a.x - source.x, a.y - source.y) - Math.hypot(b.x - source.x, b.y - source.y))[0];
        if (!next) break;
        this.blasts.push({ x: next.x, y: next.y, radius: 10, life: 0.16, maxLife: 0.16, color: '#a78bfa' });
        this.damageEnemy(next, damage, damageType);
        hit.add(next.uid);
        source = next;
      }
    }

    // Pierce: the shot keeps going through enemies lined up behind the target.
    for (const pierce of effectsOfKind(effects, 'pierce')) {
      const behind = this.enemies
        .filter((e) => e.alive && e.uid !== target.uid && Math.hypot(e.x - target.x, e.y - target.y) <= 46)
        .slice(0, pierce.count);
      for (const enemy of behind) {
        this.blasts.push({ x: enemy.x, y: enemy.y, radius: 9, life: 0.14, maxLife: 0.14, color: '#c4b5fd' });
        this.damageEnemy(enemy, baseDamage, damageType);
      }
    }

    // Status effects land on the primary target, plus everything caught in the splash.
    const affected = [
      target,
      ...this.enemies.filter((e) => e.alive && e.uid !== target.uid && this.withinAnyAoe(effects, target, e)),
    ];

    for (const enemy of affected) {
      for (const slow of effectsOfKind(effects, 'slow')) {
        const scaled = slow.percent * (1 - this.resistance(enemy, 'slow'));
        enemy.statuses.applySlow(scaled, slow.duration, this.time);
      }
      for (const stun of effectsOfKind(effects, 'stun')) {
        const chance = stun.chance * (1 - this.resistance(enemy, 'stun'));
        if (Math.random() < chance) enemy.statuses.applyStun(stun.duration, this.time);
      }
      for (const push of effectsOfKind(effects, 'knockback')) {
        const chance = push.chance * (1 - this.resistance(enemy, 'knockback'));
        if (Math.random() < chance) {
          const distance = push.distance * (1 - this.resistance(enemy, 'knockback'));
          enemy.dist = Math.max(0, enemy.dist - distance);
        }
      }
      for (const dot of effectsOfKind(effects, 'dot')) {
        enemy.statuses.applyDot(dot.dps, dot.duration, this.time, dot.maxStacks ?? 1);
      }
    }
  }

  private withinAnyAoe(effects: EffectSpec[], center: EnemyInstance, enemy: EnemyInstance): boolean {
    return effectsOfKind(effects, 'aoe').some((aoe) => Math.hypot(enemy.x - center.x, enemy.y - center.y) <= aoe.radius);
  }

  private resistance(enemy: EnemyInstance, key: 'slow' | 'stun' | 'knockback'): number {
    const def = this.enemyDef(enemy.typeId);
    return def?.resistances?.[key] ?? 0;
  }

  damageEnemy(enemy: EnemyInstance, amount: number, type: DamageType): void {
    if (!enemy.alive) return;
    let dealt = amount;
    if (type === 'physical') dealt = Math.max(1, amount - enemy.armor);
    enemy.hp -= dealt;
    enemy.hitFlash = 1;

    if (enemy.hp <= 0) {
      enemy.alive = false;
      const bounty = Math.round(enemy.bounty);
      this.gold += bounty;
      this.floats.push({ x: enemy.x, y: enemy.y, text: `+${bounty}`, life: 0.8, color: '#fbbf24' });
    }
  }

  private updateVisuals(dt: number): void {
    for (const blast of this.blasts) blast.life -= dt;
    this.blasts = this.blasts.filter((b) => b.life > 0);
    for (const float of this.floats) {
      float.life -= dt;
      float.y -= dt * 22;
    }
    this.floats = this.floats.filter((f) => f.life > 0);
  }

  private checkWaveComplete(): void {
    if (this.phase !== 'wave') return;
    if (!this.waves.allSpawned || this.enemies.length > 0) return;

    const econ = this.bundle.waves.economy;
    const wave = resolveWave(this.bundle.waves, this.waveNumber);
    const bonus = wave.reward ?? waveClearBonus(this.waveNumber, econ);
    const interest = interestFor(this.gold, econ);
    this.gold += bonus + interest;
    this.floats.push({
      x: this.width / 2,
      y: this.height / 2,
      text: `Wave ${this.waveNumber} cleared  +${bonus}${interest > 0 ? ` (+${interest} interest)` : ''}`,
      life: 2,
      color: '#86efac',
    });

    this.phase = 'idle';
    this.autoStartTimer = 2.5;
  }

  /** Called by the loop so auto-start can trigger the next wave. */
  tickAutoStart(dt: number): void {
    if (!this.autoStart || this.phase !== 'idle') return;
    this.autoStartTimer -= dt;
    if (this.autoStartTimer <= 0) this.startWave();
  }
}
