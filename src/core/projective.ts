import {
  Geometry,
  Piece,
  Segment,
  Subpath,
  cubicAt,
  pointCount,
  splitCubic,
} from "./geometry";
import { Mat, Vec, distance, lerp } from "./vec";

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

/** 1 where the map's origin is, more further away, 0 beside the viewer. */
export const weightAt = (m: Projective, p: Vec) =>
  m[6] * p.x + m[7] * p.y + m[8];

/** Points closer than this (as a weight) are cut off; the viewer is at 0. */
export const MIN_WEIGHT = 0.05;

/** Where a point is seen; ones beside or behind the viewer end up far out. */
export const applyProjective = (m: Projective, p: Vec): Vec => {
  const w = Math.max(MIN_WEIGHT, weightAt(m, p));
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / w,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / w,
  };
};

// ---- whole drawings -------------------------------------------------------

/** How far a mapped curve may be off, in canvas units. */
const TOLERANCE = 0.04;
/** Past this many points in all, curves are no longer split to keep them exact. */
const MAX_EXACT_POINTS = 50000;
/** How often one curve can be cut in half. */
const MAX_SPLITS = 6;

/**
 * A curve seen in perspective, which is not quite a cubic any more: cut into
 * as many as it takes to look the same, or as there is `room` for (in points).
 */
function mapCubic(
  m: Projective,
  from: Vec,
  seg: Extract<Segment, { type: "C" }>,
  room: { left: number },
  splits = MAX_SPLITS,
): Segment[] {
  const { c1, c2, to } = seg;
  const start = applyProjective(m, from);
  const end = applyProjective(m, to);
  // same end points, and same direction and speed there
  const towards = (origin: Vec, seen: Vec, { x, y }: Vec): Vec => {
    const at = Math.max(MIN_WEIGHT, weightAt(m, origin));
    const w = weightAt(m, { x, y });
    return {
      x: seen.x + (m[0] * x + m[1] * y + m[2] - seen.x * w) / at,
      y: seen.y + (m[3] * x + m[4] * y + m[5] - seen.y * w) / at,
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
      const exact = applyProjective(m, cubicAt(from, c1, c2, to, t));
      const near = cubicAt(start, mapped.c1, mapped.c2, end, t);
      return distance(exact, near) > TOLERANCE;
    });
    if (isOff) {
      room.left -= 3;
      const [a, b] = splitCubic(from, c1, c2, to, 0.5);
      return [
        ...mapCubic(m, from, a, room, splits - 1),
        ...mapCubic(m, a.to, b, room, splits - 1),
      ];
    }
  }
  return [mapped];
}

/** Where along a segment (0–1) its weight passes the closest that is drawn. */
function edgesOf(m: Projective, from: Vec, seg: Segment): number[] {
  const over = (p: Vec) => weightAt(m, p) - MIN_WEIGHT;
  if (seg.type === "L") {
    const a = over(from);
    const b = over(seg.to);
    return a * b < 0 ? [a / (a - b)] : [];
  }
  const at = (t: number) => over(cubicAt(from, seg.c1, seg.c2, seg.to, t));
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
function clip(m: Projective, sub: Subpath): Subpath[] {
  const isIn = (p: Vec) => weightAt(m, p) >= MIN_WEIGHT;
  const points = [
    sub.start,
    ...sub.segments.flatMap((s) =>
      s.type === "C" ? [s.c1, s.c2, s.to] : [s.to],
    ),
  ];
  if (points.every(isIn)) return [sub];
  const parts: Subpath[] = [];
  let open: Subpath | null = null;
  let from = sub.start;
  const segments: Segment[] = sub.closed
    ? [...sub.segments, { type: "L", to: sub.start }]
    : sub.segments;
  for (const whole of segments) {
    let rest = whole;
    let done = 0;
    const cuts = edgesOf(m, from, whole);
    for (const cut of [...cuts, 1]) {
      let part = rest;
      if (cut < 1) {
        const t = (cut - done) / (1 - done);
        if (rest.type === "L") part = { type: "L", to: lerp(from, rest.to, t) };
        else [part, rest] = splitCubic(from, rest.c1, rest.c2, rest.to, t);
        done = cut;
      }
      const middle =
        part.type === "L"
          ? lerp(from, part.to, 0.5)
          : cubicAt(from, part.c1, part.c2, part.to, 0.5);
      if (isIn(middle)) {
        if (!open) parts.push((open = { ...sub, start: from, segments: [] }));
        open.segments.push(part);
      } else open = null;
      from = part.to;
    }
  }
  if (!sub.closed || parts.length === 0) return parts;
  // one outline again, with straight edges along the cut
  const [whole, ...others] = parts;
  for (const { start, segments } of others) {
    whole.segments.push({ type: "L", to: start });
    for (const seg of segments) whole.segments.push(seg);
  }
  return [whole];
}

/**
 * A drawing seen through a projective map. Outlines are `scale` times as thick
 * at the map's origin, and get thinner with distance from there.
 */
export function mapProjective(
  geometry: Geometry,
  m: Projective,
  scale: number,
): Geometry {
  const room = { left: MAX_EXACT_POINTS - pointCount(geometry) };
  const out: Geometry = [];
  for (const piece of geometry) {
    const mapped: Piece = [];
    let weights = 0;
    let points = 0;
    for (const sub of piece.flatMap((s) => clip(m, s))) {
      let from = sub.start;
      const segments: Segment[] = [];
      weights += weightAt(m, from);
      points++;
      for (const seg of sub.segments) {
        if (seg.type === "L")
          segments.push({ type: "L", to: applyProjective(m, seg.to) });
        else for (const s of mapCubic(m, from, seg, room)) segments.push(s);
        from = seg.to;
        weights += weightAt(m, from);
        points++;
      }
      mapped.push({ ...sub, start: applyProjective(m, sub.start), segments });
    }
    if (mapped.length === 0) continue;
    const thickness = ((piece[0].strokeScale ?? 1) * scale * points) / weights;
    out.push(mapped.map((s) => ({ ...s, strokeScale: thickness })));
  }
  return out;
}
