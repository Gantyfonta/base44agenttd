/**
 * Canvas renderer. Reads game state, draws it. Never mutates the simulation.
 *
 * All visuals come from assets.json: an entity id maps to a procedural shape plus
 * colour, and optionally an image path that takes over once a sprite exists.
 */

import type { AssetEntry } from './types.ts';
import type { Game } from './game.ts';

type Ctx = CanvasRenderingContext2D;

function shapePath(ctx: Ctx, shape: string, x: number, y: number, size: number): void {
  ctx.beginPath();
  switch (shape) {
    case 'circle':
      ctx.arc(x, y, size, 0, Math.PI * 2);
      break;
    case 'triangle':
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size * 0.92, y + size * 0.78);
      ctx.lineTo(x - size * 0.92, y + size * 0.78);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size, y);
      ctx.lineTo(x, y + size);
      ctx.lineTo(x - size, y);
      ctx.closePath();
      break;
    case 'hex':
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const px = x + Math.cos(angle) * size;
        const py = y + Math.sin(angle) * size;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        const radius = i % 2 === 0 ? size : size * 0.45;
        const px = x + Math.cos(angle) * radius;
        const py = y + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    case 'arrow':
      ctx.moveTo(x - size, y - size * 0.7);
      ctx.lineTo(x + size, y);
      ctx.lineTo(x - size, y + size * 0.7);
      ctx.closePath();
      break;
    case 'rock':
      ctx.moveTo(x - size, y + size * 0.6);
      ctx.lineTo(x - size * 0.4, y - size * 0.8);
      ctx.lineTo(x + size * 0.7, y - size * 0.5);
      ctx.lineTo(x + size, y + size * 0.6);
      ctx.closePath();
      break;
    case 'heart':
      ctx.moveTo(x, y + size * 0.7);
      ctx.bezierCurveTo(x + size * 1.4, y - size * 0.2, x + size * 0.5, y - size, x, y - size * 0.4);
      ctx.bezierCurveTo(x - size * 0.5, y - size, x - size * 1.4, y - size * 0.2, x, y + size * 0.7);
      ctx.closePath();
      break;
    case 'ring':
      ctx.arc(x, y, size, 0, Math.PI * 2);
      break;
    default:
      ctx.rect(x - size, y - size, size * 2, size * 2);
  }
}

