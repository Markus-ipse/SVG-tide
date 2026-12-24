import { BBox } from "./geometry";
import {
  MIN_WEIGHT,
  Projective,
  applyProjective,
  composeProjective,
  fromMat,
  weightAt,
} from "./projective";
import {
  Vec,
  add,
  applyMat,
  compose,
  cross,
  distance,
  dot,
  invert,
  lerp,
  rotation,
  scale,
  scaling,
  sub,
  toRadians,
  translation,
} from "./vec";

/**
 * The perspective shared by the whole document.
 *
 * One point: the viewer looks straight at the front of things. Edges that run
 * away from the viewer all point at `x`/`y`, while horizontal and vertical
 * edges stay as they are.
 *
 * Two points: the viewer looks at a corner. Vertical edges stay vertical, and
 * the two horizontal directions of a box point at `left` and `right`, both on
 * the horizon (`y`).
 */
export interface Perspective {
  /** Show the guides and snap drawing to them. Objects are drawn in perspective either way. */
  enabled: boolean;
  points: 1 | 2;
  /** The horizon, in both kinds. */
  y: number;
  x: number;
  /** One point: how far the viewer is from the page. Smaller = things shrink faster with depth. */
  distance: number;
  left: number;
  right: number;
}

export const MIN_VIEW_DISTANCE = 10;
export const MAX_VIEW_DISTANCE = 100000;
/** Closest together that the two vanishing points can be. */
export const MIN_SPREAD = 20;

export const defaultPerspective = (
  width: number,
  height: number,
): Perspective => ({
  enabled: false,
  points: 1,
  x: Math.round(width / 2),
  y: Math.round(height * 0.4),
  distance: Math.max(width, height, MIN_VIEW_DISTANCE),
  // outside the artboard, or everything near its edges would look distorted
  left: Math.round(width * -0.25),
  right: Math.max(Math.round(width * 1.25), MIN_SPREAD),
});

export interface VanishingPoint extends Vec {
  id: "one" | "left" | "right";
}

export const vanishingPoints = ({
  points,
  x,
  y,
  left,
  right,
}: Perspective): VanishingPoint[] =>
  points === 1
    ? [{ id: "one", x, y }]
    : [
        { id: "left", x: left, y },
        { id: "right", x: right, y },
      ];

// ---- where an object is ---------------------------------------------------

/**
 * What an object is drawn on in two-point perspective: flat on the page, or on
 * a wall that runs to the left or right vanishing point. Its depth goes to the
 * other one. In one-point perspective everything faces the viewer.
 */
export type Plane = "page" | "left" | "right";

/** The part of an object that says where it is. */
export interface Placement {
  /** Where the object's origin is seen on the canvas. */
  x: number;
  y: number;
  /** Degrees, clockwise, within its plane. */
  rotation: number;
  plane: Plane;
  /** How much smaller it looks than on the page, because it is further away. */
  scale: number;
}

export const MIN_SCALE = 0.001;
export const MAX_SCALE = 100;

/** The document's perspective as seen from inside one object. */
export interface Scene {
  /**
   * Where the object's depth goes, in its local coordinates: the point of its
   * plane straight in front of the viewer.
   */
  vanishing: Vec;
  /** How far the viewer is from the object's plane, in local units. */
  distance: number;
  /** The object's rotation in radians, to turn local directions into upright ones. */
  rotation: number;
  scale: number;
  /**
   * How the object's plane is seen, from local coordinates to the ones it is
   * drawn in (which the SVG transform for its position and rotation turns into
   * canvas ones). Null when it is seen as it is.
   */
  view: Projective | null;
  /** The viewer sees the plane from the back, so depth comes towards them. */
  fromBehind: boolean;
}

/** Cosine and sine of the angle between the walls and the page, 45°. */
const SLANT = Math.SQRT1_2;
const EDGE_ON = 0.01;

/** A wall through a spot on the page, or null for the page itself. */
function wallAt(
  perspective: Perspective,
  { plane, x, y }: Pick<Placement, "plane" | "x" | "y">,
) {
  if (perspective.points === 1 || plane === "page") return null;
  const { left, right, y: horizon } = perspective;
  // The viewer stands in front of the middle of the horizon, as far away as
  // the vanishing points are to either side; that makes the walls meet at 90°.
  const eye = (right - left) / 2;
  const middle = (left + right) / 2;
  /** 1 if the wall gets further away to the right. */
  const side = plane === "right" ? 1 : -1;
  // seen exactly edge-on a wall has no width to draw on, so stay clear of that
  const toWall = SLANT * (eye - side * (x - middle));
  const distance =
    Math.abs(toWall) < EDGE_ON ? (toWall < 0 ? -EDGE_ON : EDGE_ON) : toWall;
  const across = side * (eye - distance / SLANT);
  return {
    distance,
    /** Straight in front of the viewer, from the spot and along the wall. */
    foot: { x: -SLANT * (across + eye * side), y: horizon - y },
    /** From a place on the wall (from the spot) to the page (from the spot). */
    view: [
      distance / eye,
      0,
      0,
      ((horizon - y) * side * SLANT) / eye,
      1,
      0,
      (side * SLANT) / eye,
      0,
      1,
    ] as Projective,
    /** How fast things get further away, along the wall and with depth. */
    recede: SLANT / eye,
    /** Where the wall ends in the distance, and where its depth goes. */
    end: side > 0 ? right : left,
    depthEnd: { x: side > 0 ? left : right, y: horizon },
  };
}

