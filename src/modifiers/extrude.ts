import {
  Geometry,
  Piece,
  Segment,
  SideShade,
  Subpath,
  cubicAt,
  explicitSegments,
  mapGeometry,
  pointCount,
  splitCubic,
} from "../core/geometry";
import { Scene, depthScale } from "../core/perspective";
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
} from "../core/vec";
import { MAX_PIECES, MAX_POINTS, defineModifier } from "./types";

/** Outline edges meeting at less than this (cosine of 20°) are one smooth side. */
const SMOOTH = Math.cos((20 * Math.PI) / 180);

/** Most sides to put in exact back-to-front order; beyond it, nearest-point order is used. */
const MAX_SORTED = 500;

/** Steps used to look for silhouettes on a curve and to measure it. */
const STEPS = 16;

/** Most line pieces (curves count as STEPS) to check for self-crossing outlines. */
const MAX_CHORDS = 2000;

/** A stretch of outline. */
interface Stretch {
  from: Vec;
  seg: Segment;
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
 * there; stretches that end up inside the shape are left out.
 */
function stretches(piece: Piece): Stretch[][] {
  const outlines = piece.map((outline) => {
    let from = outline.start;
    return explicitSegments(outline).map((seg) => {
      const item = { from, seg };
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
    list.flatMap(({ from, seg, id }): Stretch[] => {
      if (!piece[i].closed) return [{ from, seg, outward: 1 }];
      const own = bySegment.get(id)!;
      return cutSegment(from, seg, cuts.get(id) ?? []).flatMap((part) => {
        const outward = outsideAt(own, (part.t0 + part.t1) / 2, chords);
        return outward ? [{ from: part.from, seg: part.seg, outward }] : [];
      });
    }),
  );
}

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
  for (const { from: start, seg, outward } of outline) {
    if (seg.type === "L") {
      const length = distance(start, seg.to);
      if (length < 1e-9) continue;
      const side = cross(sub(seg.to, start), sub(start, vanishing)) / length;
      // seen edge-on: a wall without any width
      if (Math.abs(side) < 1e-6) continue;
      const facing = side * outward > 0 ? 1 : -1;
      spans.push({ from: start, seg, outward, facing });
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
          outward,
          facing: side * outward > 0 ? 1 : -1,
        });
    }
  }
  return spans;
}

/** Join spans into walls, so only real corners and silhouettes get an edge. */
function joinSpans(spans: Span[], closed: boolean): Wall[] {
  if (spans.length === 0) return [];
  const joins = (a: Span, b: Span) =>
    a.facing === b.facing &&
    a.outward === b.outward &&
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
    else walls[0].spans.unshift(...walls.pop()!.spans);
  }
  return walls;
}

/** The wall between a stretch of outline and the same stretch further away. */
function wallPiece(wall: Wall, back: (p: Vec) => Vec, side: SideShade): Piece {
  const { spans, closed } = wall;
  const start = spans[0].from;
  const end = spans[spans.length - 1].seg.to;
  const front = spans.map((s) => s.seg);
  const reversed = [...spans].reverse().map(
    ({ from, seg }): Segment =>
      seg.type === "L"
        ? { type: "L", to: back(from) }
        : {
            type: "C",
            c1: back(seg.c2),
            c2: back(seg.c1),
            to: back(from),
          },
  );
  if (closed)
    // a ring: the far outline runs the other way, so the middle stays open
    return [
      { start, segments: front, closed: true, side },
      { start: back(end), segments: reversed, closed: true, side },
    ];
  return [
    {
      start,
      segments: [...front, { type: "L", to: back(end) }, ...reversed],
      closed: true,
      side,
    },
  ];
}

/** Light from the upper left of the page: tops are bright, undersides dark. */
const LIGHT: Vec = unit({ x: -1, y: -2 });

/** How much the side of a wall that is in view faces the light, -1 to 1. */
function wallLight(wall: Wall, scene: Scene): number {
  if (wall.closed) return 0;
  const { spans } = wall;
  const along = sub(spans[spans.length - 1].seg.to, spans[0].from);
  const side = spans[0].outward * spans[0].facing;
  const normal = unit({ x: along.y * side, y: -along.x * side });
  const onPage = applyMat(rotation(scene.rotation), normal);
  return dot(onPage, LIGHT);
}

/** A wall's outline as seen from the vanishing point: an angle range with a distance at each angle. */
interface Profile {
  piece: Piece;
  points: Vec[];
  angles: number[];
  from: number;
  to: number;
  nearest: number;
}

