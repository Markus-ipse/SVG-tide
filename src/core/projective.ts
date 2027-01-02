import {
  Geometry,
  Piece,
  Segment,
  Subpath,
  cubicAt,
  mapSubpath,
  pointCount,
} from "./geometry";
import { Mat, Vec, distance } from "./vec";

/**
 * A projective map of the plane as a 3 × 3 matrix, row by row: what a flat
 * drawing looks like when it is seen at an angle. The last row gives a point's
 * weight, which grows with its distance to the viewer.
 */
export type Projective = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const AS_IS: Projective = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const fromMat = (m: Mat): Projective => [
  m[0],
  m[2],
  m[4],
  m[1],
  m[3],
  m[5],
  0,
  0,
  1,
];

const multiply = (m: Projective, n: Projective): Projective => {
  const cell = (row: number, column: number) =>
    m[row * 3] * n[column] +
    m[row * 3 + 1] * n[column + 3] +
    m[row * 3 + 2] * n[column + 6];
  return [
    cell(0, 0),
    cell(0, 1),
    cell(0, 2),
    cell(1, 0),
    cell(1, 1),
    cell(1, 2),
    cell(2, 0),
    cell(2, 1),
    cell(2, 2),
  ];
};

/** composeProjective(a, b, c) applies c first, then b, then a. */
export const composeProjective = (...maps: Projective[]): Projective =>
  maps.reduce(multiply);

/** The map back, with weight 1 at its own origin. */
export function invertProjective(m: Projective): Projective {
  const [a, b, c, d, e, f, g, h, i] = m;
  const k = a * e - b * d;
  return [
    (e * i - f * h) / k,
    (c * h - b * i) / k,
    (b * f - c * e) / k,
    (f * g - d * i) / k,
    (a * i - c * g) / k,
    (c * d - a * f) / k,
    (d * h - e * g) / k,
    (b * g - a * h) / k,
    1,
  ];
}

/**
 * A point's weight is 1 where the map's origin is, more further away and 0
 * beside the viewer. Points closer than this are cut off.
 */
export const MIN_WEIGHT = 0.05;

/**
 * A mapped point before it is divided by its weight `w`. A straight line or a
 * curve through a scene is still one between such points, so shapes that go
 * into the distance can be put together and cut off like flat ones.
 */
export interface Lifted extends Vec {
  w: number;
}

export const lift = (m: Projective, { x, y }: Vec): Lifted => ({
  x: m[0] * x + m[1] * y + m[2],
  y: m[3] * x + m[4] * y + m[5],
  w: m[6] * x + m[7] * y + m[8],
});

/** Where a lifted point is seen; ones beside or behind the viewer end up far out. */
export const seenAt = ({ x, y, w }: Lifted): Vec => ({
  x: x / Math.max(MIN_WEIGHT, w),
  y: y / Math.max(MIN_WEIGHT, w),
});

const between = (a: Lifted, b: Lifted, t: number): Lifted => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  w: a.w + (b.w - a.w) * t,
});

/** A point on a segment, and the two halves it splits a curve into there. */
function cut(from: Lifted, seg: Curve, t: number) {
  const a = between(from, seg.c1, t);
  const b = between(seg.c1, seg.c2, t);
  const c = between(seg.c2, seg.to, t);
  const d = between(a, b, t);
  const e = between(b, c, t);
  const at = between(d, e, t);
  const first: Curve = { type: "C", c1: a, c2: d, to: at };
  const rest: Curve = { type: "C", c1: e, c2: c, to: seg.to };
  return { at, first, rest };
}

type Curve = Extract<Segment<Lifted>, { type: "C" }>;

const along = (from: Lifted, seg: Segment<Lifted>, t: number): Lifted =>
  seg.type === "L" ? between(from, seg.to, t) : cut(from, seg, t).at;

// ---- whole drawings -------------------------------------------------------