export function sceneFor(perspective: Perspective, o: Placement): Scene {
  const wall = wallAt(perspective, o);
  const angle = toRadians(o.rotation);
  const upright = compose(scaling(o.scale, o.scale), rotation(angle));
  const foot = wall
    ? wall.foot
    : { x: perspective.x - o.x, y: perspective.y - o.y };
  const distance = wall ? wall.distance : perspective.distance;
  return {
    vanishing: applyMat(invert(upright), foot),
    distance: Math.abs(distance) / o.scale,
    rotation: angle,
    scale: o.scale,
    view: wall
      ? composeProjective(
          fromMat(rotation(-angle)),
          wall.view,
          fromMat(upright),
        )
      : o.scale === 1
        ? null
        : fromMat(scaling(o.scale, o.scale)),
    fromBehind: distance < 0,
  };
}

/**
 * The place on the object's plane that is seen at `p`, measured from the
 * object's origin at the size things have there. Spots past the end of a wall
 * give a place far down the wall.
 */
export function planePoint(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  p: Vec,
): Vec {
  const wall = wallAt(perspective, o);
  if (!wall) return sub(p, o);
  const toEnd = wall.end - o.x || 1e-6;
  const seen = {
    x: Math.min(0.98, (p.x - o.x) / toEnd) * toEnd,
    y: p.y - o.y,
  };
  const [width, , , drift, , , recede] = wall.view;
  const x = seen.x / (width - seen.x * recede);
  return { x, y: seen.y * (1 + x * recede) - x * drift };
}

/**
 * Whether what is seen at `p` can be drawn on the plane through `o`: not beyond
 * the end of the wall, nor where it is cut off, almost beside the viewer.
 */
export function isOnPlane(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  p: Vec,
): boolean {
  const wall = wallAt(perspective, o);
  if (!wall) return true;
  const toEnd = (p.x - o.x) / (wall.end - o.x || 1e-6);
  return toEnd < 1 - MIN_WEIGHT && toEnd > 1 - 1 / MIN_WEIGHT;
}

/**
 * The placement after moving within the object's plane (`by` as `planePoint`
 * measures it). Along a wall that also makes it smaller or bigger.
 */
export function slide(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  by: Vec,
): Pick<Placement, "x" | "y" | "scale"> {
  const wall = wallAt(perspective, o);
  if (!wall) return { x: o.x + by.x, y: o.y + by.y, scale: o.scale };
  // It can't pass the viewer or the end of the wall: it stops where its scale
  // reaches a limit. Position and scale always belong together, or it would
  // end up on another wall.
  const asked = weightAt(wall.view, by);
  const weight = Math.min(
    Math.max(asked, o.scale / MAX_SCALE),
    o.scale / MIN_SCALE,
  );
  const along = asked === 1 ? by.x : (by.x * (weight - 1)) / (asked - 1);
  const [width, , , drift] = wall.view;
  return {
    x: o.x + (along * width) / weight,
    y: o.y + (along * drift + by.y) / weight,
    scale: o.scale / weight,
  };
}

/** Flat on the page, or past the end of its wall. */
const isMovedFreely = (
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
) => (wallAt(perspective, o)?.distance ?? -1) < 0;

/** The placement after a small step, along the wall if it is on one. */
export const nudge = (
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  by: Vec,
): Pick<Placement, "x" | "y" | "scale"> =>
  isMovedFreely(perspective, o)
    ? { x: o.x + by.x, y: o.y + by.y, scale: o.scale }
    : slide(perspective, o, by);

/**
 * The placement after dragging the object by a spot seen at `from` to `to`,
 * along its plane; `straight` keeps to one of the plane's two directions. An
 * object past the end of its wall (the vanishing point was moved across it)
 * can be dragged anywhere, or there would be no way back.
 */
export function drag(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  from: Vec,
  to: Vec,
  straight = false,
): Pick<Placement, "x" | "y" | "scale"> {
  const isFree = isMovedFreely(perspective, o);
  const by = isFree
    ? sub(to, from)
    : sub(planePoint(perspective, o, to), planePoint(perspective, o, from));
  if (straight) {
    if (Math.abs(by.x) > Math.abs(by.y)) by.y = 0;
    else by.x = 0;
  }
  return isFree
    ? { x: o.x + by.x, y: o.y + by.y, scale: o.scale }
    : slide(perspective, o, by);
}

