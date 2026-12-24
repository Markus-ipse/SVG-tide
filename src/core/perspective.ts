import { BBox } from "./geometry";
import {
  Mat,
  Vec,
  add,
  applyMat,
  cross,
  distance,
  dot,
  invert,
  lerp,
  scale,
  sub,
} from "./vec";

/**
 * One-point perspective, shared by the whole document. `x`/`y` is the
 * vanishing point on the canvas: edges that run straight away from the viewer
 * all point at it, while horizontal and vertical edges stay as they are.
 */
export interface Perspective {
  /** Show the guides and snap drawing to them. Extruded objects use the vanishing point either way. */
  enabled: boolean;
  x: number;
  y: number;
  /** How far the viewer is from the page: smaller = things shrink faster with depth. */
  distance: number;
}

export const MIN_VIEW_DISTANCE = 10;
export const MAX_VIEW_DISTANCE = 100000;

export const defaultPerspective = (
  width: number,
  height: number,
): Perspective => ({
  enabled: false,
  x: Math.round(width / 2),
  y: Math.round(height * 0.4),
  distance: Math.max(width, height, MIN_VIEW_DISTANCE),
});

/** The document's perspective as seen from inside one object. */
export interface Scene {
  /** The vanishing point in the object's local coordinates. */
  vanishing: Vec;
  distance: number;
  /** The object's rotation in radians, to turn local directions into page ones. */
  rotation: number;
}

/**
 * The closest to the viewer that things are drawn, as a (negative) depth
 * relative to the view distance; the viewer is at -1.
 */
export const NEAREST = -0.95;

/** How much smaller something looks `depth` units further away (1 on the page). */
export const depthScale = (depth: number, viewDistance: number) =>
  viewDistance / (viewDistance + Math.max(NEAREST * viewDistance, depth));

/** The depth that gives `depthScale` = `k`. */
export const depthForScale = (k: number, viewDistance: number) =>
  viewDistance * (1 / k - 1);

// ---- snapping -------------------------------------------------------------

/** An endless line through `from`; `dir` has length 1. */
export interface GuideLine {
  from: Vec;
  dir: Vec;
}

/** The lines through `p` that edges in this perspective can follow. */
function guidesThrough(perspective: Perspective, from: Vec): GuideLine[] {
  const guides = [
    { from, dir: { x: 1, y: 0 } },
    { from, dir: { x: 0, y: 1 } },
  ];
  const length = distance(from, perspective);
  if (length > 1e-6)
    guides.push({ from, dir: scale(sub(perspective, from), 1 / length) });
  return guides;
}

/** How far off a guide (as an angle) the pointer may be and still snap. */
const SNAP_SLOPE = Math.tan((4 * Math.PI) / 180);

export interface SnapOptions {
  /** Points the new edge starts from: it snaps to run along their guides. */
  from: Vec[];
  /** Other points to line up with, where their guides cross the snapped one. */
  align?: Vec[];
  /** Snap distance close to `from`; it grows to 2.5 × this further away. */
  tolerance: number;
  /** Always follow the nearest guide, however far off the pointer is. */
  force?: boolean;
}

/**
 * Move `p` onto the nearest perspective guide through one of the `from`
 * points, and on to a crossing with a second guide when one is close. Along a
 * horizontal or vertical guide it lands on whole units. Returns null when
 * nothing is near enough.
 */
export function snapToPerspective(
  perspective: Perspective,
  p: Vec,
  { from, align = [], tolerance, force = false }: SnapOptions,
): { point: Vec; guides: GuideLine[] } | null {
  const lines = from.flatMap((a) => guidesThrough(perspective, a));
  let best: GuideLine | null = null;
  let bestOffset = Infinity;
  for (const line of lines) {
    const v = sub(p, line.from);
    const offset = Math.abs(cross(line.dir, v));
    const limit = force
      ? Infinity
      : Math.min(
          tolerance * 2.5,
          Math.max(tolerance, Math.hypot(v.x, v.y) * SNAP_SLOPE),
        );
    if (offset <= limit && offset < bestOffset) {
      best = line;
      bestOffset = offset;
    }
  }
  if (!best) return null;

  const { from: a, dir } = best;
  const onLine = add(a, scale(dir, dot(dir, sub(p, a))));
  let second: GuideLine | null = null;
  let point = {
    x: dir.y === 0 ? Math.round(onLine.x) : onLine.x,
    y: dir.x === 0 ? Math.round(onLine.y) : onLine.y,
  };
  let nearest = tolerance;
  for (const line of [
    ...lines,
    ...align.flatMap((q) => guidesThrough(perspective, q)),
  ]) {
    // lines through the same point only cross there; near-parallel ones
    // cross somewhere the user isn't aiming at
    if (line.from === a) continue;
    const slope = cross(dir, line.dir);
    if (Math.abs(slope) < 0.02) continue;
    const t = cross(sub(line.from, a), line.dir) / slope;
    const crossing = add(a, scale(dir, t));
    const d = distance(crossing, onLine);
    if (d < nearest) {
      nearest = d;
      point = crossing;
      second = line;
    }
  }
  return { point, guides: second ? [best, second] : [best] };
}

// ---- depth handle ---------------------------------------------------------

/**
 * Where to put the handle that pulls an object towards the vanishing point:
 * it slides along the line from `corner` (a corner of the shape's box) to the
 * vanishing point. All in the object's local coordinates; `px` is the size of
 * a screen pixel. `rank` picks another corner than the best one, to keep two
 * handles apart. Null when the shape sits on the vanishing point.
 */
export function depthHandle(
  box: BBox,
  vanishing: Vec,
  k: number,
  px: number,
  rank = 0,
): { corner: Vec; back: Vec; at: Vec } | null {
  const corners = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ].sort((a, b) => distance(a, vanishing) - distance(b, vanishing));
  // the nearest corner's back edge is the one in view, but a corner almost at
  // the vanishing point leaves no room to drag
  const isRoomy = (c: Vec) => distance(c, vanishing) > 60 * px;
  const roomy = corners.filter(isRoomy);
  const tight = corners.filter((c) => !isRoomy(c)).reverse();
  const corner = [...roomy, ...tight][rank % 4];
  const length = distance(corner, vanishing);
  if (length < 1e-6) return null;
  const back = lerp(vanishing, corner, k);
  // kept clear of the resize handle at the corner
  const gap = Math.min(24 * px, (length * k) / 2);
  return { corner, back, at: lerp(back, vanishing, gap / (length * k)) };
}

/**
 * The `depthScale` for a point dragged along the handle's line: 1 at the
 * corner, towards 0 at the vanishing point.
 */
export const scaleAlong = (corner: Vec, vanishing: Vec, p: Vec) => {
  const axis = sub(corner, vanishing);
  return dot(sub(p, vanishing), axis) / dot(axis, axis);
};

export const sceneFor = (
  perspective: Perspective,
  toCanvas: Mat,
  rotation: number,
): Scene => ({
  vanishing: applyMat(invert(toCanvas), perspective),
  distance: perspective.distance,
  rotation,
});
