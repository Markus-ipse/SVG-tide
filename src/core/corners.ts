import { SceneObject } from "./document";
import { evaluateStack, stackOf } from "./evaluate";
import { cornersOf as cornersOfBox } from "./group";
import {
  BBox,
  Geometry,
  Piece,
  Segment,
  Subpath,
  explicitSegments,
} from "./geometry";
import {
  Perspective,
  Placement,
  Scene,
  bringTo,
  sceneFor,
} from "./perspective";
import { drawnPoint, projectGeometry } from "./project";
import { remember } from "./remember";
import { shapeBounds } from "./shapes";
import { Vec, add, applyMat, distance, dot, rotation, sub } from "./vec";

/*
 * The corners of what is drawn, for new lines to start and end exactly there,
 * and for objects to be moved against each other.
 */

const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180);

/** Outlines that turn less than this run on smoothly. */
const SMOOTH = cosine(20);
/**
 * Between two edges of the base shape it is a corner sooner, as long as these are
 * still in one piece: a modifier like Wave makes them of short straight lines.
 */
const SMOOTH_JOIN = cosine(2);

/** Which way an outline goes at the start and the end of a segment. */
function directions(from: Vec, seg: Segment): [Vec, Vec] {
  const points = [from, ...(seg.type === "C" ? [seg.c1, seg.c2] : []), seg.to];
  // a control point can be on top of the end it belongs to
  const next = points.find((p) => distance(from, p) > 1e-6) ?? seg.to;
  const last =
    [...points].reverse().find((p) => distance(seg.to, p) > 1e-6) ?? from;
  return [sub(next, from), sub(seg.to, last)];
}

/** Where an outline has a corner or an end. */
function cornersOf(outline: Subpath): Vec[] {
  const { edges = [] } = outline;
  const pieces = new Map<number | undefined, number>();
  for (const edge of edges) pieces.set(edge, (pieces.get(edge) ?? 0) + 1);
  const isWhole = (edge?: number) => pieces.get(edge) === 1;
  let from = outline.start;
  const parts: { from: Vec; to: Vec; start: Vec; end: Vec; edge?: number }[] =
    [];
  explicitSegments(outline).forEach((seg, i) => {
    const [start, end] = directions(from, seg);
    // without any length it has no direction either
    if (Math.hypot(start.x, start.y) > 0)
      parts.push({ from, to: seg.to, start, end, edge: edges[i] });
    from = seg.to;
  });
  return parts.flatMap(({ from, start, to, edge }, i) => {
    const before = i > 0 || outline.closed ? parts.at(i - 1) : undefined;
    const isSmooth =
      before &&
      dot(before.end, start) >
        (isWhole(before.edge) && isWhole(edge) ? SMOOTH_JOIN : SMOOTH) *
          Math.hypot(before.end.x, before.end.y) *
          Math.hypot(start.x, start.y);
    const isLast = !outline.closed && i === parts.length - 1;
    return [...(isSmooth ? [] : [from]), ...(isLast ? [to] : [])];
  });
}

/** A corner in the object's own coordinates, before it is seen. */
export interface Corner {
  p: Vec;
  depth: number;
  /** What it is a corner of; none for a box, which is always shown whole. */
  piece?: Piece;
}

/** A straight edge as it is seen on the canvas. */
export type Edge = readonly [Vec, Vec];

/**
 * The corners that a shape has by itself, at its front and its back. A right
 * angle on a floor can look almost straight, so what is drawn doesn't tell that
 * there is a corner.
 */
export const cornersWithin = remember((flat: Geometry): Corner[] =>
  flat.flatMap((piece) => {
    const { near, far } = piece[0]?.depth ?? { near: 0, far: 0 };
    const corners = piece.flatMap(cornersOf);
    return (near === far ? [near] : [near, far]).flatMap((depth) =>
      corners.map((p) => ({ p, depth, piece })),
    );
  }),
);