function profile(piece: Piece, wall: Wall, vanishing: Vec): Profile {
  const points = [sub(wall.spans[0].from, vanishing)];
  for (const { from, seg } of wall.spans)
    for (const p of samples(from, seg)) points.push(sub(p, vanishing));
  // one wall never doubles back as seen from the vanishing point, so the
  // angle runs steadily one way
  const angles = [Math.atan2(points[0].y, points[0].x)];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    angles.push(angles[i - 1] + Math.atan2(cross(a, b), dot(a, b)));
  }
  const last = angles[angles.length - 1];
  return {
    piece,
    points,
    angles,
    from: Math.min(angles[0], last),
    to: Math.max(angles[0], last),
    nearest: points.reduce((d, p) => Math.min(d, Math.hypot(p.x, p.y)), 1e9),
  };
}

/** Distance from the vanishing point to the wall in direction `angle`. */
function reach(p: Profile, angle: number): number {
  const rising = p.angles[p.angles.length - 1] > p.angles[0];
  let i = 1;
  while (
    i < p.angles.length - 1 &&
    (rising ? p.angles[i] < angle : p.angles[i] > angle)
  )
    i++;
  const a = p.points[i - 1];
  const step = sub(p.points[i], a);
  const slope = cross({ x: Math.cos(angle), y: Math.sin(angle) }, step);
  return Math.abs(slope) < 1e-9 ? Math.hypot(a.x, a.y) : cross(a, step) / slope;
}

/** Whether `a` is behind `b` where one hides the other. */
function isBehind(a: Profile, b: Profile): boolean {
  const turn = Math.PI * 2;
  // bring a's angles within a turn of b's
  const first = Math.ceil((b.from - a.to) / turn) * turn;
  for (let shift = first; a.from + shift < b.to; shift += turn) {
    const lo = Math.max(a.from + shift, b.from);
    const hi = Math.min(a.to + shift, b.to);
    if (hi - lo < 1e-6) continue;
    const middle = (lo + hi) / 2;
    return reach(a, middle - shift) > reach(b, middle) + 1e-6;
  }
  return false;
}

/**
 * Back to front. Looking into the page, the view line through a point drifts
 * away from the vanishing point as it goes deeper, so of two walls in the same
 * direction the one closest to the vanishing point hides the other.
 */
function paintOrder(walls: Profile[]): Piece[] {
  const rough = [...walls].sort((a, b) => b.nearest - a.nearest);
  if (rough.length > MAX_SORTED) return rough.map((w) => w.piece);
  const out: Piece[] = [];
  const seen = new Set<Profile>();
  const paint = (wall: Profile) => {
    seen.add(wall);
    for (const other of rough)
      if (!seen.has(other) && isBehind(other, wall)) paint(other);
    out.push(wall.piece);
  };
  for (const wall of rough) if (!seen.has(wall)) paint(wall);
  return out;
}

export const MAX_DEPTH = 1000000;

export const extrude = defineModifier({
  type: "extrude",
  label: "Extrude",
  description: "Give the shape depth towards the vanishing point",
  usesScene: true,
  defaults: () => ({ depth: 100, shade: 0.25, open: false }),
  apply(geometry, p, _copy, scene) {
    // without a document around it there is no vanishing point to aim at
    if (!scene || p.depth <= 0) return geometry;
    // the result has up to four times the points; check before the work
    if (pointCount(geometry) * 4 > MAX_POINTS) return geometry;
    const k = depthScale(p.depth, scene.distance);
    const back = (v: Vec) => lerp(scene.vanishing, v, k);

    const walls: Profile[] = [];
    for (const piece of geometry) {
      const outlines = stretches(piece);
      for (const [i, outline] of piece.entries()) {
        const spans = splitByFacing(outlines[i], scene.vanishing);
        for (const wall of joinSpans(spans, outline.closed)) {
          // the far side of a solid shape is hidden behind its front; an open
          // line is a thin sheet, seen from either side
          if (outline.closed && !p.open && wall.spans[0].facing < 0) continue;
          const light = wallLight(wall, scene);
          const side = wallPiece(wall, back, { amount: p.shade, light });
          walls.push(profile(side, wall, scene.vanishing));
        }
      }
    }
    const sides = paintOrder(walls);
    const out = p.open
      ? [...mapGeometry(geometry, back), ...sides]
      : [...sides, ...geometry];
    return out.length > MAX_PIECES ? geometry : out;
  },
  fields: [
    { key: "depth", label: "Depth", type: "number", min: 0, max: MAX_DEPTH },
    {
      key: "shade",
      label: "Shade sides",
      type: "number",
      min: 0,
      max: 1,
      step: 0.01,
    },
    { key: "open", label: "Open front", type: "boolean" },
  ],
});
