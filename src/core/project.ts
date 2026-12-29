import { MAX_PIECES, MAX_POINTS } from "../modifiers/types";
import {
  BACK,
  BBox,
  Geometry,
  Piece,
  PieceDepth,
  Segment,
  SideShade,
  Subpath,
  cubicAt,
  explicitSegments,
  mapSubpath,
  pointCount,
  splitCubic,
} from "./geometry";
import { NEAREST, Scene, View, depthScale } from "./perspective";
import {
  Lifted,
  lift,
  mapProjective,
  roomFor,
  seePiece,
  seenAt,
  isOpen,
  weightOf,
} from "./projective";
import { remember } from "./remember";
import { isSameLook } from "./sides";
import {
  Vec,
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
 * The last step before drawing: turns pieces that carry a depth (from Extrude
 * or an Array going into the page) into what the viewer sees of them. Until
 * then they are plain front outlines at their size on the page, so every
 * modifier can treat them like any other shape.
 */

/** Outline edges meeting at less than this (cosine of 20°) are one smooth side. */
const SMOOTH = Math.cos((20 * Math.PI) / 180);

/**
 * Most pairs of overlapping faces to compare for the exact back-to-front order
 * of faces that share a range of depth, and most pairs to look at to find
 * them. Beyond it they are only ordered by distance.
 */
const MAX_COMPARED = 60000;
const MAX_LOOKED_AT = 4000000;

/** Steps used to look for silhouettes on a curve and to measure it. */
const STEPS = 16;

/** Most line pieces (curves count as STEPS) to check for self-crossing outlines. */
const MAX_CHORDS = 2000;

/** A stretch of outline. */
interface Stretch {
  from: Vec;
  seg: Segment;
  /** The edge of the base shape it is part of (see `Subpath.edges`). */
  edge: number;
  /** Which side of it is outside the shape: 1 = the left one as drawn, -1 = the right. */
  outward: 1 | -1;
}

/** A stretch whose side wall shows the same side to the viewer all along. */
interface Span extends Stretch {
  /** 1 = the wall's outer side is in view, -1 = its inner side. */
  facing: 1 | -1;
}

/** A side wall: neighbouring spans that join smoothly and face the same way. */
interface Wall {
  spans: Span[];
  closed: boolean;
}

const unit = (v: Vec): Vec => scale(v, 1 / (Math.hypot(v.x, v.y) || 1));

const pointAt = ({ from, seg }: Pick<Span, "from" | "seg">, t: number): Vec =>
  seg.type === "L"
    ? lerp(from, seg.to, t)
    : cubicAt(from, seg.c1, seg.c2, seg.to, t);

const startDir = (s: Span) => unit(sub(pointAt(s, 0.01), s.from));
const endDir = (s: Span) => unit(sub(s.seg.to, pointAt(s, 0.99)));

/** Points along a stretch of outline, the last one included. */
const samples = (from: Vec, seg: Segment): Vec[] =>
  seg.type === "L"
    ? [seg.to]
    : Array.from({ length: STEPS }, (_, i) =>
        pointAt({ from, seg }, (i + 1) / STEPS),
      );

/** Twice the signed area; its sign tells on which side of the outline the inside is. */
function windingArea(outline: Subpath): number {
  let area = 0;
  let prev = outline.start;
  for (const seg of explicitSegments({ ...outline, closed: true })) {
    for (const p of samples(prev, seg)) {
      area += cross(prev, p);
      prev = p;
    }
  }
  return area;
}

/** Part of a segment, from `t0` to `t1` along it. */
interface Part {
  from: Vec;
  seg: Segment;
  t0: number;
  t1: number;
}

/** Cut a segment at the given places (0–1, any order). */
function cutSegment(from: Vec, seg: Segment, cuts: number[]): Part[] {
  const out: Part[] = [];
  let rest: Part = { from, seg, t0: 0, t1: 1 };
  for (const cut of [...cuts].sort((a, b) => a - b)) {
    // cuts right at an end or on top of each other would leave slivers
    if (cut - rest.t0 < 1e-3 || cut > 1 - 1e-3) continue;
    const { seg: s, t0 } = rest;
    const t = (cut - t0) / (1 - t0);
    const [part, next]: Segment[] =
      s.type === "L"
        ? [{ type: "L", to: lerp(rest.from, s.to, t) }, s]
        : splitCubic(rest.from, s.c1, s.c2, s.to, t);
    out.push({ from: rest.from, seg: part, t0, t1: cut });
    rest = { from: part.to, seg: next, t0: cut, t1: 1 };
  }
  return [...out, rest];
}

/** A short straight piece of a closed outline. */
interface Chord {
  a: Vec;
  b: Vec;
  /** Its segment (counted over the whole piece) and where on it, 0–1. */
  segment: number;
  t0: number;
  t1: number;
}

/**
 * The outline of one piece as stretches that know which side is outside. Where
 * an outline crosses itself (a figure eight) that side changes, so it is cut
 * there; stretches that end up inside the shape are left out. Remembered,
 * because it stays the same while the object or the vanishing point is dragged.
 */
const stretches = remember((piece: Piece): Stretch[][] => {
  const outlines = piece.map((outline) => {
    let from = outline.start;
    return explicitSegments(outline).map((seg, i) => {
      const item = { from, seg, edge: outline.edges?.[i] ?? 0 };
      from = seg.to;
      return item;
    });
  });
  const total = piece.reduce(
    (n, outline, i) =>
      outline.closed
        ? n +
          outlines[i].reduce((m, s) => m + (s.seg.type === "L" ? 1 : STEPS), 0)
        : n,
    0,
  );
  if (total > MAX_CHORDS) {
    // too much to compare everything with everything: trust the drawing
    // direction. Holes run against the outer outline, so one side fits all.
    const area = piece.reduce((sum, s) => sum + windingArea(s), 0);
    const outward = area >= 0 ? 1 : -1;
    return outlines.map((list) => list.map((s) => ({ ...s, outward })));
  }

  const chords: Chord[] = [];
  let segment = 0;
  const numbered = outlines.map((list, i) =>
    list.map((s) => {
      const id = segment++;
      if (piece[i].closed) {
        const points = [s.from, ...samples(s.from, s.seg)];
        const n = points.length - 1;
        for (let j = 0; j < n; j++)
          chords.push({
            a: points[j],
            b: points[j + 1],
            segment: id,
            t0: j / n,
            t1: (j + 1) / n,
          });
      }
      return { ...s, id };
    }),
  );
  const cuts = findCrossings(chords);
  const bySegment = new Map<number, Chord[]>();
  for (const c of chords) {
    const list = bySegment.get(c.segment);
    if (list) list.push(c);
    else bySegment.set(c.segment, [c]);
  }

  return numbered.map((list, i) =>
    list.flatMap(({ from, seg, edge, id }): Stretch[] => {
      if (!piece[i].closed) return [{ from, seg, edge, outward: 1 }];
      const own = bySegment.get(id)!;
      return cutSegment(from, seg, cuts.get(id) ?? []).flatMap((part) => {
        const outward = outsideAt(own, (part.t0 + part.t1) / 2, chords);
        return outward
          ? [{ from: part.from, seg: part.seg, edge, outward }]
          : [];
      });
    }),
  );
});

/** Where on each segment another part of the outline crosses it. */
function findCrossings(chords: Chord[]): Map<number, number[]> {
  const cuts = new Map<number, number[]>();
  const add = (c: Chord, u: number) => {
    const list = cuts.get(c.segment) ?? [];
    list.push(c.t0 + (c.t1 - c.t0) * u);
    cuts.set(c.segment, list);
  };
  // left to right, so each chord only meets those that start before it ends
  const sorted = chords
    .map((c) => ({
      c,
      min: Math.min(c.a.x, c.b.x),
      max: Math.max(c.a.x, c.b.x),
    }))
    .sort((p, q) => p.min - q.min);
  for (let i = 0; i < sorted.length; i++) {
    const { c: p, max } = sorted[i];
    const d = sub(p.b, p.a);
    for (let j = i + 1; j < sorted.length && sorted[j].min <= max; j++) {
      const q = sorted[j].c;
      const e = sub(q.b, q.a);
      const slope = cross(d, e);
      if (Math.abs(slope) < 1e-9) continue;
      const gap = sub(q.a, p.a);
      const u = cross(gap, e) / slope;
      const v = cross(gap, d) / slope;
      // neighbours meet at their ends, which is not a crossing
      const inside = (t: number) => t > -1e-9 && t < 1 - 1e-9;
      if (inside(u) && inside(v)) {
        add(p, u);
        add(q, v);
      }
    }
  }
  return cuts;
}

/** Which side of a segment is outside the filled shape at `t`; 0 = neither. */
function outsideAt(own: Chord[], t: number, all: Chord[]): 1 | -1 | 0 {
  const chord = own.find((c) => t <= c.t1) ?? own[own.length - 1];
  const p = lerp(chord.a, chord.b, (t - chord.t0) / (chord.t1 - chord.t0));
  // how many times the outline goes around `p`, just beside it (the nonzero
  // rule SVG fills with); crossing this chord changes the count by one
  const d = unit(sub(chord.b, chord.a));
  if (d.x === 0 && d.y === 0) return 0;
  const right = { x: p.x - d.y * 1e-5, y: p.y + d.x * 1e-5 };
  let turns = 0;
  for (const { a, b } of all) {
    if (a.y <= right.y === b.y <= right.y) continue;
    const side = cross(sub(b, a), sub(right, a));
    if (a.y <= right.y ? side > 0 : side < 0) turns += a.y <= right.y ? 1 : -1;
  }
  if (turns === 0) return -1;
  return turns === 1 ? 1 : 0;
}

/**
 * Cut an outline where it turns its other side to the viewer. That happens
 * where the outline points straight at the vanishing point (the edges of a
 * cylinder as we see it), i.e. where `turn` changes sign.
 */
function splitByFacing(outline: Stretch[], vanishing: Vec): Span[] {
  const spans: Span[] = [];
  for (const { from: start, seg, edge, outward } of outline) {
    if (seg.type === "L") {
      const length = distance(start, seg.to);
      if (length < 1e-9) continue;
      const side = cross(sub(seg.to, start), sub(start, vanishing)) / length;
      // seen edge-on: a wall without any width
      if (Math.abs(side) < 1e-6) continue;
      const facing = side * outward > 0 ? 1 : -1;
      spans.push({ from: start, seg, edge, outward, facing });
      continue;
    }
    const turn = (t: number) => {
      const h = 1e-4;
      const a = cubicAt(start, seg.c1, seg.c2, seg.to, Math.max(0, t - h));
      const b = cubicAt(start, seg.c1, seg.c2, seg.to, Math.min(1, t + h));
      return cross(sub(b, a), sub(a, vanishing));
    };
    const cuts: number[] = [];
    let previous = turn(0);
    for (let i = 1; i <= STEPS; i++) {
      const value = turn(i / STEPS);
      if (previous * value < 0) {
        let lo = (i - 1) / STEPS;
        let hi = i / STEPS;
        for (let n = 0; n < 20; n++) {
          const mid = (lo + hi) / 2;
          if (turn(mid) * previous > 0) lo = mid;
          else hi = mid;
        }
        cuts.push(lo);
      }
      if (value !== 0) previous = value;
    }
    // each part faces one way, which any point on it can tell
    for (const { from, seg: part } of cutSegment(start, seg, cuts)) {
      const a = pointAt({ from, seg: part }, 0.499);
      const b = pointAt({ from, seg: part }, 0.501);
      const side = cross(sub(b, a), sub(a, vanishing));
      if (side !== 0)
        spans.push({
          from,
          seg: part,
          edge,
          outward,
          facing: side * outward > 0 ? 1 : -1,
        });
    }
  }
  return spans;
}

/**
 * Join spans into walls, so only real corners and silhouettes get an edge, and
 * places where the edges of the base shape don't go together.
 */
function joinSpans(
  spans: Span[],
  closed: boolean,
  goTogether: (a: number, b: number) => boolean,
): Wall[] {
  if (spans.length === 0) return [];
  const joins = (a: Span, b: Span) =>
    a.facing === b.facing &&
    a.outward === b.outward &&
    goTogether(a.edge, b.edge) &&
    distance(a.seg.to, b.from) < 1e-6 &&
    dot(endDir(a), startDir(b)) > SMOOTH;
  const walls: Wall[] = [{ spans: [spans[0]], closed: false }];
  for (let i = 1; i < spans.length; i++) {
    if (joins(spans[i - 1], spans[i]))
      walls[walls.length - 1].spans.push(spans[i]);
    else walls.push({ spans: [spans[i]], closed: false });
  }
  if (closed && joins(spans[spans.length - 1], spans[0])) {
    // the outline's start point is not an edge either
    if (walls.length === 1) walls[0].closed = true;
    else walls[0].spans = [...walls.pop()!.spans, ...walls[0].spans];
  }
  return walls;
}

/** The wall between a stretch of outline at one depth and at another. */
function wallPiece<P extends Vec>(
  wall: Wall,
  front: (p: Vec) => P,
  back: (p: Vec) => P,
  side: SideShade,
): Piece<P> {
  const { spans, closed } = wall;
  const end = spans[spans.length - 1].seg.to;
  const near = mapSubpath(
    { start: spans[0].from, segments: spans.map((s) => s.seg), closed, side },
    front,
  );
  const reversed = [...spans]
    .reverse()
    .map(
      ({ from, seg }): Segment =>
        seg.type === "L"
          ? { type: "L", to: from }
          : { type: "C", c1: seg.c2, c2: seg.c1, to: from },
    );
  const far = mapSubpath(
    { start: end, segments: reversed, closed, side },
    back,
  );
  // a ring: the far outline runs the other way, so the middle stays open
  if (closed) return [near, far];
  return [
    {
      ...near,
      segments: [
        ...near.segments,
        { type: "L", to: far.start },
        ...far.segments,
      ],
      closed: true,
    },
  ];
}

/** How much the side of a wall that is in view faces the light, -1 to 1. */
function wallLight(wall: Wall, scene: Scene): number {
  if (wall.closed) return 0;
  const { spans } = wall;
  const along = sub(spans[spans.length - 1].seg.to, spans[0].from);
  const side = spans[0].outward * spans[0].facing;
  const normal = unit({ x: along.y * side, y: -along.x * side });
  const upright = applyMat(rotation(scene.rotation), normal);
  return dot(upright, scene.light) + scene.light.base;
}

/**
 * A stretch of outline as seen from the vanishing point: a range of angles
 * with a distance at each angle, at the size it is drawn at depth 0.
 */
interface Profile {
  points: Vec[];
  angles: number[];
  from: number;
  to: number;
  nearest: number;
}

function profile(wall: Wall, vanishing: Vec): Profile {
  const points = [sub(wall.spans[0].from, vanishing)];
  for (const { from, seg } of wall.spans)
    for (const p of samples(from, seg)) points.push(sub(p, vanishing));
  // one wall never doubles back as seen from the vanishing point, so the
  // angle runs steadily one way
  const angles = [Math.atan2(points[0].y, points[0].x)];
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    angles.push(angles[i - 1] + Math.atan2(cross(a, b), dot(a, b)));
    nearest = Math.min(nearest, distanceToSegment(a, b));
  }
  const last = angles[angles.length - 1];
  return {
    points,
    angles,
    from: Math.min(angles[0], last),
    to: Math.max(angles[0], last),
    nearest,
  };
}

