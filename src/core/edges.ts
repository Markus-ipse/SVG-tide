import {
  Corner,
  Edge,
  MAX_PAIRS,
  cornersToMove,
  cornersWithin,
  edgesOf,
  hasCorners,
  isDrawnIn,
  moveToCorner,
  nearby,
  seenCorners,
  seenEdges,
  seenFrom,
} from "./corners";
import { SceneObject } from "./document";
import { stackOf } from "./evaluate";
import { Geometry, Piece, polyline } from "./geometry";
import { cornersOf } from "./group";
import {
  GuideLine,
  Line,
  Perspective,
  Placement,
  Target,
  bringTo,
  liftedOf,
  lineThrough,
  planeIn,
  sceneFor,
  slideOnto,
} from "./perspective";
import { drawnPoint, projectGeometry } from "./project";
import { Lifted, MIN_WEIGHT } from "./projective";
import { remember } from "./remember";
import { shapeBounds } from "./shapes";
import {
  Vec,
  add,
  applyMat,
  cross,
  distance,
  dot,
  lerp,
  rotation,
  scale,
  sub,
} from "./vec";

/*
 * Snapping to straight edges, for where no corner is near.
 */

/** What something has snapped to: a corner, or a spot on an edge. */
export interface Mark {
  at: Vec;
  edge?: Edge;
}

/** Edges are everywhere, so they catch from less far than corners. */
const EDGE_REACH = 5 / 8;

/** How close something has to be to be seen in the same spot. */
const SAME = 1e-3;

/** The spot on an edge closest to `p`. */
function closestOn([a, b]: Edge, p: Vec): Vec {
  const along = sub(b, a);
  const t = dot(sub(p, a), along) / dot(along, along);
  return lerp(a, b, Math.min(1, Math.max(0, t)));
}

const isOn = (edge: Edge, p: Vec) => distance(closestOn(edge, p), p) < SAME;

/**
 * Where an edge crosses a line; null when it ends before that, or almost runs
 * along it.
 */
function crossing(edge: Edge, { from, dir }: GuideLine): Vec | null {
  const [a, b] = edge;
  const along = sub(b, a);
  const slope = cross(along, dir);
  if (Math.abs(slope) < 0.02 * distance(a, b)) return null;
  const t = cross(sub(from, a), dir) / slope;
  return t >= 0 && t <= 1 ? add(a, scale(along, t)) : null;
}

const lineOf = ([a, b]: Edge): GuideLine => ({
  from: a,
  dir: scale(sub(b, a), 1 / distance(a, b)),
});

interface Contact<T, E> {
  point: T;
  edge: E;
  /** The spot on the edge. */
  to: Vec;
  off: number;
}

/** So many points and edges that looking at more of them would take too long. */
const MAX_CHECKS = 2e6;

/** Which points are at most `reach` from which edges, the closest first. */
function contacts<T extends { at: Vec }, E extends { seen: Edge }>(
  points: T[],
  edges: E[],
  reach: number,
): Contact<T, E>[] {
  const sorted = [...points].sort((a, b) => a.at.x - b.at.x);
  const firstFrom = (x: number) => {
    let [low, high] = [0, sorted.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle].at.x < x) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const found: Contact<T, E>[] = [];
  const keepClosest = () => {
    found.sort((a, b) => a.off - b.off);
    if (found.length < MAX_PAIRS) return;
    found.length = MAX_PAIRS;
    reach = found[MAX_PAIRS - 1].off;
  };
  let checks = 0;
  for (const edge of edges) {
    const [a, b] = edge.seen;
    const right = Math.max(a.x, b.x) + reach;
    const top = Math.min(a.y, b.y) - reach;
    const bottom = Math.max(a.y, b.y) + reach;
    let i = firstFrom(Math.min(a.x, b.x) - reach);
    for (; i < sorted.length && sorted[i].at.x <= right; i++) {
      if (++checks > MAX_CHECKS) break;
      const { at } = sorted[i];
      if (at.y < top || at.y > bottom) continue;
      const to = closestOn(edge.seen, at);
      const off = distance(to, at);
      if (off > reach) continue;
      found.push({ point: sorted[i], edge, to, off });
      if (found.length >= 2 * MAX_PAIRS) keepClosest();
    }
  }
  keepClosest();
  return found;
}

