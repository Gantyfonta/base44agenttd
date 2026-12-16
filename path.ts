/**
 * Spline path building and distance-based position sampling.
 *
 * Enemies do not follow tiles: waypoints are smoothed with a Catmull-Rom spline so
 * movement reads as organic, and every enemy stores a scalar distance along that
 * curve. That makes knockback, "first/last" targeting and path completion trivial.
 */

export interface Vec {
  x: number;
  y: number;
}

export interface PathPoint extends Vec {
  angle: number;
  /** Cumulative distance from the start of the path. */
  dist: number;
}

export interface Path {
  points: PathPoint[];
  length: number;
}

function catmullRom(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

/** Sample a smooth curve through the waypoints, with cumulative arc length. */
export function buildPath(waypoints: Vec[], samplesPerSegment = 16): Path {
  if (waypoints.length < 2) {
    const p = waypoints[0] ?? { x: 0, y: 0 };
    return { points: [{ ...p, angle: 0, dist: 0 }], length: 0 };
  }

  const raw: Vec[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const p0 = waypoints[Math.max(0, i - 1)];
    const p1 = waypoints[i];
    const p2 = waypoints[i + 1];
    const p3 = waypoints[Math.min(waypoints.length - 1, i + 2)];
    for (let s = 0; s < samplesPerSegment; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / samplesPerSegment));
    }
  }
  raw.push({ ...waypoints[waypoints.length - 1] });

  const points: PathPoint[] = [];
  let dist = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) {
      const dx = raw[i].x - raw[i - 1].x;
      const dy = raw[i].y - raw[i - 1].y;
      dist += Math.hypot(dx, dy);
    }
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(raw.length - 1, i + 1)];
    points.push({
      x: raw[i].x,
      y: raw[i].y,
      angle: Math.atan2(next.y - prev.y, next.x - prev.x),
      dist,
    });
  }

  return { points, length: dist };
}

/** Position + heading at a distance along the path. Clamped to the endpoints. */
export function positionAt(path: Path, distance: number): PathPoint {
  const { points } = path;
  if (points.length === 0) return { x: 0, y: 0, angle: 0, dist: 0 };
  if (distance <= 0) return points[0];
  if (distance >= path.length) return points[points.length - 1];

  // Binary search for the segment containing this distance.
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].dist <= distance) lo = mid;
    else hi = mid;
  }

  const a = points[lo];
  const b = points[hi];
  const span = b.dist - a.dist || 1;
  const t = (distance - a.dist) / span;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle + (b.angle - a.angle) * t,
    dist: distance,
  };
}

/** True once an enemy has travelled the whole path (it leaked). */
export function hasReachedEnd(path: Path, distance: number): boolean {
  return distance >= path.length;
}