/** Distance from the origin to the line between two points. */
function distanceToSegment(a: Vec, b: Vec): number {
  const d = sub(b, a);
  const length = dot(d, d);
  const t = length > 0 ? Math.min(1, Math.max(0, -dot(a, d) / length)) : 0;
  return Math.hypot(a.x + d.x * t, a.y + d.y * t);
}

const TURN = Math.PI * 2;

/** The angles two profiles share, in `b`'s terms; `shift` takes `a` there. */
function sharedAngles(a: Profile, b: Profile) {
  const first = Math.ceil((b.from - a.to) / TURN) * TURN;
  for (let shift = first; a.from + shift < b.to; shift += TURN) {
    const lo = Math.max(a.from + shift, b.from);
    const hi = Math.min(a.to + shift, b.to);
    if (hi - lo > 1e-6) return { lo, hi, shift };
  }
  return null;
}

/** Distance from the vanishing point to the outline in direction `angle`. */
function reach(p: Profile, angle: number): number {
  const rising = p.angles[p.angles.length - 1] > p.angles[0];
  // the first point at or past the angle
  let i = 1;
  let last = p.angles.length - 1;
  while (i < last) {
    const middle = (i + last) >> 1;
    if (rising ? p.angles[middle] < angle : p.angles[middle] > angle)
      i = middle + 1;
    else last = middle;
  }
  const a = p.points[i - 1];
  const step = sub(p.points[i], a);
  const slope = cross({ x: Math.cos(angle), y: Math.sin(angle) }, step);
  return Math.abs(slope) < 1e-9 ? Math.hypot(a.x, a.y) : cross(a, step) / slope;
}