const edgesOfOthers = (objects: SceneObject[], perspective: Perspective) =>
  objects.flatMap((o) => seenEdges(o, perspective)).map((seen) => ({ seen }));

/** On whole units along an edge that is horizontal or vertical. */
function tidy(p: Vec, { dir }: GuideLine): Vec {
  if (Math.abs(dir.y) < 1e-9) return { x: Math.round(p.x), y: p.y };
  if (Math.abs(dir.x) < 1e-9) return { x: p.x, y: Math.round(p.y) };
  return p;
}

export interface EdgeOptions {
  /** A line through `p` that it has to stay on, so it lands where they cross. */
  along?: GuideLine;
  fits?: (at: Vec) => boolean;
}

/**
 * Where a point lands on the edge of a visible object, or null when none is
 * within reach. When it is also close to another edge it lands where they cross.
 */
export function landOnEdge(
  objects: SceneObject[],
  perspective: Perspective,
  p: Vec,
  reach: number,
  { along, fits = () => true }: EdgeOptions = {},
): { at: Vec; marks: Mark[] } | null {
  reach *= EDGE_REACH;
  const near = contacts(
    [{ at: p }],
    edgesOfOthers(nearby(objects, perspective, [p], reach), perspective),
    reach,
  );
  /** The closest of the crossings with a line that is within reach. */
  const crossed = (line: GuideLine, first?: Edge) =>
    near
      .flatMap(({ edge: { seen: edge } }) => {
        const at = crossing(edge, line);
        if (!at || distance(at, p) > reach || !fits(at)) return [];
        // where an outline runs on smoothly two edges don't cross
        const isJoint = [first, edge].every((it) =>
          it?.some((end) => distance(end, at) < SAME),
        );
        return !first || (isOn(first, at) && !isJoint) ? [{ at, edge }] : [];
      })
      .sort((a, b) => distance(a.at, p) - distance(b.at, p))
      .at(0);
  if (along) {
    const mark = crossed(along);
    return mark ? { at: mark.at, marks: [mark] } : null;
  }
  for (const { edge, to } of near) {
    const line = lineOf(edge.seen);
    const second = crossed(line, edge.seen);
    if (second)
      return { at: second.at, marks: [{ ...second, edge: edge.seen }, second] };
    const whole = tidy(to, line);
    const at = isOn(edge.seen, whole) ? whole : to;
    if (fits(at)) return { at, marks: [{ at, edge: edge.seen }] };
  }
  return null;
}

/** How far a point on the canvas is from an endless line. */
const distanceTo = ([a, b, c]: Line, { x, y }: Vec) =>
  Math.abs(a * x + b * y + c) / Math.hypot(a, b);

/** A straight edge in the object's own coordinates, before it is seen. */
type OwnEdge = readonly [Corner, Corner];

/** The straight edges of a shape: at its front, at its back and in between. */
const edgesWithin = remember((flat: Geometry): OwnEdge[] => [
  ...flat.flatMap((piece) => {
    const { near, far } = piece[0]?.depth ?? { near: 0, far: 0 };
    const edges = piece.flatMap(edgesOf);
    return (near === far ? [near] : [near, far]).flatMap((depth) =>
      edges.map(
        ([a, b]): OwnEdge => [
          { p: a, depth, piece },
          { p: b, depth, piece },
        ],
      ),
    );
  }),
  ...cornersWithin(flat).flatMap((corner): OwnEdge[] => {
    const { near, far } = corner.piece?.[0]?.depth ?? { near: 0, far: 0 };
    return corner.depth === near && near !== far
      ? [[corner, { ...corner, depth: far }]]
      : [];
  }),
]);