/** How far a mapped curve may be off, in canvas units. */
const TOLERANCE = 0.04;
/** Past this many points in all, curves are no longer split to keep them exact. */
const MAX_EXACT_POINTS = 50000;
/** How often one curve can be cut in half. */
const MAX_SPLITS = 6;

/** How many points there still are to spend on exact curves. */
export interface Room {
  left: number;
}

export const roomFor = (geometry: Geometry): Room => ({
  left: MAX_EXACT_POINTS - pointCount(geometry),
});

/**
 * A curve seen in perspective, which is not quite a cubic any more: cut into
 * as many as it takes to look the same, or as there is `room` for.
 */
function seeCurve(
  from: Lifted,
  seg: Curve,
  room: Room,
  splits = MAX_SPLITS,
): Segment[] {
  const { c1, c2, to } = seg;
  const start = seenAt(from);
  const end = seenAt(to);
  // same end points, and same direction and speed there
  const towards = (origin: Lifted, seen: Vec, control: Lifted): Vec => {
    const w = Math.max(MIN_WEIGHT, origin.w);
    return {
      x: seen.x + (control.x - seen.x * control.w) / w,
      y: seen.y + (control.y - seen.y * control.w) / w,
    };
  };
  const mapped: Extract<Segment, { type: "C" }> = {
    type: "C",
    c1: towards(from, start, c1),
    c2: towards(to, end, c2),
    to: end,
  };
  if (splits > 0 && room.left > 0) {
    const isOff = [0.25, 0.5, 0.75].some((t) => {
      // the same spot on both curves can have a different `t`, but close enough
      // to tell how much they differ
      const exact = seenAt(cut(from, seg, t).at);
      const near = cubicAt(start, mapped.c1, mapped.c2, end, t);
      return distance(exact, near) > TOLERANCE;
    });
    if (isOff) {
      room.left -= 3;
      const { at, first, rest } = cut(from, seg, 0.5);
      return [
        ...seeCurve(from, first, room, splits - 1),
        ...seeCurve(at, rest, room, splits - 1),
      ];
    }
  }
  return [mapped];
}

/** Where along a segment (0–1) its weight passes the closest that is drawn. */
function edgesOf(from: Lifted, seg: Segment<Lifted>): number[] {
  if (seg.type === "L") {
    const a = from.w - MIN_WEIGHT;
    const b = seg.to.w - MIN_WEIGHT;
    return a * b < 0 ? [a / (a - b)] : [];
  }
  const at = (t: number) => cut(from, seg, t).at.w - MIN_WEIGHT;
  const steps = 16;
  const cuts: number[] = [];
  for (let i = 0; i < steps; i++) {
    let lo = i / steps;
    let hi = (i + 1) / steps;
    const sign = at(lo);
    if (sign * at(hi) >= 0) continue;
    for (let n = 0; n < 30; n++) {
      const mid = (lo + hi) / 2;
      if (at(mid) * sign > 0) lo = mid;
      else hi = mid;
    }
    cuts.push(lo);
  }
  return cuts;
}

/** The parts of an outline that are in front of the viewer. */
function clip(sub: Subpath<Lifted>): Subpath<Lifted>[] {
  const isIn = (p: Lifted) => p.w >= MIN_WEIGHT;
  const isAllIn = (s: Segment<Lifted>) =>
    isIn(s.to) && (s.type === "L" || (isIn(s.c1) && isIn(s.c2)));
  if (isIn(sub.start) && sub.segments.every(isAllIn)) return [sub];
  const parts: Subpath<Lifted>[] = [];
  let open: Subpath<Lifted> | null = null;
  let from = sub.start;
  const segments: Segment<Lifted>[] = sub.closed
    ? [...sub.segments, { type: "L", to: sub.start }]
    : sub.segments;
  for (const [index, whole] of segments.entries()) {
    let rest = whole;
    let done = 0;
    for (const end of [...edgesOf(from, whole), 1]) {
      let part = rest;
      if (end < 1) {
        const t = (end - done) / (1 - done);
        if (rest.type === "L")
          part = { type: "L", to: between(from, rest.to, t) };
        else ({ first: part, rest } = cut(from, rest, t));
        done = end;
      }
      if (isIn(along(from, part, 0.5))) {
        if (!open) {
          open = { ...sub, start: from, segments: [] };
          if (sub.edges) open.edges = [];
          parts.push(open);
        }
        open.segments.push(part);
        if (sub.edges) open.edges!.push(sub.edges[index]);
      } else open = null;
      from = part.to;
    }
  }
  if (!sub.closed || parts.length === 0) return parts;
  // one outline again, with straight edges along the cut
  const [whole, ...others] = parts;
  for (const { start, segments, edges } of others) {
    whole.segments.push({ type: "L", to: start });
    for (const seg of segments) whole.segments.push(seg);
    if (edges) {
      whole.edges!.push(edges[0]);
      for (const edge of edges) whole.edges!.push(edge);
    }
  }
  return [whole];
}