/**
 * Something to paint: a side wall, or a front or back lying flat at one depth.
 *
 * Its heights are measured from the viewer, along the depth of the object. All
 * are above 0 when the depth goes away from the viewer. Below 0 the viewer
 * looks the other way, like down on what is lower than their eyes when the
 * depth goes up from a floor.
 */
interface Face {
  piece: Piece;
  from: number;
  to: number;
  /** The same as distances: the nearest and furthest it gets. */
  near: number;
  far: number;
  wall: boolean;
  /** The wall's outline, or all outlines around a flat face. */
  profiles: () => Profile[];
  /** A box around it on the page. */
  box: BBox;
  /** How close to the vanishing point a wall is drawn. */
  inner: number;
  /** Order in the geometry, which decides between faces at the same depth. */
  index: number;
}

type Direction = 1 | -1;

/**
 * How much smaller the part of a face in one direction looks than at distance
 * `view`, at its far and near end; null when none of it is in that direction.
 */
function scalesIn({ from, to }: Face, direction: Direction, view: number) {
  const [lo, hi] = direction > 0 ? [from, to] : [-to, -from];
  if (hi <= 0) return null;
  return { inner: view / hi, outer: lo > 0 ? view / lo : Infinity };
}

/**
 * Where along the view lines at `angle` a flat face lies, as pairs of
 * distances from the vanishing point (at the size drawn at depth 0).
 */
