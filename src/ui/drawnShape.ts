import { polyline } from "../core/geometry";
import {
  Perspective,
  Plane,
  clearOfEdge,
  distanceOf,
  offEdge,
  planePoint,
  slide,
} from "../core/perspective";
import { Shape } from "../core/shapes";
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

/** A shape that ends this much nearer than it starts is measured where it ends. */
const MUCH_NEARER = 4;
/** An object's origin can be this many times as far off as its nearest corner. */
const FAR_OFF = 10;

/**
 * The same on a plane of the perspective: `b` is where the pointer is on the
 * canvas. A start within `tolerance` of where the plane is seen edge-on, like the
 * horizon for a floor, belongs to the side that it is dragged to.
 */
export function shapeOnPlane(
  perspective: Perspective,
  tool: Tool,
  plane: Plane,
  a: Vec,
  b: Vec,
  constrain: boolean,
  tolerance: number,
) {
  const reach = Math.abs(offEdge(perspective, plane, b) ?? 0);
  const room = Math.max(1, reach / 500);
  const from = clearOfEdge(perspective, plane, a, room, b, tolerance);
  const start = { ...from, plane, scale: 1 };
  const end = planePoint(perspective, start, b);
  const distanceAt = (p: Vec) =>
    distanceOf(perspective, start, scale(p, start.scale));
  // whole units at a start that is far away would be big steps for the pointer
  const last = distanceAt(end);
  if (last < 1 / MUCH_NEARER) start.scale = last;
  const { x, y, shape } = draggedShape(
    tool,
    { x: 0, y: 0 },
    snap(scale(end, 1 / start.scale)),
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
