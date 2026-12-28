import { Mat, Vec, applyMat, distance, lerp } from "./vec";

/**
 * Everything the modifier stack works on is plain path geometry.
 *
 * - a Subpath is one continuous outline made of lines and cubic béziers
 * - a Piece is a set of subpaths rendered as ONE <path> (so holes work)
 * - a Geometry is a list of pieces; modifiers that duplicate (mirror, array…)
 *   add pieces, so overlapping copies never cancel each other's fill
 */
export type Segment<P extends Vec = Vec> =
  | { type: "L"; to: P }
  | { type: "C"; c1: P; c2: P; to: P };

export interface Subpath<P extends Vec = Vec> {
  start: P;
  segments: Segment<P>[];
  closed: boolean;
  /**
   * For each segment (the closing line of a closed outline last) the edge of
   * the base shape it comes from, so that a side of an extruded shape stays the
   * same one whatever modifiers do to the outline. A corner that was rounded
   * off between edge 2 and the next is 2.5. Without it all of it is edge 0.
   */
  edges?: number[];
  // These describe the whole piece, which takes them from its first subpath.
  /** Where the piece is in depth, when it isn't flat on the page. */
  depth?: PieceDepth;
  /** Set on the sides of an extruded shape as drawn. */
  side?: SideShade;
  /** Outlines get thinner with distance: their width relative to the object's. */
  strokeScale?: number;
  /** Other pieces have its outline already: without a fill it isn't drawn. */
  isBacking?: boolean;
}

/**
 * The depth of a piece. Its points stay at the size they would have on the
 * page; perspective is applied when the finished stack is drawn
 * (`projectGeometry`).
 */
export interface PieceDepth {
  /** How far into the page its front is. Negative = towards the viewer. */
  near: number;
  /** How far its back is; more than `near` for an extruded shape. */
  far: number;
  /** Shading of the sides, 0–1. */
  shade?: number;
  /** Leave out the front to show the inside. */
  open?: boolean;
  /** The sides that look different from the others. */
  sides?: Sides;
}

/** What one side of an extruded shape has of its own. */
export interface SideLook {
  /** A "#rrggbb" colour instead of the object's fill. */
  fill?: string;
  hidden?: boolean;
}

/** By the edge the side is on (see `Subpath.edges`), or BACK. */
export type Sides = Record<string, SideLook>;

/** The key of the flat side at the far end, which is seen when the front is open. */
export const BACK = "back";

/** How a side is painted, next to the object's own style. */
export interface SideShade {
  /** Strength of the shading, 0–1. */
  amount: number;
  /** How much the side faces the light: -1 = away from it, 1 = straight at it. */
  light: number;
  /** Its own colour, before shading. */
  fill?: string;
  /** Which side it is, when the sides are taken apart to pick them. */
  key?: string;
  hidden?: boolean;
}

export type Piece<P extends Vec = Vec> = Subpath<P>[];
export type Geometry = Piece[];

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const bboxWidth = (b: BBox) => b.maxX - b.minX;
export const bboxHeight = (b: BBox) => b.maxY - b.minY;
export const bboxCenter = (b: BBox): Vec => ({
  x: (b.minX + b.maxX) / 2,
  y: (b.minY + b.maxY) / 2,
});

export function mapSubpath<P extends Vec>(
  sub: Subpath,
  fn: (p: Vec) => P,
): Subpath<P> {
  return {
    ...sub,
    start: fn(sub.start),
    segments: sub.segments.map((s) =>
      s.type === "L"
        ? { type: "L", to: fn(s.to) }
        : { type: "C", c1: fn(s.c1), c2: fn(s.c2), to: fn(s.to) },
    ),
  };
}

export const mapGeometry = (
  geometry: Geometry,
  fn: (p: Vec) => Vec,
): Geometry => geometry.map((piece) => piece.map((sub) => mapSubpath(sub, fn)));

/** Set the depth of every piece, from the depth it has. */
export const withDepth = (
  geometry: Geometry,
  fn: (depth: PieceDepth) => PieceDepth,
): Geometry =>
  geometry.map((piece) =>
    piece.map((sub) => ({
      ...sub,
      depth: fn(sub.depth ?? { near: 0, far: 0 }),
    })),
  );

/** The number of edges, with the line that closes an outline. */
export const edgeCount = ({ segments, closed }: Subpath) =>
  segments.length + (closed ? 1 : 0);

/**
 * The geometry with edge numbers everywhere, to use as a base shape: without
 * them all of an outline is edge 0.
 */
export const withEdges = (geometry: Geometry): Geometry =>
  geometry.map((piece) =>
    piece.map((sub) =>
      sub.edges
        ? sub
        : { ...sub, edges: Array.from({ length: edgeCount(sub) }, () => 0) },
    ),
  );

export const transformGeometry = (geometry: Geometry, m: Mat): Geometry =>
  mapGeometry(geometry, (p) => applyMat(m, p));

export const polyline = (
  points: Vec[],
  closed: boolean,
  edges?: number[],
): Subpath => ({
  start: points[0],
  segments: points.slice(1).map((to) => ({ type: "L", to })),
  closed,
  ...(edges && { edges }),
});

/** Segments including the implicit closing line of a closed subpath. */
export function explicitSegments(sub: Subpath): Segment[] {
  if (!sub.closed) return sub.segments;
  const last = sub.segments.length
    ? sub.segments[sub.segments.length - 1].to
    : sub.start;
  if (distance(last, sub.start) < 1e-9) return sub.segments;
  return [...sub.segments, { type: "L", to: sub.start }];
}