function crossings(face: Face, angle: number): number[] {
  const hits: number[] = [];
  for (const p of face.profiles()) {
    const turns = Math.ceil((p.from - angle) / TURN) * TURN;
    if (angle + turns < p.to) hits.push(reach(p, angle + turns));
  }
  hits.sort((a, b) => a - b);
  // an odd number of edges means the vanishing point itself is covered
  return hits.length % 2 ? [0, ...hits] : hits;
}

/** Where in a shared range of angles to look for faces that overlap. */
const LOOKS = [0.5, 0.25, 0.75, 0.05, 0.95, 0.38, 0.62, 0.15, 0.85];

/** Below 0 if wall `a` is behind wall `b` where both are in view. */
function compareWalls(a: Face, b: Face, view: number): number {
  const [p] = a.profiles();
  const [q] = b.profiles();
  const shared = sharedAngles(p, q);
  if (!shared) return 0;
  for (const direction of [1, -1] as const) {
    const sa = scalesIn(a, direction, view);
    const sb = scalesIn(b, direction, view);
    if (!sa || !sb) continue;
    for (const t of LOOKS) {
      const angle = shared.lo + (shared.hi - shared.lo) * t;
      const ra = reach(p, angle - shared.shift);
      const rb = reach(q, angle);
      const lo = Math.max(ra * sa.inner, rb * sb.inner);
      const hi = Math.min(ra * sa.outer, rb * sb.outer);
      // (not `<`, for a wall edge-on whose reach is 0 × infinity)
      if (!(hi - lo >= 1e-6)) continue;
      // The view line through a point drifts away from the vanishing point as
      // it goes deeper, so it meets the wall closest to the vanishing point
      // first.
      return Math.abs(ra - rb) > 1e-6 ? rb - ra : b.near - a.near;
    }
  }
  return 0;
}