/**
 * How thick the outline of a piece is, when it is `scale` where the weight is 1.
 * It is the same all around: as halfway between the nearest and furthest point as
 * they are seen. With the average weight nothing would be left of it when one end
 * is far away. But that is the limit for what is nearer than the page, as one end
 * that comes very close, or is behind the viewer, would count too much.
 */
export function thicknessOf(piece: Piece<Lifted>, scale: number): number {
  let total = 0;
  let points = 0;
  let nearest = Infinity;
  let furthest = 0;
  const add = ({ w }: Lifted) => {
    const weight = Math.max(MIN_WEIGHT, w);
    total += weight;
    points++;
    nearest = Math.min(nearest, weight);
    furthest = Math.max(furthest, weight);
  };
  for (const { start, segments } of piece) {
    add(start);
    for (const { to } of segments) add(to);
  }
  const halfway = (1 / nearest + 1 / furthest) / 2;
  return Math.min(scale * halfway, Math.max(1, (scale * points) / total));
}

export const isOpen = (piece: Piece) => piece.every((s) => !s.closed);

/** What is seen of a lifted piece: null when it is all beside or behind the viewer. */
export function seePiece(piece: Piece<Lifted>, room: Room): Piece | null {
  const seen: Piece = [];
  for (const sub of piece.flatMap(clip)) {
    let from = sub.start;
    const segments: Segment[] = [];
    const edges: number[] = [];
    sub.segments.forEach((seg, index) => {
      if (seg.type === "L") segments.push({ type: "L", to: seenAt(seg.to) });
      else for (const s of seeCurve(from, seg, room)) segments.push(s);
      if (sub.edges)
        while (edges.length < segments.length) edges.push(sub.edges[index]);
      from = seg.to;
    });
    // the closing line has no segment
    if (sub.edges && sub.edges.length > sub.segments.length)
      edges.push(sub.edges[sub.segments.length]);
    seen.push({
      ...sub,
      start: seenAt(sub.start),
      segments,
      ...(sub.edges && { edges }),
    });
  }
  return seen.length > 0 ? seen : null;
}

/**
 * A flat drawing seen through a projective map. Outlines are `scale` times as
 * thick where the weight is 1.
 */
export function mapProjective(
  geometry: Geometry,
  m: Projective,
  scale: number,
): Geometry {
  const [, , , , , , slopeX, slopeY, weight] = m;
  // seen straight on it only changes size: quicker, as nothing bends
  if (slopeX === 0 && slopeY === 0 && weight > MIN_WEIGHT)
    return geometry.map((piece) =>
      piece.map((sub) => ({
        ...mapSubpath(sub, (p) => seenAt(lift(m, p))),
        strokeScale: scale / weight,
      })),
    );
  const room = roomFor(geometry);
  return geometry.flatMap((piece) => {
    const lifted = piece.map((s) => mapSubpath(s, (p) => lift(m, p)));
    const strokeScale = thicknessOf(lifted, scale);
    const seen = seePiece(lifted, room);
    return seen ? [seen.map((s) => ({ ...s, strokeScale }))] : [];
  });
}
