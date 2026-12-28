import { Segment, Subpath, cubicAt } from "./geometry";
import { Vec, distance, lerp } from "./vec";

export interface SplinePoint {
  x: number;
  y: number;
  /** A sharp corner instead of a smooth pass-through. */
  corner: boolean;
}

/**
 * A curve that passes through its points (Catmull-Rom style), drawn by the
 * Curve tool; the Pen tool makes the same shape with every point a corner.
 * Points are in the object's local coordinates and stay editable.
 */
export interface SplineShape {
  kind: "spline";
  points: SplinePoint[];
  closed: boolean;
  /** 0 = straight lines between points, 1 = natural smooth curve, up to 2 = loose. */
  smoothness: number;
}

export const MAX_SPLINE_POINTS = 2000;
export const MIN_SPLINE_POINTS = 2;

/**
 * Bézier handle leaving `p1` towards `p2` (with `p0` before `p1`), using
 * centripetal Catmull-Rom: unlike the uniform kind it never loops or kinks
 * when points are unevenly spaced (e.g. two points close together).
 */
function handle(p0: Vec, p1: Vec, p2: Vec): Vec {
  const d1 = Math.sqrt(distance(p0, p1)); // |p1 − p0|^½
  const d2 = Math.sqrt(distance(p1, p2));
  if (d2 < 1e-9) return p1;
  if (d1 < 1e-9) {
    // open end: the uniform Catmull-Rom handle, a sixth of the way to the next point
    return { x: p1.x + (p2.x - p1.x) / 6, y: p1.y + (p2.y - p1.y) / 6 };
  }
  const a = d1 * d1;
  const b = d2 * d2;
  const m = 2 * a + 3 * d1 * d2 + b;
  const n = 3 * d1 * (d1 + d2);
  return {
    x: (a * p2.x - b * p0.x + m * p1.x) / n,
    y: (a * p2.y - b * p0.y + m * p1.y) / n,
  };
}

/** The curve as one subpath: a cubic per span, or a line between two corners. */
export function splineSubpath(shape: SplineShape): Subpath {
  const { points, closed, smoothness } = shape;
  const n = points.length;
  const at = (i: number) =>
    closed
      ? points[((i % n) + n) % n]
      : points[Math.min(n - 1, Math.max(0, i))];
  // a handle pulled towards (smoothness < 1) or past (> 1) the point it leaves
  const scaled = (from: SplinePoint, h: Vec): Vec =>
    from.corner
      ? { x: from.x, y: from.y }
      : {
          x: from.x + (h.x - from.x) * smoothness,
          y: from.y + (h.y - from.y) * smoothness,
        };
  const segments: Segment[] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const a = at(i);
    const b = at(i + 1);
    const to = { x: b.x, y: b.y };
    if ((a.corner && b.corner) || smoothness === 0) {
      segments.push({ type: "L", to });
      continue;
    }
    segments.push({
      type: "C",
      c1: scaled(a, handle(at(i - 1), a, b)),
      c2: scaled(b, handle(at(i + 2), b, a)),
      to,
    });
  }
  return {
    start: { x: points[0].x, y: points[0].y },
    segments,
    closed,
    edges: [...segments.keys()],
  };
}

/**
 * Where to add a point when the user double-clicks at `p` (local
 * coordinates): the span it lands on and the spot on the curve, or null when
 * `p` is further than `tolerance` from the curve.
 */
export function nearestSpan(
  shape: SplineShape,
  p: Vec,
  tolerance: number,
): { index: number; point: Vec } | null {
  const sub = splineSubpath(shape);
  let best = { index: -1, point: sub.start, d: Infinity };
  let from = sub.start;
  sub.segments.forEach((seg, index) => {
    const a = from;
    const at = (t: number) =>
      seg.type === "L"
        ? lerp(a, seg.to, t)
        : cubicAt(a, seg.c1, seg.c2, seg.to, t);
    // coarse pass, then a fine pass around the closest sample, so the new
    // point lands where the user clicked
    let bestT = 0;
    let bestD = Infinity;
    const scan = (lo: number, hi: number, steps: number) => {
      for (let s = 0; s <= steps; s++) {
        const t = Math.min(1, Math.max(0, lo + ((hi - lo) * s) / steps));
        const d = distance(p, at(t));
        if (d < bestD) [bestD, bestT] = [d, t];
      }
    };
    scan(0, 1, 32);
    scan(bestT - 1 / 32, bestT + 1 / 32, 64);
    if (bestD < best.d) best = { index, point: at(bestT), d: bestD };
    from = seg.to;
  });
  return best.index >= 0 && best.d <= tolerance
    ? { index: best.index, point: best.point }
    : null;
}

/** The shape with a new point on span `index` (between point index and index+1). */
export function insertPoint(
  shape: SplineShape,
  index: number,
  at: Vec,
): SplineShape {
  if (shape.points.length >= MAX_SPLINE_POINTS) return shape;
  const a = shape.points[index];
  const b = shape.points[(index + 1) % shape.points.length];
  const points = [...shape.points];
  // between two corners (a straight pen segment) the new point is a corner too,
  // so the line stays straight
  points.splice(index + 1, 0, {
    x: at.x,
    y: at.y,
    corner: a.corner && b.corner,
  });
  return { ...shape, points };
}

/** The shape without point `index`, or unchanged when too few would be left. */
export function removePoint(shape: SplineShape, index: number): SplineShape {
  if (shape.points.length <= MIN_SPLINE_POINTS) return shape;
  const points = shape.points.filter((_, i) => i !== index);
  return { ...shape, points, closed: shape.closed && points.length >= 3 };
}