/**
 * Where a wall and a flat face overlap: ranges of distances to the vanishing
 * point, with the distance at which the wall is as deep as the face.
 */
function sharedRanges(wall: Face, flat: Face, view: number) {
  const ranges: { lo: number; hi: number; level: number }[] = [];
  const scales = scalesIn(wall, flat.to > 0 ? 1 : -1, view);
  if (!scales) return ranges;
  const [p] = wall.profiles();
  const k = view / flat.near;
  for (const t of LOOKS) {
    const angle = p.from + (p.to - p.from) * t;
    const r = reach(p, angle);
    const hits = crossings(flat, angle);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const lo = Math.max(hits[i] * k, r * scales.inner);
      const hi = Math.min(hits[i + 1] * k, r * scales.outer);
      if (hi - lo > 1e-6) ranges.push({ lo, hi, level: r * k });
    }
  }
  return ranges;
}

/**
 * Below 0 if more of a wall that runs past a flat face's depth is behind the
 * face than in front of it, 0 if they don't overlap.
 */
const compareWallToFlat = (wall: Face, flat: Face, view: number) =>
  // the wall is deeper than the face further in
  sharedRanges(wall, flat, view).reduce(
    (sum, { lo, hi, level }) =>
      sum + ((lo + hi) / 2 < level ? lo - hi : hi - lo),
    0,
  );

