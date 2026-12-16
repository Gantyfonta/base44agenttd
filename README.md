# Gridline Defense

A 2D tile-grid tower defense game in TypeScript + HTML5 Canvas. No trivia system:
you earn gold by killing enemies and clearing waves. No game engine lock-in: the
whole renderer is ~400 lines of Canvas 2D.

The important part is the architecture. **Balance, content and maps are JSON.**
The engine has no idea what an "Arc Coil" or a "Titan" is. If you want a new tower,
a new enemy, a new wave or a new map, you add data, not code.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/
npm run preview    # serve the build on :4173
npm test           # 28 unit + content tests
npm run typecheck
npm run sim        # greedy bot balance report (npm run sim -- 20 for endless)
```

`dist/` is a plain static bundle. Any static host works. Opening `dist/index.html`
straight from the filesystem will not work because browsers block ES modules on
`file://`; serve the folder instead (`npm run preview` or `python3 -m http.server`).

---

## Deploy to GitHub Pages

The game is fully static: no server, no runtime `fetch`, and the JSON is bundled at
build time. GitHub Pages works out of the box, including project sites served from a
subpath (`https://you.github.io/repo/`), because `vite.config.ts` sets `base: './'`
so asset URLs stay relative.

1. Push the project to a repo.
2. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main` (or run the workflow manually). `.github/workflows/deploy.yml` runs
   `npm ci`, `npm test`, `npm run build`, then publishes `dist/`.

`public/.nojekyll` is copied into `dist/` so Jekyll never post-processes the bundle.

Manual alternative without Actions: `npm run build` and push the **contents of
`dist/`** to a `gh-pages` branch, then point Pages at that branch.

Notes: a public repo gets free Pages; Pages on a private repo needs a paid GitHub
plan. The `?autoplay=1` demo hook works on Pages too.

---

## Project layout

```
src/
  engine/            rules only, no DOM (runs in Node, unit-tested)
    types.ts         every data contract in one place
    path.ts          Catmull-Rom spline, distance-based position sampling
    status.ts        slow / stun / DoT with stacking rules
    projectiles.ts   homing projectiles, splash falloff
    towers.ts        stat resolution (base + upgrades), target priority
    waveManager.ts   wave composition, difficulty scaling, spawn schedule
    economy.ts       bounty, sell refund, interest, wave bonus
    game.ts          the match: placement, combat, waves, win/lose
    renderer.ts      Canvas 2D drawing
  data/              ALL content and balance
    towers.json
    enemies.json
    waves.json
    maps.json
    assets.json
  ui/
    hud.ts           DOM overlay: build bar, inspector, speed, wave controls
    devPanel.ts      `~` sandbox: gold, spawn, skip, JSON hot-reload
  main.ts            wiring: data -> engine -> renderer -> HUD
tests/
  engine.test.ts     rule tests (scaling, economy, status, path, placement)
  data.test.ts       validates the real JSON + simulates every map