/** Tells whether something is drawn at a point, and not hidden by the front. */
export function isDrawnIn(drawn: Geometry): (p: Vec) => boolean {
  // two numbers in one: on the canvas and far around it all of them differ
  const spot = (x: number, y: number) =>
    Math.round(x * 1000) * 2 ** 26 + Math.round(y * 1000);
  const spots = new Set<number>();
  for (const { start, segments } of drawn.flat()) {
    spots.add(spot(start.x, start.y));
    for (const { to } of segments) spots.add(spot(to.x, to.y));
  }
  // right between two spots it can be either one
  return ({ x, y }) =>
    [-1e-5, 1e-5].some((dx) =>
      [-1e-5, 1e-5].some((dy) => spots.has(spot(x + dx, y + dy))),
    );
}

/** From an object's own coordinates to the canvas. */
export function seenFrom(scene: Scene, o: Vec): (corner: Corner) => Vec {
  const turn = rotation(scene.rotation);
  return ({ p, depth }) => add(o, applyMat(turn, drawnPoint(scene, p, depth)));
}

/** The straight parts of an outline, except for ones without any length. */
export function edgesOf(outline: Subpath): Edge[] {
  let from = outline.start;
  return explicitSegments(outline).flatMap((seg) => {
    const edge: Edge = [from, seg.to];
    from = seg.to;
    return seg.type === "L" && distance(...edge) > 1e-6 ? [edge] : [];
  });
}

interface Seen {
  perspective: Perspective;
  corners: Vec[];
  edges: Edge[];
  /** Around all of them. */
  box: BBox;
}

function boxAround(points: Vec[]): BBox {
  const box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const { x, y } of points) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

const known = new WeakMap<SceneObject, Seen>();

/**
 * The corners and straight edges of an object as it is seen on the canvas, also
 * those of its sides and copies. Remembered, because they are asked for at every
 * move of the pointer.
 */
function seenOf(o: SceneObject, perspective: Perspective): Seen {
  const found = known.get(o);
  if (found?.perspective === perspective) return found;
  const scene = sceneFor(perspective, o);
  const flat = evaluateStack(o.shape, o.modifiers);
  const drawn = projectGeometry(flat, scene);
  const inPlace =
    drawn === flat
      ? []
      : cornersWithin(flat)
          .map(({ p, depth }) => drawnPoint(scene, p, depth))
          .filter(isDrawnIn(drawn));
  const turn = rotation(scene.rotation);
  const toCanvas = (p: Vec) => add(o, applyMat(turn, p));
  const outlines = drawn.flat();
  const corners = [...inPlace, ...outlines.flatMap(cornersOf)].map(toCanvas);
  const edges = outlines
    .flatMap(edgesOf)
    .map(([a, b]): Edge => [toCanvas(a), toCanvas(b)]);
  const box = boxAround([...corners, ...edges.flat()]);
  const seen = { perspective, corners, edges, box };
  known.set(o, seen);
  return seen;
}

export const seenCorners = (o: SceneObject, perspective: Perspective) =>
  seenOf(o, perspective).corners;

export const seenEdges = (o: SceneObject, perspective: Perspective) =>
  seenOf(o, perspective).edges;

/** Whether others snap to its corners. In letters there is always one near. */
export const hasCorners = (o: SceneObject) =>
  o.visible && o.shape.kind !== "text";

/** The objects that could catch one of the points, to leave out all others. */
export function nearby(
  objects: SceneObject[],
  perspective: Perspective,
  points: Vec[],
  reach: number,
): SceneObject[] {
  const near = boxAround(points);
  return objects.filter((o) => {
    if (!hasCorners(o)) return false;
    const { box } = seenOf(o, perspective);
    return (
      box.minX <= near.maxX + reach &&
      box.maxX >= near.minX - reach &&
      box.minY <= near.maxY + reach &&
      box.maxY >= near.minY - reach
    );
  });
}

/**
 * The corner of a visible object closest to `p`, or null when none is within
 * `reach`. Left out are the ones that don't fit, like where a line to it would
 * have no length.
 */
