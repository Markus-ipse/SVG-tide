import { BBox } from "./geometry";
import {
  AS_IS,
  Lifted,
  MIN_WEIGHT,
  Projective,
  composeProjective,
  fromMat,
  invertProjective,
  lift,
  seenAt,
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
 * What an object is drawn on:
 *
 * - "page": flat on the page, facing the viewer. Its depth goes to the one
 *   vanishing point; with two points it can't have any.
 * - "left" and "right": a wall that runs to that vanishing point. Its depth
 *   goes to the other one. Only with two points: with one they face the viewer.
 * - "side": a wall beside the viewer, who looks along it. It is the left wall of
 *   a room when it is to the left of the vanishing point, and the right one
 *   otherwise; depth comes out from it, into the room. Only with one point: with
 *   two, where the viewer has turned, it is a "left" wall.
 * - "floor": a floor when it is below the horizon, with depth going up from it,
 *   and a ceiling above the horizon, with depth hanging down.
 */
export const PLANES = ["page", "left", "right", "side", "floor"] as const;
export type Plane = (typeof PLANES)[number];

/** The planes there are to draw on. */
export const planesIn = ({ points }: Pick<Perspective, "points">): Plane[] =>
  points === 1 ? ["page", "side", "floor"] : ["left", "right", "floor", "page"];

/** The plane that `plane` amounts to with this many vanishing points. */
export function planeIn(
  perspective: Pick<Perspective, "points">,
  plane: Plane,
): Plane {
  if (planesIn(perspective).includes(plane)) return plane;
  return plane === "side" ? "left" : "page";
}

/**
 * The planes that are around the viewer like a room. Which side of it one is on
 * depends on where the object is: below or above the horizon, left or right of
 * the vanishing point. There, at 0 on this axis, it is seen edge-on and ends.
 * Null for the other planes, which are the same everywhere.
 */
export const roomAxis = (plane: Plane): "x" | "y" | null =>
  plane === "floor" ? "y" : plane === "side" ? "x" : null;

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
   * The place on the object's plane straight in front of the viewer, in the
   * object's local coordinates. Facing the page, that is the vanishing point.
   */
  vanishing: Vec;
  /**
   * How far the viewer is from the object's plane, in local units. Below 0 when
   * they are on the side that its depth goes to, like above a floor.
   */
  distance: number;
  /** The object's rotation in radians, to turn local directions into upright ones. */
  rotation: number;
  /** How thick outlines are where the weight is 1: the object's scale, see `sceneOf`. */
  scale: number;
  /** How the object's plane is seen. Null when it is seen as it is. */
  view: View | null;
  /**
   * How much its sides face the light, by the direction they face within the
   * plane (upright): x × `x` + y × `y` + `base`, from -1 to 1.
   */
  light: { x: number; y: number; base: number };
}

/**
 * How a plane that isn't seen as it is looks: from local coordinates to the
 * ones the object is drawn in, which the SVG transform for its position and
 * rotation turns into canvas ones.
 */
export interface View {
  flat: Projective;
  /** What one unit of depth adds to a lifted point. */
  depth: Lifted;
}

type Vec3 = readonly [number, number, number];

const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Cosine and sine of the angle between the walls and the page, 45°. */
const SLANT = Math.SQRT1_2;
/** Light from the upper left of the page: tops are bright, undersides dark. */
const PAGE_LIGHT = { x: -1 / Math.sqrt(5), y: -2 / Math.sqrt(5), base: 0 };
/** The light in a room, for the sides of what stands out from its planes. */
const ROOM_LIGHT: Record<"x" | "y", { from: Vec3; base: number }> = {
  // what stands on a floor shows its top instead of its front, so all its sides
  // are darker, the ones to the right most; under a ceiling it is the same
  y: { from: [-0.4, 0, -0.8], base: -0.5 },
  // on a side wall tops are bright and undersides dark, as on the page, and the
  // side that faces the viewer is as light as on a floor
  x: { from: [0, -0.8, -0.4], base: -0.1 },
};
/** A plane seen exactly edge-on has no width to draw on; keep this far off. */
const EDGE_ON = 0.01;

/**
 * The directions of a plane, as seen by a viewer who looks along z with y down:
 * its x and y axes, and its depth. For the page that would be x, y and z. As
 * seen, x runs to the right and y down, so nothing is mirrored. `spot` is where
 * on the page it is, from straight in front of the viewer.
 */