/** The edges that an object is placed by: its own, or else those of its box. */
function edgesToMove(o: SceneObject): OwnEdge[] {
  if (!hasCorners(o)) return [];
  const flat = stackOf(o.shape)(o.modifiers);
  if (cornersWithin(flat).length) return edgesWithin(flat);
  const box = polyline(cornersOf(shapeBounds(o.shape)), true);
  return edgesOf(box).map(
    ([a, b]): OwnEdge => [
      { p: a, depth: 0 },
      { p: b, depth: 0 },
    ],
  );
}

/** The part of an edge that isn't beside or behind the viewer. */
function inFront([a, b]: OwnEdge, [from, to]: Lifted[]): OwnEdge | null {
  if (Math.max(from.w, to.w) <= MIN_WEIGHT) return null;
  const at = (MIN_WEIGHT - from.w) / (to.w - from.w);
  return [
    from.w < MIN_WEIGHT ? between(a, b, at) : a,
    to.w < MIN_WEIGHT ? between(a, b, at) : b,
  ];
}

const between = (a: Corner, b: Corner, t: number): Corner => ({
  ...a,
  p: lerp(a.p, b.p, t),
  depth: a.depth + (b.depth - a.depth) * t,
});

/** An object as it is seen at some place. */
interface Look {
  seen(corner: Corner): Vec;
  isDrawn(corner: Corner): boolean;
  /** The straight edges that are drawn of one of its pieces. */
  edges(piece: Piece): Edge[];
}

function lookOf(perspective: Perspective, o: SceneObject): Look {
  const scene = sceneFor(perspective, o);
  const turn = rotation(scene.rotation);
  const toCanvas = (p: Vec) => add(o, applyMat(turn, p));
  const drawn = remember((piece: Piece) => projectGeometry([piece], scene));
  return {
    seen: seenFrom(scene, o),
    isDrawn: ({ p, depth, piece }) =>
      !piece || isDrawnIn(drawn(piece))(drawnPoint(scene, p, depth)),
    edges: (piece) =>
      drawn(piece)
        .flat()
        .flatMap(edgesOf)
        .map(([a, b]): Edge => [toCanvas(a), toCanvas(b)]),
  };
}

/** One way in which an object can touch another. */
interface Touch {
  off: number;
  /** Where the spot that touches should be seen. */
  to: Vec;
  /** The spot, and the line it can be seen on while it touches. */
  target: Target;
  /** What touches after a move, or null when nothing that is drawn does. */
  check(look: Look): Mark | null;
}

/** All ways to touch that are within `reach`, the closest first. */
function touches(
  objects: SceneObject[],
  perspective: Perspective,
  o: SceneObject,
  reach: number,
): Touch[] {
  const lifted = liftedOf(perspective, o);
  const seen = seenFrom(sceneFor(perspective, o), o);
  const corners = cornersToMove(o).map((corner) => ({
    corner,
    at: seen(corner),
  }));
  const edges = edgesToMove(o).flatMap((edge) => {
    const own = inFront(
      edge,
      edge.map(({ p, depth }) => lifted(p, depth)),
    );
    if (!own) return [];
    const ends = own.map(({ p, depth }) => lifted(p, depth));
    const [a, b] = ends.map(({ x, y, w }) => ({ x: x / w, y: y / w }));
    const isWhole = own[0] === edge[0] && own[1] === edge[1];
    return distance(a, b) > SAME
      ? [{ own, ends, isWhole, seen: [a, b] as const }]
      : [];
  });
  const others = nearby(
    objects,
    perspective,
    [...corners.map(({ at }) => at), ...edges.flatMap((edge) => edge.seen)],
    reach,
  );

  const byCorner = contacts(
    corners,
    edgesOfOthers(others, perspective),
    reach,
  ).map(({ point: { corner }, edge: { seen: edge }, to, off }): Touch => {
    const [a, b] = edge.map((p) => ({ ...p, w: 1 }));
    return {
      off,
      to,
      target: { ...corner, line: lineThrough(a, b) },
      check: (look) => {
        const at = look.seen(corner);
        return isOn(edge, at) && look.isDrawn(corner) ? { at, edge } : null;
      },
    };
  });

  const byEdge = contacts(
    others.flatMap((it) => seenCorners(it, perspective)).map((at) => ({ at })),
    edges,
    reach,
  ).map(({ point: { at }, edge, to, off }): Touch => {
    const [a, b] = edge.own;
    const [from, end] = edge.ends;
    // evenly along the edge isn't evenly as it is seen
    const seenPart = distance(edge.seen[0], to) / distance(...edge.seen);
    const part =
      (seenPart * from.w) / (seenPart * from.w + (1 - seenPart) * end.w);
    // while the edge slides it keeps running to the same vanishing point
    const dir = { x: end.x - from.x, y: end.y - from.y, w: end.w - from.w };
    const line = lineThrough(dir, { ...at, w: 1 });
    return {
      off,
      to: at,
      target: { ...between(a, b, part), line },
      check: (look) => {
        const whole: Edge = [look.seen(a), look.seen(b)];
        if (edge.isWhole && !isOn(whole, at)) return null;
        // it can be on a hidden side, or be cut off next to the viewer
        const drawn = a.piece ? look.edges(a.piece) : [whole];
        const touched = drawn.find(
          (it) => isOn(it, at) && it.every((p) => distanceTo(line, p) < 0.01),
        );
        return touched ? { at, edge: touched } : null;
      },
    };
  });

  return [...byCorner, ...byEdge]
    .sort((a, b) => a.off - b.off)
    .slice(0, MAX_PAIRS);
}