export function nearestCorner(
  objects: SceneObject[],
  perspective: Perspective,
  p: Vec,
  reach: number,
  fits: (corner: Vec) => boolean = () => true,
): Vec | null {
  let nearest: Vec | null = null;
  for (const o of nearby(objects, perspective, [p], reach)) {
    for (const corner of seenCorners(o, perspective)) {
      const d = distance(corner, p);
      if (d > reach || !fits(corner)) continue;
      reach = d;
      nearest = corner;
    }
  }
  return nearest;
}

/** The corners that an object is placed by: its own, or else those of its box. */
export function cornersToMove(o: SceneObject): Corner[] {
  if (!hasCorners(o)) return [];
  const corners = cornersWithin(stackOf(o.shape)(o.modifiers));
  if (corners.length) return corners;
  return cornersOfBox(shapeBounds(o.shape)).map((p) => ({ p, depth: 0 }));
}

interface Pair<T> {
  from: T;
  to: Vec;
  off: number;
}

/** Among lots of corners it is enough to try the closest ones. */
export const MAX_PAIRS = 100;
/** So close together that it hardly matters which one it is. */
const MAX_IN_SQUARE = 100;

/**
 * Pairs of points, one from each list, that are at most `reach` apart, the
 * closest first.
 */
function closestPairs<T extends { at: Vec }>(
  points: T[],
  others: Vec[],
  reach: number,
): Pair<T>[] {
  // looked up by square, because both lists can be very long
  const size = 2 * reach;
  const square = (x: number, y: number) =>
    Math.round(x) * 2 ** 26 + Math.round(y);
  const squares = new Map<number, T[]>();
  for (const point of points) {
    const key = square(point.at.x / size, point.at.y / size);
    const found = squares.get(key);
    if (!found) squares.set(key, [point]);
    else if (found.length < MAX_IN_SQUARE) found.push(point);
  }
  const pairs: Pair<T>[] = [];
  const keepClosest = () => {
    pairs.sort((a, b) => a.off - b.off);
    if (pairs.length < MAX_PAIRS) return;
    pairs.length = MAX_PAIRS;
    reach = pairs[MAX_PAIRS - 1].off;
  };
  for (const to of others)
    for (const dx of [-0.5, 0.5])
      for (const dy of [-0.5, 0.5]) {
        const key = square(to.x / size + dx, to.y / size + dy);
        for (const from of squares.get(key) ?? []) {
          const [x, y] = [from.at.x - to.x, from.at.y - to.y];
          // quicker than `distance`, which counts with millions of them
          const off = Math.sqrt(x * x + y * y);
          if (off > reach) continue;
          pairs.push({ from, to, off });
          if (pairs.length >= 2 * MAX_PAIRS) keepClosest();
        }
      }
  keepClosest();
  return pairs;
}

/**
 * Where `o` goes when one of its corners is near a corner of another object, so
 * that they are seen in the same spot, or null when none are within `reach`. It
 * moves along its own plane, and its local point `held`, which is under the
 * pointer, doesn't move further than that either.
 */
export function moveToCorner(
  objects: SceneObject[],
  perspective: Perspective,
  o: SceneObject,
  held: Vec,
  reach: number,
): { to: Pick<Placement, "x" | "y" | "scale">; corner: Vec } | null {
  const grip: Corner = { p: held, depth: 0 };
  const seen = seenFrom(sceneFor(perspective, o), o);
  const own = cornersToMove(o).map((corner) => ({ corner, at: seen(corner) }));
  const ends = own.map(({ at }) => at);
  const pairs = closestPairs(
    own,
    nearby(objects, perspective, ends, reach).flatMap((it) =>
      seenCorners(it, perspective),
    ),
    reach,
  );
  for (const { from, to: corner } of pairs) {
    const { p, depth, piece } = from.corner;
    const to = bringTo(perspective, o, p, depth, corner);
    if (!to) continue;
    const next = { ...o, ...to };
    const scene = sceneFor(perspective, next);
    const nowSeen = seenFrom(scene, next);
    if (
      distance(nowSeen(from.corner), corner) < 1e-3 &&
      distance(nowSeen(grip), seen(grip)) <= reach &&
      (!piece ||
        isDrawnIn(projectGeometry([piece], scene))(drawnPoint(scene, p, depth)))
    )
      return { to, corner };
  }
  return null;
}