```

The engine never imports the JSON. `main.ts` is the only file that loads data, which
is why the tests can build tiny fixtures and why the dev panel can hot-swap balance.

---

## Controls

| Input | Action |
| --- | --- |
| Click build button, then tile | Place tower |
| Click tower | Inspect, upgrade, change priority, sell |
| `1`-`6` | Select tower type |
| `Space` | Start next wave |
| `Esc` / right click | Cancel selection |
| `~` (backtick) | Toggle developer sandbox |
| `1x` `2x` `3x` | Game speed |

---

## `towers.json`

```json
{
  "id": "arc-coil",
  "name": "Arc Coil",
  "description": "Fast single-target energy bolts.",
  "cost": 90,
  "category": "damage",
  "targeting": { "priority": "first", "canHitFlying": true, "damageType": "energy" },
  "stats": { "damage": 20, "range": 150, "attackSpeed": 1.2, "projectileSpeed": 520 },
  "effects": [],
  "nodes": [
    { "id": "overcharge", "name": "Overcharge", "cost": 90, "requires": [],
      "stats": { "damage": 10, "attackSpeed": 0.25 } }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `cost` | Gold to place |
| `targeting.priority` | Default target rule: `first`, `last`, `strong`, `close` (player can change per tower) |
| `targeting.canHitFlying` | If false the tower ignores flying enemies |
| `targeting.damageType` | `physical` (armor subtracts), `energy` (ignores armor), `true` (ignores everything) |
| `stats.damage` | Damage per shot |
| `stats.range` | Radius in pixels |
| `stats.attackSpeed` | Shots per second. `0` = support tower that never fires |
| `stats.projectileSpeed` | Pixels/second. `0` = instant beam |
| `stats.<anything>` | Extra numeric keys are allowed and summed by upgrades |

### Upgrade nodes = branching paths

Each tower has a flat `nodes` list. A node is purchasable when **every** id in
`requires` is already owned, and nodes with an empty `requires` are the opening
branches. That gives you trees like:

```
        ┌── Overcharge ── Storm Core
Arc Coil┤
        └── Chain Arc ── Fork
```

- `stats` on a node are **added** to the tower's base stats.
- `effects` on a node **replace** the tower's existing effect of the same `kind`
  (so "Wide Shell" widens the blast instead of adding a second one). `damage`
  effects are the exception: they stack.

---

## Effect primitives

Every ability is composed from these. `towers.json` is the only place they appear.

| Kind | Fields | Behaviour |
| --- | --- | --- |
| `damage` | `amount` | Flat damage added to the tower's `stats.damage` (stacks) |
| `aoe` | `radius`, `damageScale` | Splash: full damage at centre, `damageScale` at the edge |
| `slow` | `percent`, `duration` | Speed multiplier debuff |
| `stun` | `chance`, `duration` | Chance to freeze in place |
| `knockback` | `chance`, `distance` | Pushes the enemy back along the path (in pixels) |
| `dot` | `dps`, `duration`, `maxStacks` | Damage over time, stacks up to `maxStacks` |
| `buff` | `range`, `damageBonus`, `speedBonus` | Aura: multiplies nearby towers' damage / fire rate |
| `chain` | `jumps`, `falloff`, `range` | Damage arcs to the nearest new enemy per jump |
| `pierce` | `count` | Shot damages up to `count` enemies lined up behind the target |

---

## `enemies.json`

```json
{
  "id": "shard", "name": "Shard", "hp": 130, "speed": 44, "bounty": 16,
  "armor": 6, "flying": false, "shape": "hex", "scale": 1.05,
  "resistances": { "slow": 0.4 }
}
```

| Field | Meaning |
| --- | --- |
| `hp`, `speed`, `bounty`, `armor` | Base values, multiplied by wave scaling |
| `flying` | Flying enemies are skipped by towers with `canHitFlying: false` |
| `resistances.slow/stun/knockback` | `0..1`, fraction of the effect ignored |
| `shape`, `scale` | Visual fallback if `assets.json` has no entry |

---

## `waves.json`

```json
{
  "economy": { "startingGold": 200, "lives": 20, "sellRefundPercent": 0.7,
               "waveClearBonusBase": 40, "waveClearBonusPerWave": 8,
               "interestRate": 0.02, "interestCap": 40 },
  "scaling": { "mode": "exponential", "hpPerWave": 0.155, "speedPerWave": 0.008,
               "bountyPerWave": 0.012, "armorPerWave": 0.35, "maxSpeedMultiplier": 1.5 },
  "endless": { "cycleLength": 6, "reward": 45 },
  "waves": [
    { "groups": [
        { "enemy": "husk", "count": 6, "spacing": 0.8 },
        { "enemy": "runner", "count": 4, "spacing": 0.6, "delay": 1 }
    ] }
  ]
}
```

- `groups[].spacing` = seconds between spawns inside the group.
- `groups[].delay` = seconds after the previous group finishes.
- `waves[].reward` overrides the wave-clear bonus for that wave.
- **Scaling curve.** `linear`: `1 + hpPerWave * (wave-1)`.
  `exponential`: `(1 + hpPerWave)^(wave-1)`. Speed is clamped by
  `maxSpeedMultiplier`; armor grows linearly.
- **Endless.** Past the authored waves, the list cycles every `cycleLength`
  entries, adds 15% more enemies per cycle and pays `endless.reward`.

---

## `maps.json`

```json
{
  "id": "gridline-basin", "name": "Gridline Basin", "tileSize": 44,
  "grid": ["##....oo..........##", "..."],
  "waypoints": [{ "x": 0, "y": 2 }, { "x": 15, "y": 2 }],
  "obstacleCost": 35
}
```

Grid characters:

| Char | Meaning |
| --- | --- |
| `.` | Buildable ground |
| `p` | Path (not buildable) |
| `S` / `E` | Path start / end |
| `o` | Obstacle: clearable for `obstacleCost` gold, then buildable |
| `#` | Permanently blocked |

`waypoints` are **tile coordinates**, not pixels, and must sit on `S`, `E` or `p`
tiles. The engine smooths them into a spline, so corners are rounded automatically
and enemies are never locked to tile centres.

---

## `assets.json`

Maps entity ids to a procedural shape and colour, plus an optional sprite path:

```json
"towers": { "arc-coil": { "shape": "hex", "color": "#5eead4", "accent": "#0f766e",
                          "image": null } }
```

Shapes available: `square`, `circle`, `triangle`, `diamond`, `hex`, `star`, `arrow`,
`rock`, `heart`, `ring`. Set `image` to a URL (or bundled file) and the renderer uses
the sprite instead. Missing entries fall back to a grey square, never a crash.

---

## Developer sandbox (`~`)

- Add gold, add lives, advance a wave.
- Spawn any enemy type, any count.
- Clear the board.
- **Export** the live balance data to the JSON box, edit it, **Load** it back. Existing
  towers are re-resolved against the new numbers, so you can tune while playing.

`?autoplay=1` in the URL builds a demo board and starts wave 1, which is handy for
screenshots and smoke checks.

---

## Adding a content update (recipe)

1. New enemy: add an object to `enemies.json` + a visual entry in `assets.json`.
2. New tower: add to `towers.json` with at least two `requires: []` nodes, plus an
   `assets.json` entry.
3. New wave: append to `waves.json` `waves[]`. Only reference enemy ids that exist.
4. New map: add grid + waypoints to `maps.json`; keep waypoints on path tiles.
5. Run `npm test`. The content tests fail loudly on missing ids, dangling upgrade
   requirements, ragged grids, off-path waypoints, and missing visuals.

---

## What is intentionally not here

- No question/trivia system, no accounts, no persistence. Add a save layer when you
  want one; the whole game state is a plain object in `Game`.
- No sprite art. Every visual is a procedural shape until you drop an image in
  `assets.json`.
- No audio. `engine/game.ts` emits state changes you can hook a sound layer into.
