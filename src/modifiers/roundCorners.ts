import { Segment, Subpath, explicitSegments } from "../core/geometry";
import { Vec, distance, lerp } from "../core/vec";
import { defineModifier } from "./types";

const HANDLE = 0.5523;

/** Round every corner where two straight segments meet. */
function roundSubpath(sub: Subpath, radius: number): Subpath {
  const segments = explicitSegments(sub);
  const n = segments.length;
  if (n < 2) return sub;
  const fromOf = (i: number) => (i === 0 ? sub.start : segments[i - 1].to);

  // How much of each line segment's end/start gets replaced by a curve.
  const cut = (i: number) => {
    const length = distance(fromOf(i), segments[i].to);
    return Math.min(radius, length / 2);
  };
  const isCorner = (i: number) => {
    // corner at the end point of segment i
    const next = i + 1 < n ? i + 1 : sub.closed ? 0 : -1;
    return next >= 0 && segments[i].type === "L" && segments[next].type === "L";
  };

  const out: Segment[] = [];
  const edges: number[] = [];
  const add = (seg: Segment, edge = 0) => {
    out.push(seg);
    edges.push(edge);
  };
  const startsRounded = sub.closed && isCorner(n - 1);
  let start: Vec = sub.start;
  if (startsRounded) {
    const d = Math.min(cut(n - 1), cut(0));
    const length = distance(sub.start, segments[0].to);
    start =
      length > 0 ? lerp(sub.start, segments[0].to, d / length) : sub.start;
  }

  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const edge = sub.edges?.[i];
    if (!isCorner(i)) {
      add(seg, edge);
      continue;
    }
    const next = segments[(i + 1) % n];
    const corner = seg.to;
    const from = fromOf(i);
    const lenIn = distance(from, corner);
    const lenOut = distance(corner, next.to);
    if (lenIn < 1e-9 || lenOut < 1e-9) {
      add(seg, edge);
      continue;
    }
    const d = Math.min(cut(i), cut((i + 1) % n));
    const a = lerp(corner, from, d / lenIn);
    const b = lerp(corner, next.to, d / lenOut);
    add({ type: "L", to: a }, edge);
    const isInside = edge === undefined || edge === sub.edges?.[(i + 1) % n];
    add(
      {
        type: "C",
        c1: lerp(a, corner, HANDLE),
        c2: lerp(b, corner, HANDLE),
        to: b,
      },
      isInside ? edge : edge + 0.5,
    );
  }

  if (startsRounded) {
    // The last curve ends where the path now starts.
    out[out.length - 1] = { ...out[out.length - 1], to: start };
  }
  return { ...sub, start, segments: out, edges: sub.edges && edges };
}

export const roundCorners = defineModifier({
  type: "roundCorners",
  label: "Round Corners",
  description: "Soften sharp corners between straight edges",
  defaults: () => ({ radius: 12 }),
  apply(geometry, p) {
    if (p.radius <= 0) return geometry;
    return geometry.map((piece) =>
      piece.map((sub) => roundSubpath(sub, p.radius)),
    );
  },
  fields: [
    { key: "radius", label: "Radius", type: "number", min: 0, max: 1000 },
  ],
});
