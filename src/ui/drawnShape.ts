import { BBox, polyline } from "../core/geometry";
import {
  DRAWN_REACH,
  Perspective,
  Placement,
  Plane,
  areOnPlane,
  clearOfEdge,
  distanceOf,
  nearestOn,
  offEdge,
  ontoPlane,
  placeOn,
  planeIn,
  planePoint,
  poseOf,
  reachFrom,
  slide,
} from "../core/perspective";
import { Shape, shapeBounds } from "../core/shapes";
import { Vec, distance, lerp, scale } from "../core/vec";
import { Tool } from "../state/store";

export const snap = (p: Vec): Vec => ({
  x: Math.round(p.x),
  y: Math.round(p.y),
});

/**
 * Shape + position for a shape dragged out from `a` to `b`. Its origin is in
 * its middle, unless `originFor` picks another spot by its middle and corners.
 */
export function draggedShape(
  tool: Tool,
  a: Vec,
  b: Vec,
  constrain: boolean,
  originFor: (middle: Vec, corners: Vec[]) => Vec = (middle) => middle,
): Vec & { shape: Shape } {
  if (tool === "line") {
    let end = b;
    if (constrain) {
      const angle =
        Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) *
        (Math.PI / 4);
      const length = distance(a, b);
      end = {
        x: a.x + Math.cos(angle) * length,
        y: a.y + Math.sin(angle) * length,
      };
    }
    const cx = (a.x + end.x) / 2;
    const cy = (a.y + end.y) / 2;
    const shape: Shape = {
      kind: "path",
      pieces: [
        [
          polyline(
            [
              { x: a.x - cx, y: a.y - cy },
              { x: end.x - cx, y: end.y - cy },
            ],
            false,
          ),
        ],
      ],
    };
    return { x: cx, y: cy, shape };
  }
  let w = Math.abs(b.x - a.x);
  let h = Math.abs(b.y - a.y);
  if (constrain) w = h = Math.max(w, h);
  const middle = {
    x: a.x + (Math.sign(b.x - a.x) || 1) * (w / 2),
    y: a.y + (Math.sign(b.y - a.y) || 1) * (h / 2),
  };
  const corners = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => ({
      x: middle.x + (sx * w) / 2,
      y: middle.y + (sy * h) / 2,
    })),
  );
  const { x, y } = originFor(middle, corners);
  const cx = middle.x - x;
  const cy = middle.y - y;
  if (tool === "rect")
    return {
      x,
      y,
      shape: {
        kind: "rect",
        x: cx - w / 2,
        y: cy - h / 2,
        width: w,
        height: h,
        radius: 0,
      },
    };
  const round = { cx, cy, rx: w / 2, ry: h / 2 };
  return {
    x,
    y,
    shape:
      tool === "ellipse"
        ? { kind: "ellipse", ...round }
        : { kind: "polygon", ...round, sides: 6, inset: 0 },
  };
}

/** The box that a shape was drawn in; most polygons are narrower than that. */
const drawnBox = (shape: Shape): BBox =>
  shape.kind === "polygon"
    ? {
        minX: shape.cx - shape.rx,
        minY: shape.cy - shape.ry,
        maxX: shape.cx + shape.rx,
        maxY: shape.cy + shape.ry,
      }
    : shapeBounds(shape);

/**
 * Whether a drawn shape has a size and a corner of its box at `p` on the canvas.
 * Beyond the horizon, for example, a shape on a floor can't follow.
 */
export function endsAt(
  perspective: Perspective,
  { shape, ...at }: Omit<Placement, "rotation"> & { shape: Shape },
  p: Vec,
) {
  const { minX, minY, maxX, maxY } = drawnBox(shape);
  const { toCanvas } = poseOf(perspective, { ...at, rotation: 0 });
  return (
    Math.min(maxX - minX, maxY - minY) > 1e-3 &&
    [minX, maxX].some((x) =>
      [minY, maxY].some((y) => distance(toCanvas({ x, y }), p) < 1e-3),
    )
  );
}

/** A shape that ends this much nearer than it starts is measured where it ends. */
const MUCH_NEARER = 4;
/** An object's origin can be this many times as far off as its nearest corner. */
const FAR_OFF = 10;