function axesOf(
  plane: Exclude<Plane, "page">,
  isTwoPoint: boolean,
  spot: Vec,
): [Vec3, Vec3, Vec3] {
  const s = SLANT;
  const down = spot.y >= 0 ? 1 : -1;
  const right = spot.x >= 0 ? 1 : -1;
  const axes: Record<typeof plane, [Vec3, Vec3, Vec3]> = {
    right: [
      [s, 0, s],
      [0, 1, 0],
      [-s, 0, s],
    ],
    left: [
      [s, 0, -s],
      [0, 1, 0],
      [s, 0, s],
    ],
    // further right on the page is nearer on the right wall, and further off on
    // the left one
    side: [
      [0, 0, -right],
      [0, 1, 0],
      [-right, 0, 0],
    ],
    // further down is nearer on a floor, and further off on a ceiling
    floor: isTwoPoint
      ? [
          [s, 0, s],
          [s * down, 0, -s * down],
          [0, -down, 0],
        ]
      : [
          [1, 0, 0],
          [0, 0, -down],
          [0, -down, 0],
        ],
  };
  return axes[plane];
}

/**
 * Where the viewer is: straight in front of `x` on the horizon, this far from
 * the page. With two points that is the middle, as far away as the points are to
 * either side, so that the walls meet at 90°.
 */
const eyeOf = ({ points, x, distance, left, right }: Perspective) =>
  points === 1
    ? { x, distance }
    : { x: (left + right) / 2, distance: (right - left) / 2 };

/** The wall, floor or ceiling through a spot on the page; null for the page itself. */
function planeAt(
  perspective: Perspective,
  { plane, x, y }: Pick<Placement, "plane" | "x" | "y">,
) {
  const kind = planeIn(perspective, plane);
  if (kind === "page") return null;
  const { x: middle, distance: eye } = eyeOf(perspective);
  const from = { x: x - middle, y: y - perspective.y };
  const [u, v, n] = axesOf(kind, perspective.points === 2, from);
  const spot: [number, number, number] = [from.x, from.y, eye];
  const room = roomAxis(kind);
  let distance = dot3(spot, n);
  if (Math.abs(distance) < EDGE_ON) {
    const isFacing = distance > 0 || (distance === 0 && !room);
    const kept = isFacing ? EDGE_ON : -EDGE_ON;
    const axis = room === "y" ? 1 : 0;
    spot[axis] += (kept - distance) / n[axis];
    distance = kept;
  }
  /** How a step in some direction moves a point, seen from the spot. */
  const step = (d: Vec3): Lifted => ({
    x: d[0] - (spot[0] * d[2]) / eye,
    y: d[1] - (spot[1] * d[2]) / eye,
    w: d[2] / eye,
  });
  const [a, b] = [step(u), step(v)];
  const view: Projective = [a.x, b.x, 0, a.y, b.y, 0, a.w, b.w, 1];
  return {
    kind,
    distance,
    /** Straight in front of the viewer, from the spot and within the plane. */
    foot: { x: -dot3(spot, u), y: -dot3(spot, v) },
    /** From a place on the plane (from the spot) to the page (from the spot). */
    view,
    /** The way back. */
    back: invertProjective(view),
    depth: step(n),
    light: room
      ? {
          x: dot3(u, ROOM_LIGHT[room].from),
          y: dot3(v, ROOM_LIGHT[room].from),
          base: ROOM_LIGHT[room].base,
        }
      : PAGE_LIGHT,
  };
}

/** What a unit of depth does to a point of an object that faces the viewer. */
const pageDepth = (perspective: Perspective, o: Vec): Lifted => ({
  ...scale(sub(perspective, o), 1 / perspective.distance),
  w: 1 / perspective.distance,
});

export function sceneFor(perspective: Perspective, o: Placement): Scene {
  const plane = planeAt(perspective, o);
  const angle = toRadians(o.rotation);
  const upright = compose(scaling(o.scale, o.scale), rotation(angle));
  const foot = plane?.foot ?? sub(perspective, o);
  const depth = plane?.depth ?? pageDepth(perspective, o);
  const turned = applyMat(rotation(-angle), depth);
  return {
    vanishing: applyMat(invert(upright), foot),
    distance: (plane?.distance ?? perspective.distance) / o.scale,
    rotation: angle,
    scale: o.scale,
    light: plane?.light ?? PAGE_LIGHT,
    view:
      plane || o.scale !== 1
        ? {
            flat: composeProjective(
              fromMat(rotation(-angle)),
              plane?.view ?? AS_IS,
              fromMat(upright),
            ),
            depth: {
              x: turned.x * o.scale,
              y: turned.y * o.scale,
              w: depth.w * o.scale,
            },
          }
        : null,
  };
}