type Position = Pick<Placement, "x" | "y" | "scale">;

/**
 * Where `o` goes to touch other objects: a corner of one on an edge of the
 * other. When it can touch in two places it does, like in between a wall and a
 * floor. Null when there is nothing within reach.
 */
export function moveToEdge(
  objects: SceneObject[],
  perspective: Perspective,
  o: SceneObject,
  held: Vec,
  reach: number,
): { to: Position; marks: Mark[] } | null {
  reach *= EDGE_REACH;
  const grip: Corner = { p: held, depth: 0 };
  const start = seenFrom(sceneFor(perspective, o), o)(grip);
  /** What it looks like at `to`, if that is close by and all of them touch. */
  const attempt = (to: Position | null, all: Touch[], room = 0) => {
    if (!to) return null;
    const look = lookOf(perspective, { ...o, ...to });
    if (!(distance(look.seen(grip), start) <= reach + room)) return null;
    const marks: Mark[] = [];
    for (const { check } of all) {
      const mark = check(look);
      if (!mark) return null;
      marks.push(mark);
    }
    return { to, marks };
  };
  /** Along a horizontal or vertical edge on the page it goes in whole units. */
  const attemptOne = (touch: Touch) => {
    const { to, target } = touch;
    const next = bringTo(perspective, o, target.p, target.depth, to);
    if (!next) return null;
    const [a, b] = target.line;
    const dir = scale({ x: b, y: -a }, 1 / Math.hypot(a, b));
    const whole =
      planeIn(perspective, o.plane) === "page"
        ? { ...next, ...tidy(next, { from: to, dir }) }
        : next;
    return attempt(whole, [touch], 0.5) ?? attempt(next, [touch]);
  };

  const all = touches(objects, perspective, o, reach);
  for (const [i, first] of all.entries()) {
    const one = attemptOne(first);
    if (!one) continue;
    for (const second of all.slice(i + 1)) {
      const both = attempt(
        slideOnto(perspective, o, [first.target, second.target]),
        [first, second],
      );
      if (both) return both;
    }
    return one;
  }
  return null;
}

/**
 * Where `o` goes when it is close to other objects: with a corner on one of
 * theirs, or else against an edge. Null when it isn't close to anything.
 */
export function moveAgainst(
  ...args: Parameters<typeof moveToCorner>
): { to: Position; marks: Mark[] } | null {
  const met = moveToCorner(...args);
  return met
    ? { to: met.to, marks: [{ at: met.corner }] }
    : moveToEdge(...args);
}