/** The placement after moving the origin to where `p` is seen. */
export function moveTo(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  p: Vec,
): Pick<Placement, "x" | "y" | "scale"> {
  const { x, y, scale } = drag(perspective, o, o, p);
  const clean = (n: number) => Math.round(n * 1e6) / 1e6;
  return { x: clean(x), y: clean(y), scale };
}

/** Conversions between an object's local coordinates and what is seen of them. */
export interface Pose {
  scene: Scene;
  /** Local → the coordinates it is drawn in, before the object's SVG transform. */
  toDrawn(p: Vec): Vec;
  toCanvas(p: Vec): Vec;
  toLocal(p: Vec): Vec;
  /** Canvas units per local unit at a local point. */
  scaleAt(p: Vec): number;
  /** The vanishing point its depth goes to, on the canvas. */
  depthEnd: Vec;
  /**
   * How fast a local point shrinks with depth: at depth d it is
   * 1 / (1 + d × rate) times as big, and that much closer to `depthEnd`.
   */
  depthRate(p: Vec): number;
}

export function poseOf(perspective: Perspective, o: Placement): Pose {
  const scene = sceneFor(perspective, o);
  const { view } = scene;
  const matrix = compose(translation(o.x, o.y), rotation(scene.rotation));
  const upright = compose(scaling(o.scale, o.scale), rotation(scene.rotation));
  const fromUpright = invert(upright);
  const toDrawn = (p: Vec) => (view ? applyProjective(view, p) : p);
  const wall = wallAt(perspective, o);
  const weight = (p: Vec) =>
    view ? Math.max(MIN_WEIGHT, weightAt(view, p)) : 1;
  return {
    scene,
    toDrawn,
    toCanvas: (p) => applyMat(matrix, toDrawn(p)),
    toLocal: (p) => applyMat(fromUpright, planePoint(perspective, o, p)),
    scaleAt: (p) => o.scale / weight(p),
    depthEnd: wall ? wall.depthEnd : { x: perspective.x, y: perspective.y },
    depthRate: (p) =>
      ((wall ? wall.recede : 1 / perspective.distance) * o.scale) / weight(p),
  };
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
  const guides = [{ from, dir: { x: 0, y: 1 } }];
  // first, so that it wins from an exact diagonal
  if (perspective.points === 1) guides.unshift({ from, dir: { x: 1, y: 0 } });
  for (const point of vanishingPoints(perspective)) {
    const length = distance(from, point);
    if (length > 1e-6)
      guides.push({ from, dir: scale(sub(point, from), 1 / length) });
  }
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

export interface DepthHandle {
  /** The corner it belongs to, and that corner at the depth it has now. */
  from: Vec;
  back: Vec;
  at: Vec;
  /** The vanishing point. */
  to: Vec;
  /** `depthRate` of the corner. */
  rate: number;
}

/**
 * Where on the canvas to put the handle that sets a depth: it slides along the
 * line from a corner of the shape's box (in local coordinates) to the vanishing
 * point. `px` is the size of a screen pixel. `rank` picks another corner than
 * the best one, to keep two handles apart. `seenAs` is for a shape that keeps
 * its looks when it moves to the plane of `pose`. Null when the shape sits on
 * the vanishing point.
 */
export function depthHandle(
  box: BBox,
  pose: Pose,
  depth: number,
  px: number,
  rank = 0,
  seenAs: Pose = pose,
): DepthHandle | null {
  const to = pose.depthEnd;
  const corners = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ]
    .map(seenAs.toCanvas)
    .sort((a, b) => distance(a, to) - distance(b, to));
  // the nearest corner's back edge is the one in view, but a corner almost at
  // the vanishing point leaves no room to drag
  const isRoomy = (p: Vec) => distance(p, to) > 60 * px;
  const roomy = corners.filter(isRoomy);
  const tight = corners.filter((p) => !isRoomy(p)).reverse();
  const from = [...roomy, ...tight][rank % 4];
  const rate = pose.depthRate(pose.toLocal(from));
  const back = lerp(to, from, depthScale(depth, 1 / rate));
  const length = distance(back, to);
  if (length < 1e-6) return null;
  // kept clear of the resize handle at the corner
  const gap = Math.min(24 * px, length / 2);
  return { from, back, at: lerp(back, to, gap / length), to, rate };
}

/**
 * The `depthScale` for a point dragged along the handle's line: 1 at the
 * corner, towards 0 at the vanishing point.
 */
export const scaleAlong = (corner: Vec, vanishing: Vec, p: Vec) => {
  const axis = sub(corner, vanishing);
  return dot(sub(p, vanishing), axis) / dot(axis, axis);
};