/** How far towards the end of a plane something can be placed. */
const FURTHEST = 0.98;
/** The same as how many times as far off as the object that is. */
const REACH = 1 / (1 - FURTHEST);

/**
 * The place on the object's plane that is seen at `p`, measured from the
 * object's origin at the size things have there. Spots past the end of a wall
 * or floor give a place far off on it, `reach` times as far as the origin.
 */
export function planePoint(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  p: Vec,
  reach = REACH,
): Vec {
  const plane = planeAt(perspective, o);
  const seen = sub(p, o);
  if (!plane) return seen;
  const { back } = plane;
  if (lift(back, seen).w < 1 / reach) {
    // walls end to the side, floors at the horizon
    if (plane.kind === "floor") seen.y = (1 / reach - 1) / back[7];
    else seen.x = (1 / reach - 1) / back[6];
  }
  const { x, y, w } = lift(back, seen);
  return { x: x / w, y: y / w };
}

/**
 * How far off a place on the object's plane is (as `planePoint` gives it), with
 * 1 for the object's origin. Things there are seen that many times smaller.
 */
export const distanceOf = (
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  place: Vec,
): number => {
  const plane = planeAt(perspective, o);
  return plane ? lift(plane.view, place).w : 1;
};

/**
 * Tells how near what is seen at a spot is, on the plane through `o`: 1 at the
 * object's origin and 2 at half that distance. It is 0 where the plane ends, and
 * less beyond that.
 */
function nearnessOn(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
): (p: Vec) => number {
  const plane = planeAt(perspective, o);
  return (p) => (plane ? lift(plane.back, sub(p, o)).w : 1);
}

/**
 * Whether what is seen at `p` can be drawn on the plane through `o`: not beyond
 * its end, or more than `reach` times as far off, nor where it is cut off, almost
 * beside the viewer.
 */
export function isOnPlane(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  p: Vec,
  reach = 1 / MIN_WEIGHT,
): boolean {
  const near = nearnessOn(perspective, o)(p);
  return near * reach > 1 - 1e-6 && near < 1 / MIN_WEIGHT;
}

/**
 * The spot closest to `p` that is still on the plane through `o`, at most
 * `reach` times as far off: just below the horizon for a floor. With `from`, a
 * spot on the plane, it stays on the line from there to `p`.
 */
export function ontoPlane(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
  p: Vec,
  reach = REACH,
  from?: Vec,
): Vec {
  const plane = planeAt(perspective, o);
  if (!plane) return p;
  const nearness = nearnessOn(perspective, o);
  const short = 1 / reach - nearness(p);
  if (short <= 0) return p;
  const spare = from ? nearness(from) - 1 / reach : 0;
  if (from && spare > 1e-9) return lerp(from, p, spare / (spare + short));
  // straight away from where the plane ends
  const { 6: x, 7: y } = plane.back;
  return add(p, scale({ x, y }, short / (x * x + y * y)));
}

/**
 * The placement after moving within the object's plane (`by` as `planePoint`
 * measures it). Along a wall or floor that also makes it smaller or bigger.
 */
export function slide(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  by: Vec,
): Pick<Placement, "x" | "y" | "scale"> {
  const plane = planeAt(perspective, o);
  if (!plane) return { x: o.x + by.x, y: o.y + by.y, scale: o.scale };
  // It can't pass the viewer or the end of the plane: it stops where its scale
  // reaches a limit. Position and scale always belong together, or it would
  // end up on another wall or floor.
  const { view } = plane;
  const asked = lift(view, by).w;
  const weight = Math.min(
    Math.max(asked, o.scale / MAX_SCALE),
    o.scale / MIN_SCALE,
  );
  // sideways it can always go, also when its scale is at a limit
  const part =
    weight === asked || Math.abs(asked - 1) < 1e-9
      ? 1
      : Math.min(1, Math.max(0, (weight - 1) / (asked - 1)));
  const { x, y } = lift(view, scale(by, part));
  return {
    x: o.x + x / weight,
    y: o.y + y / weight,
    scale: o.scale / weight,
  };
}

