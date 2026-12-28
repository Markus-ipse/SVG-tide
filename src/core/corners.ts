import { SceneObject } from "./document";
import { evaluateStack } from "./evaluate";
import { Geometry, Segment, Subpath, explicitSegments } from "./geometry";
import { Perspective, Scene, sceneFor } from "./perspective";
import { drawnPoint, projectGeometry } from "./project";
import {
  Vec,
  add,
  applyMat,
  distance,
  dot,
  rotation,
  sub,
  toRadians,
} from "./vec";

/*
 * The corners of what is drawn, for new lines to start and end exactly there.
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

/**
 * The corners that a shape has by itself and that are drawn, at its front and
 * its back. A right angle on a floor can look almost straight, so what is drawn
 * doesn't tell that there is a corner.
 */
function cornersInPlace(flat: Geometry, drawn: Geometry, scene: Scene): Vec[] {
  // two numbers in one: on the canvas and far around it all of them differ
  const spot = (x: number, y: number) =>
    Math.round(x * 1000) * 2 ** 26 + Math.round(y * 1000);
  const spots = new Set<number>();
  for (const { start, segments } of drawn.flat()) {
    spots.add(spot(start.x, start.y));
    for (const { to } of segments) spots.add(spot(to.x, to.y));
  }
  // not hidden behind the front; right between two spots it can be either one
  const isDrawn = ({ x, y }: Vec) =>
    [-1e-5, 1e-5].some((dx) =>
      [-1e-5, 1e-5].some((dy) => spots.has(spot(x + dx, y + dy))),
    );
  return flat.flatMap((piece) => {
    const { near, far } = piece[0]?.depth ?? { near: 0, far: 0 };
    const corners = piece.flatMap(cornersOf);
    return (near === far ? [near] : [near, far]).flatMap((depth) =>
      corners.map((p) => drawnPoint(scene, p, depth)).filter(isDrawn),
    );
  });
}

const known = new WeakMap<
  SceneObject,
  { perspective: Perspective; corners: Vec[] }
>();

/**
 * The corners of an object as it is seen on the canvas, also those of its sides
 * and copies. Remembered, because it is asked for at every move of the pointer.
 */
export function seenCorners(o: SceneObject, perspective: Perspective): Vec[] {
  const found = known.get(o);
  if (found?.perspective === perspective) return found.corners;
  const scene = sceneFor(perspective, o);
  const flat = evaluateStack(o.shape, o.modifiers);
  const drawn = projectGeometry(flat, scene);
  const turn = rotation(toRadians(o.rotation));
  const corners = [
    ...(drawn === flat ? [] : cornersInPlace(flat, drawn, scene)),
    ...drawn.flat().flatMap(cornersOf),
  ].map((p) => add(o, applyMat(turn, p)));
  known.set(o, { perspective, corners });
  return corners;
}

/**
 * The corner of a visible object closest to `p`, or null when none is within
 * `reach`. Letters are left out: there a corner is always near. So are corners
 * at one of `taken`, where a line to it would have no length.
 */
export function nearestCorner(
  objects: SceneObject[],
  perspective: Perspective,
  p: Vec,
  reach: number,
  taken: Vec[] = [],
): Vec | null {
  let nearest: Vec | null = null;
  for (const o of objects) {
    if (!o.visible || o.shape.kind === "text") continue;
    for (const corner of seenCorners(o, perspective)) {
      const d = distance(corner, p);
      if (d > reach || taken.some((q) => distance(corner, q) < 1e-6)) continue;
      reach = d;
      nearest = corner;
    }
  }
  return nearest;
}