/**
 * The painting order of two faces whose boxes overlap: below 0 if `a` is behind
 * `b`, above 0 if it is in front, 0 if neither hides the other. An order made
 * up for faces that don't overlap could contradict the real ones.
 */
function compareFaces(a: Face, b: Face, view: number): number {
  // nothing is both above and below the viewer's eyes
  if ((a.from >= 0 && b.to <= 0) || (b.from >= 0 && a.to <= 0)) return 0;
  if (!a.wall && !b.wall) return b.near - a.near || a.index - b.index;
  if (a.wall && b.wall) {
    if (a.near >= b.far) return -1;
    if (b.near >= a.far) return 1;
    return compareWalls(a, b, view);
  }
  if (!a.wall) return -compareFaces(b, a, view);
  if (a.near >= b.near) return -1;
  if (a.far <= b.near) return 1;
  return compareWallToFlat(a, b, view);
}

/** Whether one of them hides some of the other, as far as a few looks can tell. */
function overlaps(a: Face, b: Face, view: number): boolean {
  if (a.wall && b.wall) return compareWalls(a, b, view) !== 0;
  if (!a.wall && !b.wall) return true;
  const [wall, flat] = a.wall ? [a, b] : [b, a];
  return sharedRanges(wall, flat, view).length > 0;
}

/**
 * For each face, the ones that have to be painted before it. Null when there
 * are too many overlaps to go through.
 */
function findHidden(faces: Face[], view: number) {
  const hidden = new Map<Face, Face[]>(faces.map((f) => [f, []]));
  let looks = 0;
  let compared = 0;
  // left to right, so each face only meets those that reach as far as it
  let open: Face[] = [];
  for (const a of [...faces].sort((p, q) => p.box.minX - q.box.minX)) {
    open = open.filter((b) => b.box.maxX > a.box.minX);
    looks += open.length;
    if (looks > MAX_LOOKED_AT) return null;
    for (const b of open) {
      if (b.box.maxY <= a.box.minY || b.box.minY >= a.box.maxY) continue;
      if (++compared > MAX_COMPARED) return null;
      const order = compareFaces(a, b, view);
      if (order < 0) hidden.get(b)!.push(a);
      else if (order > 0) hidden.get(a)!.push(b);
    }
    open.push(a);
  }
  return hidden;
}

/**
 * Each face after the ones it hides, otherwise in the order they had. `isRing`
 * when that can't be done, because some faces hide each other all the way round.
 */
function putInOrder(rough: Face[], hidden: Map<Face, Face[]>) {
  const out: Face[] = [];
  const placed = new Set<Face>();
  const seen = new Set<Face>();
  let isRing = false;
  for (const first of rough) {
    // everything behind a face goes first; a list instead of recursion, because
    // the chain of faces behind each other can be long
    const waiting = seen.has(first) ? [] : [{ face: first, next: 0 }];
    seen.add(first);
    while (waiting.length > 0) {
      const top = waiting[waiting.length - 1];
      const face = hidden.get(top.face)![top.next++];
      if (!face) {
        out.push(top.face);
        placed.add(top.face);
        waiting.pop();
      } else if (!seen.has(face)) {
        seen.add(face);
        waiting.push({ face, next: 0 });
      } else if (!placed.has(face)) isRing = true;
    }
  }
  return { out, isRing };
}

/** Put faces that share a range of depth in order, starting from a rough one. */
function sortGroup(rough: Face[], view: number): Face[] {
  const hidden = rough.length > 1 && findHidden(rough, view);
  if (!hidden) return rough;
  const { out, isRing } = putInOrder(rough, hidden);
  if (!isRing) return out;
  // Faces at different depths are ordered without looking if they overlap, and
  // the ones that don't can contradict the others.
  for (const [face, behind] of hidden)
    hidden.set(
      face,
      behind.filter((b) => overlaps(face, b, view)),
    );
  return putInOrder(rough, hidden).out;
}