/**
 * Whether it doesn't move along a plane: flat on the page, past the end of its
 * wall (the vanishing point was moved across it), or on a floor level with the
 * viewer's eyes or a wall right in front of them (the horizon or the vanishing
 * point was moved to it). There would be no way back from those.
 */
export const isMovedFreely = (
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
) => {
  const plane = planeAt(perspective, o);
  if (!plane) return true;
  return roomAxis(plane.kind)
    ? Math.abs(plane.distance) < o.scale
    : plane.distance < 0;
};

/** Whether an object can be moved to where `p` is seen, and not beyond its plane. */
export function canMoveTo(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  p: Vec,
): boolean {
  return isMovedFreely(perspective, o) || nearnessOn(perspective, o)(p) > 0;
}

/** How long a small step in each of a plane's directions is seen, per unit. */
const seenLengths = ([xx, yx, , xy, yy]: Projective): Vec => ({
  x: Math.hypot(xx, xy),
  y: Math.hypot(yx, yy),
});

/**
 * The placement after a step in one of its plane's directions. It is as long as
 * `by` as seen, or steps into the distance on a floor would hardly show. Towards
 * a vanishing point it goes no more than halfway there.
 */
export function nudge(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  by: Vec,
): Pick<Placement, "x" | "y" | "scale"> {
  const plane = planeAt(perspective, o);
  if (!plane || isMovedFreely(perspective, o))
    return { x: o.x + by.x, y: o.y + by.y, scale: o.scale };
  const along = (length: number, seen: number, away: number) => {
    const share = (length * away) / seen;
    const step = share > 0.5 ? (length * 0.5) / share : length;
    // each unit further away is seen a bit smaller than the one before
    return step / (seen - step * away);
  };
  const { x, y } = seenLengths(plane.view);
  return slide(perspective, o, {
    x: along(by.x, x, plane.view[6]),
    y: along(by.y, y, plane.view[7]),
  });
}

/**
 * Where a plane ends as it is seen: a floor at the horizon, and a wall at the
 * line straight up and down through its vanishing point. The page has no end.
 */
function endOf(perspective: Perspective, plane: Plane) {
  const kind = planeIn(perspective, plane);
  if (kind === "page") return null;
  const axis = roomAxis(kind) ?? "x";
  const isWall = kind === "left" || kind === "right";
  return {
    axis,
    at: perspective[isWall ? kind : axis],
    /** The side to be on, when either would do: walls are between the points. */
    side: kind === "right" ? -1 : 1,
  };
}

/**
 * How far `p` is from where the plane ends: below the horizon for a floor, to the
 * right of the vanishing point for a wall. Null for the page.
 */
export function offEdge(
  perspective: Perspective,
  plane: Plane,
  p: Vec,
): number | null {
  const end = endOf(perspective, plane);
  return end && p[end.axis] - end.at;
}

/**
 * Where to start something when the pointer is at `p`. At the horizon a floor
 * is seen edge-on, so there it starts at least `room` further down, or up when
 * it is on the ceiling. Within `tolerance` of the horizon `towards` decides
 * which of them it is. The same goes for a wall right above or below its
 * vanishing point.
 */
export function clearOfEdge(
  perspective: Perspective,
  plane: Plane,
  p: Vec,
  room = Math.min(40, eyeOf(perspective).distance / 20),
  towards = p,
  tolerance = 0,
): Vec {
  const { x, y } = p;
  const end = endOf(perspective, plane);
  if (!end) return { x, y };
  const { axis, at: edge } = end;
  const off = p[axis] - edge;
  const side =
    Math.sign(Math.abs(off) > tolerance ? off : towards[axis] - edge) ||
    end.side;
  return { x, y, [axis]: edge + side * Math.max(room, side * off) };
}

/**
 * The placement after dragging the object by a spot seen at `from` to `to`,
 * along its plane; `straight` keeps to one of the plane's two directions.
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
    // the direction it is seen to go most: near the horizon a few pixels are a
    // long way into the distance
    const plane = isFree ? null : planeAt(perspective, o);
    const seen = plane ? seenLengths(plane.view) : { x: 1, y: 1 };
    if (Math.abs(by.x) * seen.x > Math.abs(by.y) * seen.y) by.y = 0;
    else by.x = 0;
  }
  return isFree
    ? { x: o.x + by.x, y: o.y + by.y, scale: o.scale }
    : slide(perspective, o, by);
}

/** How many times as far off as its nearest point a drawing can reach. */
export const DRAWN_REACH = 500;
/** The furthest from its object's origin that a point can be and still be saved. */
export const MAX_COORDINATE = 1e6;