/**
 * Where something starts that is drawn from `a` to `b` on the canvas. Within
 * `tolerance` of where the plane is seen edge-on, like the horizon for a floor,
 * it belongs to the side that it is dragged to.
 */
export function startOn(
  perspective: Perspective,
  plane: Plane,
  a: Vec,
  b: Vec,
  tolerance: number,
): Vec {
  const reach = Math.abs(offEdge(perspective, plane, b) ?? 0);
  const room = Math.max(1, reach / DRAWN_REACH);
  return clearOfEdge(perspective, plane, a, room, b, tolerance);
}

/** A point that is drawn after others, or the spot closest to it on their plane. */
export const afterOthers = (
  perspective: Perspective,
  plane: Plane,
  others: Vec[],
  p: Vec,
  from?: Vec,
): Vec => {
  if (!others.length) return p;
  const o = { plane, ...nearestOn(perspective, plane, others) };
  return ontoPlane(perspective, o, p, reachFrom(perspective, o), from);
};

/**
 * The same on a plane of the perspective: `b` is where the pointer is on the
 * canvas. Sizes are whole units, unless it has to end exactly at `b`; a line
 * always does.
 */
export function shapeOnPlane(
  perspective: Perspective,
  tool: Tool,
  plane: Plane,
  a: Vec,
  b: Vec,
  constrain: boolean,
  tolerance: number,
  isExact = false,
) {
  const from = startOn(perspective, plane, a, b, tolerance);
  if (tool === "line" && planeIn(perspective, plane) !== "page") {
    const end = afterOthers(perspective, plane, [from], b);
    const { points, ...at } = placeOn(perspective, plane, [from, end]);
    const shape: Shape = { kind: "path", pieces: [[polyline(points, false)]] };
    return { ...at, shape };
  }
  const start = { ...from, plane, scale: 1 };
  const end = planePoint(perspective, start, b);
  const distanceAt = (p: Vec) =>
    distanceOf(perspective, start, scale(p, start.scale));
  // whole units at a start that is far away would be big steps for the pointer
  const last = distanceAt(end);
  if (last < 1 / MUCH_NEARER) start.scale = last;
  const to = scale(end, 1 / start.scale);
  const { x, y, shape } = draggedShape(
    tool,
    { x: 0, y: 0 },
    isExact ? to : snap(to),
    constrain,
    (middle, corners) => {
      const far = distanceAt(middle);
      // A square can be a lot longer than what was dragged, and its middle beside
      // or behind the viewer. Then the origin goes closer to where it started.
      const least = Math.min(1, last) / 2;
      if (far < least)
        return lerp(middle, { x: 0, y: 0 }, (least - far) / (1 - far));
      // What is much nearer than the origin is cut off, so for a shape that
      // reaches far away the origin goes closer to its nearest corner.
      const [near, corner] = corners
        .map((p) => [distanceAt(p), p] as const)
        .reduce((best, c) => (c[0] < best[0] ? c : best));
      // that one can even be behind the viewer
      const most = Math.max(near * FAR_OFF, Math.min(1, last));
      return far > most
        ? lerp(middle, corner, (far - most) / (far - near))
        : middle;
    },
  );
  const by = scale({ x, y }, start.scale);
  return { ...slide(perspective, start, by), shape };
}

/**
 * A path through points on the canvas, with corners there or smooth. They can be
 * on both sides of the horizon when the plane or the perspective was changed
 * while drawing; then it stays flat on the page.
 */
export function drawnPath(
  perspective: Perspective,
  chosen: Plane,
  points: Vec[],
  isSmooth: boolean,
  closed: boolean,
): Placement & { shape: Shape } {
  const plane = areOnPlane(perspective, chosen, points) ? chosen : "page";
  const { points: local, ...at } = placeOn(perspective, plane, points);
  return {
    ...at,
    rotation: 0,
    plane,
    shape: {
      kind: "spline",
      points: local.map((p) => ({ ...p, corner: !isSmooth })),
      closed,
      smoothness: 1,
    },
  };
}