/** Back to front. */
function paintOrder(faces: Face[], view: number): Piece[] {
  const nearestFirst = [...faces].sort(
    (a, b) =>
      a.near - b.near ||
      Number(a.wall) - Number(b.wall) ||
      (a.wall ? a.inner - b.inner : b.index - a.index),
  );
  // Faces entirely behind others are in order already, which leaves groups that
  // share a range of depth: with a row of boxes, each box by itself.
  const groups: Face[][] = [];
  let deepest = -Infinity;
  for (const face of nearestFirst) {
    if (face.near >= deepest) groups.push([]);
    groups[groups.length - 1].push(face);
    deepest = Math.max(deepest, face.far);
  }
  return groups
    .reverse()
    .flatMap((group) => sortGroup(group.reverse(), view))
    .map((face) => face.piece);
}

/** Whether any of it lies deeper than the page, or reaches into it. */
export const hasDepth = (geometry: Geometry) =>
  geometry.some((piece) => piece[0]?.depth);

const ON_PAGE: PieceDepth = { near: 0, far: 0 };

/** A box around a piece, not tight around curves. */
function roughBox(piece: Piece): BBox {
  const box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  const add = (p: Vec) => {
    box.minX = Math.min(box.minX, p.x);
    box.minY = Math.min(box.minY, p.y);
    box.maxX = Math.max(box.maxX, p.x);
    box.maxY = Math.max(box.maxY, p.y);
  };
  for (const { start, segments } of piece) {
    add(start);
    for (const seg of segments) {
      if (seg.type === "C") {
        add(seg.c1);
        add(seg.c2);
      }
      add(seg.to);
    }
  }
  return box;
}

/** Where a point of an object's plane is at a depth, before it is seen. */
function liftTo({ flat, depth: step }: View, p: Vec, depth: number): Lifted {
  const { x, y, w } = lift(flat, p);
  return {
    x: x + depth * step.x,
    y: y + depth * step.y,
    w: w + depth * step.w,
  };
}

/** Where `projectGeometry` draws a point that is at some depth. */
export function drawnPoint(scene: Scene, p: Vec, depth: number): Vec {
  const { vanishing, distance: viewer, view } = scene;
  if (view) return seenAt(liftTo(view, p, depth));
  return depth === 0 ? p : lerp(vanishing, p, depthScale(depth, viewer));
}

/**
 * The geometry as seen in perspective: pieces shrink the deeper they are,
 * extruded ones get their visible sides, and all of it is put in painting
 * order. Geometry without depth that faces the viewer is returned unchanged.
 *
 * `sideOf` is for picking sides, and gives the first edge of the side that an
 * edge belongs to. Then every side is a piece with its `side.key`, also the
 * hidden ones and those that run on smoothly into another.
 */