/** The one of some points on the canvas that is nearest on a plane. */
export function nearestOn(
  perspective: Perspective,
  plane: Plane,
  points: Vec[],
): Vec {
  const o = { plane, ...points[0] };
  const near = points.map(nearnessOn(perspective, o));
  return points[near.indexOf(Math.max(...near))];
}

/**
 * How many times as far off as `o` something can be drawn on its plane: for a
 * floor that is one unit below the horizon.
 */
export function reachFrom(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
): number {
  const { 6: x = 0, 7: y = 0 } = planeAt(perspective, o)?.back ?? [];
  return Math.min(DRAWN_REACH, Math.max(1, 1 / Math.hypot(x, y)));
}

/** The same for the points of a path that is there already. */
export const pointReach = (
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y">,
) => Math.max(REACH, reachFrom(perspective, o));

/** Whether points on the canvas can all be on one floor, ceiling or wall. */
export function areOnPlane(
  perspective: Perspective,
  plane: Plane,
  points: Vec[],
): boolean {
  if (!points.length) return true;
  const o = { plane, ...nearestOn(perspective, plane, points) };
  const nearness = nearnessOn(perspective, o);
  return points.every((p) => nearness(p) > 1e-6);
}

/**
 * Puts what is drawn point by point on the canvas on a plane, and gives its
 * points in the object's own coordinates. Its origin is in the middle of what is
 * seen, where its sizes are those of the page: just like something that was drawn
 * on the page and moved to the plane later.
 */
export function placeOn(
  perspective: Perspective,
  plane: Plane,
  points: Vec[],
): Pick<Placement, "x" | "y" | "scale"> & { points: Vec[] } {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const middle = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
  const at = planeAt(perspective, { plane, ...middle });
  const places = points.map((p) => {
    const { x, y, w } = lift(at?.back ?? AS_IS, sub(p, middle));
    return { x: x / w, y: y / w };
  });
  const extent = Math.max(...places.map(({ x, y }) => Math.hypot(x, y)));
  const size = Math.max(1, extent / MAX_COORDINATE);
  return {
    ...middle,
    scale: size,
    points: places.map((p) => scale(p, 1 / size)),
  };
}

/** 200 and not 200.00000000000003 */
const withoutNoise = ({
  x,
  y,
  scale,
}: Pick<Placement, "x" | "y" | "scale">) => {
  const clean = (n: number) => Math.round(n * 1e6) / 1e6;
  return { x: clean(x), y: clean(y), scale };
};

/** A line on the canvas: all points where a·x + b·y + c is 0. */
export type Line = readonly [a: number, b: number, c: number];

/** The line through two points as they are seen, or from one in a direction. */
export const lineThrough = (p: Lifted, q: Lifted): Line => [
  p.y * q.w - p.w * q.y,
  p.w * q.x - p.x * q.w,
  p.x * q.y - p.y * q.x,
];

const fromLine = ([a, b, c]: Line, { x, y, w }: Lifted) =>
  a * x + b * y + c * w;

/** A point of an object, `p` at some depth, that should be seen on a line. */
export interface Target {
  p: Vec;
  depth: number;
  line: Line;
}

/** Where a local point at some depth is seen on the canvas, with its weight. */
export function liftedOf(perspective: Perspective, o: Placement) {
  const plane = planeAt(perspective, o);
  const view = plane?.view ?? AS_IS;
  const step = plane?.depth ?? pageDepth(perspective, o);
  const turn = compose(
    rotation(toRadians(o.rotation)),
    scaling(o.scale, o.scale),
  );
  return (p: Vec, depth: number): Lifted => {
    const { x, y, w } = lift(view, applyMat(turn, p));
    const far = depth * o.scale;
    const weight = w + far * step.w;
    return {
      x: x + far * step.x + o.x * weight,
      y: y + far * step.y + o.y * weight,
      w: weight,
    };
  };
}

/**
 * The placement after moving the object along its plane until two of its points
 * are each seen on a line. Null when there is no such place on the plane. It
 * doesn't go past the limits for its scale, so they can end up short.
 */