export function cubicAt(p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): Vec {
  const a = lerp(p0, c1, t);
  const b = lerp(c1, c2, t);
  const c = lerp(c2, p3, t);
  return lerp(lerp(a, b, t), lerp(b, c, t), t);
}

/** t values in (0, 1) where one coordinate of a cubic has an extremum. */
function cubicExtrema(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
): number[] {
  const a = p3 - 3 * p2 + 3 * p1 - p0;
  const b = 2 * (p2 - 2 * p1 + p0);
  const c = p1 - p0;
  const roots: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) roots.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      roots.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
    }
  }
  return roots.filter((t) => t > 0 && t < 1);
}

/** Exact bounding box (curve extrema, not just control points). */
export function bounds(geometry: Geometry): BBox {
  const box: BBox = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  const include = (p: Vec) => {
    if (p.x < box.minX) box.minX = p.x;
    if (p.x > box.maxX) box.maxX = p.x;
    if (p.y < box.minY) box.minY = p.y;
    if (p.y > box.maxY) box.maxY = p.y;
  };
  for (const piece of geometry) {
    for (const sub of piece) {
      let from = sub.start;
      include(from);
      for (const seg of sub.segments) {
        include(seg.to);
        if (seg.type === "C") {
          const ts = [
            ...cubicExtrema(from.x, seg.c1.x, seg.c2.x, seg.to.x),
            ...cubicExtrema(from.y, seg.c1.y, seg.c2.y, seg.to.y),
          ];
          for (const t of ts) include(cubicAt(from, seg.c1, seg.c2, seg.to, t));
        }
        from = seg.to;
      }
    }
  }
  if (box.minX === Infinity) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return box;
}

/** Split a cubic in two at `t`. */
export function splitCubic(
  p0: Vec,
  c1: Vec,
  c2: Vec,
  p3: Vec,
  t: number,
): [Extract<Segment, { type: "C" }>, Extract<Segment, { type: "C" }>] {
  const a = lerp(p0, c1, t);
  const b = lerp(c1, c2, t);
  const c = lerp(c2, p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const mid = lerp(d, e, t);
  return [
    { type: "C", c1: a, c2: d, to: mid },
    { type: "C", c1: e, c2: c, to: p3 },
  ];
}

function segmentLength(from: Vec, seg: Segment): number {
  if (seg.type === "L") return distance(from, seg.to);
  let length = 0;
  let prev = from;
  for (let i = 1; i <= 8; i++) {
    const p = cubicAt(from, seg.c1, seg.c2, seg.to, i / 8);
    length += distance(prev, p);
    prev = p;
  }
  return length;
}

/**
 * Turn a subpath into evenly-ish spaced points no further apart than
 * `maxLength`, with the `edges` for an outline through them. For closed
 * subpaths the start point is not repeated at the end.
 */
export function resample(
  sub: Subpath,
  maxLength: number,
): { points: Vec[]; edges?: number[] } {
  const step = Math.max(maxLength, 0.25);
  const points: Vec[] = [sub.start];
  const edges: number[] = [];
  let from = sub.start;
  explicitSegments(sub).forEach((seg, index) => {
    const n = Math.min(
      2000,
      Math.max(1, Math.ceil(segmentLength(from, seg) / step)),
    );
    for (let i = 1; i <= n; i++) {
      points.push(
        seg.type === "L"
          ? lerp(from, seg.to, i / n)
          : cubicAt(from, seg.c1, seg.c2, seg.to, i / n),
      );
      if (sub.edges) edges.push(sub.edges[index]);
    }
    from = seg.to;
  });
  if (sub.closed && points.length > 1) points.pop();
  return { points, edges: sub.edges && edges };
}

/** A smooth (Catmull-Rom) curve through the given points. */
export function smoothThrough(points: Vec[], closed: boolean): Subpath {
  const n = points.length;
  if (n < 3) return polyline(points, closed);
  const at = (i: number) =>
    closed
      ? points[((i % n) + n) % n]
      : points[Math.min(n - 1, Math.max(0, i))];
  const segments: Segment[] = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    segments.push({
      type: "C",
      c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      to: p2,
    });
  }
  return { start: points[0], segments, closed };
}

const num = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};
const pt = (p: Vec) => `${num(p.x)} ${num(p.y)}`;

/** SVG path data for one piece. */
export function pathData(piece: Piece): string {
  return piece
    .map((sub) => {
      const parts = [`M${pt(sub.start)}`];
      for (const seg of sub.segments) {
        parts.push(
          seg.type === "L"
            ? `L${pt(seg.to)}`
            : `C${pt(seg.c1)} ${pt(seg.c2)} ${pt(seg.to)}`,
        );
      }
      if (sub.closed) parts.push("Z");
      return parts.join("");
    })
    .join("");
}

/** Total outline length of every subpath, closing edges included. */
export function geometryLength(geometry: Geometry): number {
  let length = 0;
  for (const piece of geometry)
    for (const sub of piece) {
      let from = sub.start;
      for (const seg of explicitSegments(sub)) {
        length += segmentLength(from, seg);
        from = seg.to;
      }
    }
  return length;
}

export const pointCount = (geometry: Geometry) =>
  geometry.reduce(
    (total, piece) =>
      total + piece.reduce((n, sub) => n + 1 + sub.segments.length, 0),
    0,
  );