function fillShape(ctx: Ctx, shape: string, x: number, y: number, size: number, color: string, stroke?: string): void {
  shapePath(ctx, shape, x, y, size);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

export class Renderer {
  private ctx: Ctx;
  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.canvas = canvas;
  }

  resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(game: Game, hoverTile: { x: number; y: number } | null): void {
    const ctx = this.ctx;
    const assets = game.bundle.assets;
    ctx.clearRect(0, 0, game.width, game.height);
    this.drawTiles(game, assets);
    this.drawPath(game);
    this.drawObstacles(game, assets);
    this.drawBuildPreview(game, hoverTile);
    this.drawTowers(game, assets);
    this.drawEnemies(game, assets);
    this.drawProjectiles(game);
    this.drawBlasts(game);
    this.drawFloats(game);
    if (game.phase === 'defeat') this.drawDefeat(game);
  }

  private drawTiles(game: Game, assets: Game['bundle']['assets']): void {
    const ctx = this.ctx;
    const size = game.tileSize;
    for (let y = 0; y < game.tiles.length; y++) {
      for (let x = 0; x < game.tiles[y].length; x++) {
        const tile = game.tiles[y][x];
        const key = (x + y) % 2 === 0 ? 'ground' : 'groundAlt';
        const entry = assets.tiles[key] ?? { shape: 'square', color: '#1b2430' };
        ctx.fillStyle = entry.color;
        ctx.fillRect(x * size, y * size, size, size);
        ctx.strokeStyle = 'rgba(148,163,184,0.06)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x * size + 0.5, y * size + 0.5, size - 1, size - 1);
        if (tile.kind === 'start' || tile.kind === 'end') {
          const marker = assets.tiles[tile.kind];
          ctx.fillStyle = marker?.color ?? '#334155';
          ctx.fillRect(x * size + 2, y * size + 2, size - 4, size - 4);
        }
      }
    }
  }

  private drawPath(game: Game): void {
    const ctx = this.ctx;
    const points = game.path.points;
    if (points.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(43,54,72,0.95)';
    ctx.lineWidth = game.tileSize * 0.82;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(125,211,252,0.18)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 14]);
    ctx.stroke();
    ctx.restore();
  }

  private drawObstacles(game: Game, assets: Game['bundle']['assets']): void {
    const ctx = this.ctx;
    const size = game.tileSize;
    const entry: AssetEntry = assets.tiles.obstacle ?? { shape: 'rock', color: '#3f4b5b' };
    for (let y = 0; y < game.tiles.length; y++) {
      for (let x = 0; x < game.tiles[y].length; x++) {
        if (game.tiles[y][x].kind !== 'obstacle') continue;
        fillShape(ctx, entry.shape, (x + 0.5) * size, (y + 0.5) * size, size * 0.3, entry.color, entry.accent);
      }
    }
  }

  private drawBuildPreview(game: Game, hoverTile: { x: number; y: number } | null): void {
    if (!hoverTile) return;
    const ctx = this.ctx;
    const size = game.tileSize;
    const { x, y } = hoverTile;

    if (game.clearMode) {
      const tile = game.tiles[y]?.[x];
      if (tile?.kind === 'obstacle') {
        ctx.fillStyle = 'rgba(248,113,113,0.25)';
        ctx.fillRect(x * size, y * size, size, size);
      }
      return;
    }

    if (!game.selectedTowerType) return;
    const def = game.towerDef(game.selectedTowerType);
    if (!def) return;
    const ok = game.isBuildable(x, y) && game.gold >= def.cost;
    ctx.fillStyle = ok ? 'rgba(134,239,172,0.18)' : 'rgba(248,113,113,0.18)';
    ctx.fillRect(x * size, y * size, size, size);
    ctx.strokeStyle = ok ? 'rgba(134,239,172,0.8)' : 'rgba(248,113,113,0.8)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x * size + 1, y * size + 1, size - 2, size - 2);

    if (ok) {
      ctx.beginPath();
      ctx.arc((x + 0.5) * size, (y + 0.5) * size, def.stats.range, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(226,232,240,0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(226,232,240,0.35)';
      ctx.stroke();
    }
  }

  private drawTowers(game: Game, assets: Game['bundle']['assets']): void {
    const ctx = this.ctx;
    for (const tower of game.towers) {
      const entry: AssetEntry = assets.towers[tower.typeId] ?? { shape: 'square', color: '#94a3b8' };
      const selected = game.selectedTowerUid === tower.uid;

      if (selected) {
        ctx.beginPath();
        ctx.arc(tower.x, tower.y, tower.stats.range || 40, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(94,234,212,0.07)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(94,234,212,0.5)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      const size = game.tileSize * 0.3;
      ctx.save();
      ctx.translate(tower.x, tower.y);
      ctx.fillStyle = 'rgba(15,23,42,0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, size * 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (tower.flash > 0) {
        ctx.save();
        ctx.globalAlpha = tower.flash * 0.5;
        fillShape(ctx, entry.shape, tower.x, tower.y, size * 1.5, entry.color);
        ctx.restore();
      }

      fillShape(ctx, entry.shape, tower.x, tower.y, size, entry.color, entry.accent);
      if (tower.buffDamage > 0) {
        ctx.beginPath();
        ctx.arc(tower.x, tower.y, size * 1.6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(163,230,53,0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (tower.purchased.length > 0) {
        ctx.fillStyle = 'rgba(226,232,240,0.9)';
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${tower.purchased.length}`, tower.x, tower.y + size + 9);
      }
    }
  }

  private drawEnemies(game: Game, assets: Game['bundle']['assets']): void {
    const ctx = this.ctx;
    for (const enemy of game.enemies) {
      const entry: AssetEntry = assets.enemies[enemy.typeId] ?? { shape: 'circle', color: '#94a3b8' };
      const size = game.tileSize * 0.24 * enemy.scale;

      if (enemy.flying) {
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.ellipse(enemy.x, enemy.y + size * 1.4, size * 0.9, size * 0.4, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#000';
        ctx.fill();
        ctx.restore();
      }

      fillShape(ctx, entry.shape, enemy.x, enemy.y, size, entry.color, 'rgba(2,6,23,0.7)');

      if (enemy.hitFlash > 0) {
        ctx.save();
        ctx.globalAlpha = enemy.hitFlash * 0.6;
        fillShape(ctx, entry.shape, enemy.x, enemy.y, size * 1.05, '#ffffff');
        ctx.restore();
      }

      const slowed = enemy.statuses.speedMultiplier(game.time) < 0.999;
      if (slowed) {
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, size * 1.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(147,197,253,0.85)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      const barWidth = size * 2.6;
      const barY = enemy.y - size - 7;
      ctx.fillStyle = 'rgba(2,6,23,0.75)';
      ctx.fillRect(enemy.x - barWidth / 2, barY, barWidth, 4);
      ctx.fillStyle = enemy.hp / enemy.maxHp > 0.4 ? '#4ade80' : '#f87171';
      ctx.fillRect(enemy.x - barWidth / 2, barY, barWidth * Math.max(0, enemy.hp / enemy.maxHp), 4);
    }
  }

  private drawProjectiles(game: Game): void {
    const ctx = this.ctx;
    for (const projectile of game.projectiles) {
      ctx.beginPath();
      ctx.arc(projectile.x, projectile.y, projectile.radius, 0, Math.PI * 2);
      ctx.fillStyle = projectile.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawBlasts(game: Game): void {
    const ctx = this.ctx;
    for (const blast of game.blasts) {
      const progress = 1 - blast.life / blast.maxLife;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y, blast.radius * (0.35 + progress * 0.65), 0, Math.PI * 2);
      ctx.strokeStyle = blast.color;
      ctx.globalAlpha = 1 - progress;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private drawFloats(game: Game): void {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    for (const float of game.floats) {
      ctx.globalAlpha = Math.min(1, float.life);
      ctx.fillStyle = float.color;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(float.text, float.x, float.y);
      ctx.globalAlpha = 1;
    }
  }

  private drawDefeat(game: Game): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(2,6,23,0.72)';
    ctx.fillRect(0, 0, game.width, game.height);
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DEFEAT', game.width / 2, game.height / 2 - 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`Reached wave ${game.waveNumber}`, game.width / 2, game.height / 2 + 26);
  }
}