export function slideOnto(
  perspective: Perspective,
  o: Placement,
  targets: readonly [Target, Target],
): Pick<Placement, "x" | "y" | "scale"> | null {
  const plane = planeAt(perspective, o);
  if (plane && isMovedFreely(perspective, o)) return null;
  const lifted = liftedOf(perspective, o);
  // a step along the plane moves all points by the same, before they are seen
  const [a, b, , d, e, , g, h] = plane?.view ?? AS_IS;
  const right = { x: a + o.x * g, y: d + o.y * g, w: g };
  const down = { x: b + o.x * h, y: e + o.y * h, w: h };
  const [first, second] = targets.map(({ p, depth, line }) => {
    const from = lifted(p, depth);
    return {
      from,
      off: -fromLine(line, from),
      slope: { x: fromLine(line, right), y: fromLine(line, down) },
    };
  });
  const across = cross(first.slope, second.slope);
  const lengths = [first, second].map(({ slope }) =>
    Math.hypot(slope.x, slope.y),
  );
  // moving along one line it stays on the other as well, or never gets there
  if (!(Math.abs(across) > 1e-9 * lengths[0] * lengths[1])) return null;
  const by = scale(
    {
      x: first.off * second.slope.y - second.off * first.slope.y,
      y: second.off * first.slope.x - first.off * second.slope.x,
    },
    1 / across,
  );
  // the same line of sight also goes on behind the viewer
  const isInFront = [first, second].every(
    ({ from }) => from.w + by.x * right.w + by.y * down.w > 0,
  );
  return isInFront ? withoutNoise(slide(perspective, o, by)) : null;
}

/** `slideOnto`, until one point is seen at `to`. */
export const bringTo = (
  perspective: Perspective,
  o: Placement,
  p: Vec,
  depth: number,
  to: Vec,
) =>
  slideOnto(perspective, o, [
    { p, depth, line: [1, 0, -to.x] },
    { p, depth, line: [0, 1, -to.y] },
  ]);

/** The placement after moving the origin to where `p` is seen. */
export function moveTo(
  perspective: Perspective,
  o: Pick<Placement, "plane" | "x" | "y" | "scale">,
  p: Vec,
): Pick<Placement, "x" | "y" | "scale"> {
  return withoutNoise(drag(perspective, o, o, p));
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
  /** The line a local point follows on the canvas when it gets depth. */
  depthLine(p: Vec): DepthLine;
}