export function projectGeometry(
  geometry: Geometry,
  scene: Scene,
  sideOf?: (edge: number) => number,
): Geometry {
  const { vanishing, distance: viewer, view, scale } = scene;
  if (!hasDepth(geometry))
    return view ? mapProjective(geometry, view.flat, scale) : geometry;
  const room = roomFor(geometry);
  /**
   * A piece as it is drawn, made by `build` from what moves its points to a
   * depth. Facing the viewer everything just gets smaller towards the vanishing
   * point; otherwise the points only fall in place once the piece is complete.
   */
  const draw = (
    near: number,
    isLine: boolean,
    build: <P extends Vec>(to: (depth: number) => (p: Vec) => P) => Piece<P>,
  ): Piece | null => {
    let seen: Piece | null;
    let strokeScale: number;
    if (view) {
      const to = (depth: number) => (p: Vec) => liftTo(view, p, depth);
      seen = seePiece(build(to), room);
      // the outlines of the sides are as thick as the one of the front
      strokeScale =
        scale /
        weightOf(
          build(() => to(near)),
          isLine,
        );
    } else {
      seen = build(
        (depth) => (p) => lerp(vanishing, p, depthScale(depth, viewer)),
      );
      strokeScale = depthScale(near, viewer);
    }
    return seen && seen.map((s) => ({ ...s, strokeScale }));
  };

  const faces: Face[] = [];
  const distanceTo = Math.abs(viewer);
  // sides are added from the nearest shape on, for as long as there is room
  let morePieces = MAX_PIECES - geometry.length;
  let morePoints = MAX_POINTS - pointCount(geometry);
  const nearestFirst = geometry
    .map((piece, index) => {
      const { near, far, shade, open, sides } = {
        ...ON_PAGE,
        ...piece[0]?.depth,
      };
      const from = near + viewer;
      const to = far + viewer;
      return {
        piece,
        index,
        shade,
        open,
        looks: sides ?? {},
        from,
        to,
        near: from > 0 ? from : Math.max(0, -to),
        far: Math.max(Math.abs(from), Math.abs(to)),
      };
    })
    // facing the viewer, the rest is beside or behind them, so out of sight
    .filter(({ from }) => view || from >= (1 + NEAREST) * viewer)
    .sort((a, b) => a.near - b.near);

  for (const item of nearestFirst) {
    const { piece, index, from, to, near, far, looks } = item;
    const { shade = 0, open = false } = item;
    // where a side is missing the inside shows
    const hasHoles = piece.some(({ edges = [0] }) =>
      edges.some((edge) => looks[edge]?.hidden),
    );
    const goTogether = sideOf
      ? (a: number, b: number) => sideOf(a) === sideOf(b)
      : (a: number, b: number) => a === b || isSameLook(looks[a], looks[b]);
    const measure = remember((wall: Wall) => profile(wall, vanishing));
    const outlines = remember((of: Piece) =>
      stretches(of).map((outline, i) =>
        joinSpans(splitByFacing(outline, vanishing), of[i].closed, goTogether),
      ),
    );
    const around = remember((of: Piece) =>
      outlines(of)
        .filter((_, i) => of[i].closed)
        .flat()
        .map(measure),
    );
    const sides: Face[] = [];
    // the sides have about as many points as the front, or more
    const mayFit =
      to > from && morePieces > 0 && pointCount([piece]) <= morePoints;
    if (mayFit) {
      outlines(piece).forEach((walls, i) => {
        for (const wall of walls) {
          // the far side of a solid shape is hidden behind its front; an open
          // line is a thin sheet, seen from either side
          const { edge, facing } = wall.spans[0];
          if (piece[i].closed && !open && !hasHoles && facing < 0) continue;
          const { fill, hidden } = looks[edge] ?? {};
          if (hidden && !sideOf) continue;
          const side: SideShade = {
            amount: shade,
            light: wallLight(wall, scene),
            ...(fill && { fill }),
            ...(sideOf && { key: String(sideOf(edge)), hidden }),
          };
          const drawn = draw(from - viewer, isOpen(piece), (at) =>
            wallPiece(wall, at(from - viewer), at(to - viewer), side),
          );
          if (!drawn) continue;
          sides.push({
            piece: drawn,
            from,
            to,
            near,
            far,
            wall: true,
            profiles: () => [measure(wall)],
            box: roughBox(drawn),
            inner: (measure(wall).nearest * distanceTo) / far,
            index,
          });
        }
      });
      morePieces -= sides.length;
      morePoints -= pointCount(sides.map((face) => face.piece));
      if (hasHoles && !open) {
        // it gets both a front and a back
        morePieces -= 1;
        morePoints -= pointCount([piece]);
      }
    }
    const solid = mayFit && morePieces >= 0 && morePoints >= 0;
    if (solid) for (const face of sides) faces.push(face);

    // seen from the other side the front and the back trade places
    const [front, back] = from > 0 ? [from, to] : [to, from];
    // it goes past the viewer's eyes, who sees nothing but its sides
    const isBetween = from <= 0 && to >= 0;
    const flats = () => {
      if (solid && open) return [back];
      if (solid && hasHoles) return [back, front];
      if (isBetween) return solid ? [] : [from];
      return [front];
    };
    // the sides on an open line have its outline already, without the holes
    const isBacking = solid && hasHoles && isOpen(piece);
    for (const at of flats()) {
      // seen exactly edge-on
      if (at === 0) continue;
      const look = solid && at === back ? (looks[BACK] ?? {}) : undefined;
      if (look?.hidden && !sideOf) continue;
      // it has the plain colour, without shading
      const side: SideShade | undefined =
        look && (look.fill || sideOf)
          ? { amount: 0, light: 0, ...look, ...(sideOf && { key: BACK }) }
          : undefined;
      const flat = draw(at - viewer, isOpen(piece), (place) =>
        piece.map((s) => ({
          ...mapSubpath(s, place(at - viewer)),
          depth: undefined,
          ...(side && { side }),
          ...(isBacking && { isBacking }),
        })),
      );
      if (!flat) continue;
      faces.push({
        piece: flat,
        from: at,
        to: at,
        near: Math.abs(at),
        far: Math.abs(at),
        wall: false,
        profiles: () => around(piece),
        box: roughBox(flat),
        inner: 0,
        index,
      });
    }
  }
  return paintOrder(faces, distanceTo);
}