export function poseOf(
  perspective: Perspective,
  o: Placement,
  reach = REACH,
): Pose {
  const scene = sceneFor(perspective, o);
  const { view } = scene;
  const matrix = compose(translation(o.x, o.y), rotation(scene.rotation));
  const upright = compose(scaling(o.scale, o.scale), rotation(scene.rotation));
  const fromUpright = invert(upright);
  const lifted = (p: Vec): Lifted =>
    view ? lift(view.flat, p) : { ...p, w: 1 };
  const toDrawn = (p: Vec) => (view ? seenAt(lifted(p)) : p);
  const weight = (p: Vec) => Math.max(MIN_WEIGHT, lifted(p).w);
  const step: Lifted = view?.depth ?? {
    x: scene.vanishing.x / scene.distance,
    y: scene.vanishing.y / scene.distance,
    w: 1 / scene.distance,
  };
  return {
    scene,
    toDrawn,
    toCanvas: (p) => applyMat(matrix, toDrawn(p)),
    toLocal: (p) => applyMat(fromUpright, planePoint(perspective, o, p, reach)),
    scaleAt: (p) => o.scale / weight(p),
    depthLine: (p) => {
      const at = toDrawn(p);
      const w = weight(p);
      const by = {
        x: (step.x - at.x * step.w) / w,
        y: (step.y - at.y * step.w) / w,
      };
      const speed = Math.hypot(by.x, by.y);
      return {
        from: applyMat(matrix, at),
        dir: applyMat(rotation(scene.rotation), scale(by, 1 / (speed || 1))),
        speed,
        rate: step.w / w,
      };
    },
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

// ---- snapping -------------------------------------------------------------

/** An endless line through `from`; `dir` has length 1. */
export interface GuideLine {
  from: Vec;
  dir: Vec;
}

/**
 * The lines through a point that edges in this perspective can follow: all of
 * them on the page, and otherwise the two directions of the plane.
 */
function guidesThrough(
  perspective: Perspective,
  from: Vec,
  on: Plane,
): GuideLine[] {
  const plane = planeIn(perspective, on);
  const guides: GuideLine[] = [];
  // first, so that it wins from an exact diagonal
  if (perspective.points === 1 && plane !== "side")
    guides.push({ from, dir: { x: 1, y: 0 } });
  if (plane !== "floor") guides.push({ from, dir: { x: 0, y: 1 } });
  for (const point of vanishingPoints(perspective)) {
    const isOther = point.id === (plane === "left" ? "right" : "left");
    if (isOther && (plane === "left" || plane === "right")) continue;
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
  /** What is drawn on: a wall or floor has only two directions. */
  plane?: Plane;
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
  { from, align = [], tolerance, force = false, plane = "page" }: SnapOptions,
): { point: Vec; guides: GuideLine[] } | null {
  const lines = from.flatMap((a) => guidesThrough(perspective, a, plane));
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
    ...align.flatMap((q) => guidesThrough(perspective, q, plane)),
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

/** The line a point follows on the canvas when it gets depth. */
export interface DepthLine {
  /** Where it is without depth, and which way it goes. */
  from: Vec;
  dir: Vec;
  /** How far it goes for the first bit of depth, per unit. */
  speed: number;
  /**
   * How fast it slows down: 1 / rate is the depth that makes it half as big.
   * It is 0 for a line that doesn't run to a vanishing point.
   */
  rate: number;
}

/** How far along the line something is at a depth. */
const offsetFor = ({ speed, rate }: DepthLine, depth: number) =>
  (depth * speed) / (1 + Math.max(NEAREST, depth * rate));

/** The depth of something that far along the line. */
export const depthAt = ({ speed, rate }: DepthLine, offset: number) =>
  offset / (speed - offset * rate);

/** How far it is to the vanishing point. */
const lengthOf = ({ speed, rate }: DepthLine) =>
  rate > 0 ? speed / rate : Infinity;

/** How far along the line `p` is, or the spot on the line next to it. */
export const offsetTo = ({ from, dir }: DepthLine, p: Vec) =>
  dot(dir, sub(p, from));

/** The last bit before the vanishing point is out of reach: depth is endless there. */
export const furthestOffset = (line: DepthLine) => lengthOf(line) * FURTHEST;

export interface DepthHandle {
  line: DepthLine;
  /** The corner at the depth it has now, and how far along the line that is. */
  back: Vec;
  offset: number;
  at: Vec;
  /** The vanishing point, if the line runs to one. */
  to: Vec | null;
}

/**
 * Where on the canvas to put the handle that sets a depth: it slides along the
 * line that a corner of the shape's box (in local coordinates) follows. `px` is
 * the size of a screen pixel. `rank` picks another corner than the best one, to
 * keep two handles apart. `seenAs` is for a shape that keeps its looks when it
 * moves to the plane of `pose`. Null when the shape sits on the vanishing point.
 */
export function depthHandle(
  box: BBox,
  pose: Pose,
  depth: number,
  px: number,
  rank = 0,
  seenAs: Pose = pose,
): DepthHandle | null {
  const lines = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ]
    .map((p) => (seenAs === pose ? p : pose.toLocal(seenAs.toCanvas(p))))
    .map(pose.depthLine);
  /** How far it still is to the end, or to one when there is none. */
  const left = (line: DepthLine) =>
    line.rate > 0 ? lengthOf(line) : -dot(line.dir, line.from);
  lines.sort((a, b) => left(a) - left(b));
  // the nearest corner's back edge is the one in view, but a corner almost at
  // the vanishing point leaves no room to drag
  const isRoomy = (line: DepthLine) => lengthOf(line) > 60 * px;
  const roomy = lines.filter(isRoomy);
  const tight = lines.filter((line) => !isRoomy(line)).reverse();
  const line = [...roomy, ...tight][rank % 4];
  const offset = offsetFor(line, depth);
  const length = lengthOf(line);
  if (!(length - offset > 1e-6)) return null;
  const along = (d: number) => add(line.from, scale(line.dir, d));
  return {
    line,
    offset,
    back: along(offset),
    // kept clear of the resize handle at the corner
    at: along(offset + Math.min(24 * px, (length - offset) / 2)),
    to: length < Infinity ? along(length) : null,
  };
}
