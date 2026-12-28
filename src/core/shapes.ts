import {
  BBox,
  Geometry,
  Piece,
  Subpath,
  bboxHeight,
  bboxWidth,
  bounds,
  edgeCount,
  mapSubpath,
  polyline,
} from "./geometry";
import { remember } from "./remember";
import { SplineShape, splineSubpath } from "./spline";
import { TextShape, textBounds, textGeometry } from "./text";
import { Vec } from "./vec";

/** Base shapes, in the object's local coordinates (origin = object position). */
export type Shape =
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
    }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number }
  | {
      kind: "polygon";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      sides: number;
      /** 0 = regular polygon, towards 1 = increasingly spiky star */
      inset: number;
    }
  | { kind: "path"; pieces: Piece[] }
  | SplineShape
  | TextShape;

const KAPPA = 0.5522847498;

function rectSubpath(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): Subpath {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r < 1e-6) {
    return polyline(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      true,
      [0, 1, 2, 3],
    );
  }
  const k = r * KAPPA;
  const x2 = x + w;
  const y2 = y + h;
  return {
    start: { x: x + r, y },
    closed: true,
    edges: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
    segments: [
      { type: "L", to: { x: x2 - r, y } },
      {
        type: "C",
        c1: { x: x2 - r + k, y },
        c2: { x: x2, y: y + r - k },
        to: { x: x2, y: y + r },
      },
      { type: "L", to: { x: x2, y: y2 - r } },
      {
        type: "C",
        c1: { x: x2, y: y2 - r + k },
        c2: { x: x2 - r + k, y: y2 },
        to: { x: x2 - r, y: y2 },
      },
      { type: "L", to: { x: x + r, y: y2 } },
      {
        type: "C",
        c1: { x: x + r - k, y: y2 },
        c2: { x, y: y2 - r + k },
        to: { x, y: y2 - r },
      },
      { type: "L", to: { x, y: y + r } },
      {
        type: "C",
        c1: { x, y: y + r - k },
        c2: { x: x + r - k, y },
        to: { x: x + r, y },
      },
    ],
  };
}

function ellipseSubpath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): Subpath {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return {
    start: { x: cx + rx, y: cy },
    closed: true,
    segments: [
      {
        type: "C",
        c1: { x: cx + rx, y: cy + ky },
        c2: { x: cx + kx, y: cy + ry },
        to: { x: cx, y: cy + ry },
      },
      {
        type: "C",
        c1: { x: cx - kx, y: cy + ry },
        c2: { x: cx - rx, y: cy + ky },
        to: { x: cx - rx, y: cy },
      },
      {
        type: "C",
        c1: { x: cx - rx, y: cy - ky },
        c2: { x: cx - kx, y: cy - ry },
        to: { x: cx, y: cy - ry },
      },
      {
        type: "C",
        c1: { x: cx + kx, y: cy - ry },
        c2: { x: cx + rx, y: cy - ky },
        to: { x: cx + rx, y: cy },
      },
    ],
  };
}

function polygonSubpath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  inset: number,
): Subpath {
  const n = Math.max(3, Math.round(sides));
  const star = inset > 1e-6;
  const total = star ? n * 2 : n;
  const points: Vec[] = [];
  for (let i = 0; i < total; i++) {
    const angle = -Math.PI / 2 + (i / total) * Math.PI * 2;
    const k = star && i % 2 === 1 ? 1 - Math.min(inset, 0.95) : 1;
    points.push({
      x: cx + Math.cos(angle) * rx * k,
      y: cy + Math.sin(angle) * ry * k,
    });
  }
  // a side of a star is half of one; its second half keeps the number, and with
  // it the corner at the tip
  const edges = points.map((_, i) => (star ? i : i * 2 + 1));
  return polyline(points, true, edges);
}

/** Pieces whose edges are numbered; ones that were baked can have numbers already. */
const numbered = remember((pieces: Piece[]): Piece[] => {
  if (pieces.every((piece) => piece.every((sub) => sub.edges))) return pieces;
  let next = 0;
  return pieces.map((piece) =>
    piece.map((sub) => {
      const count = edgeCount(sub);
      const first = next;
      next += count;
      return sub.edges
        ? sub
        : { ...sub, edges: Array.from({ length: count }, (_, i) => first + i) };
    }),
  );
});

/** `index` is the copy number a numbered text (`#`) should show. */
export function shapeToGeometry(shape: Shape, index = 0): Geometry {
  switch (shape.kind) {
    case "rect":
      return [
        [
          rectSubpath(
            shape.x,
            shape.y,
            shape.width,
            shape.height,
            shape.radius,
          ),
        ],
      ];
    case "ellipse":
      return [[ellipseSubpath(shape.cx, shape.cy, shape.rx, shape.ry)]];
    case "polygon":
      return [
        [
          polygonSubpath(
            shape.cx,
            shape.cy,
            shape.rx,
            shape.ry,
            shape.sides,
            shape.inset,
          ),
        ],
      ];
    case "path":
      return numbered(shape.pieces);
    case "spline":
      return [[splineSubpath(shape)]];
    case "text":
      return textGeometry(shape, index);
  }
}

export const shapeBounds = (shape: Shape): BBox =>
  shape.kind === "text" ? textBounds(shape) : bounds(shapeToGeometry(shape));

/**
 * Whether the outline of a shape ends exactly where its box does, also after
 * `resizeShape`. A text has room around its letters, and a smooth curve bends
 * another way through moved points.
 */
export const fillsItsBox = (shape: Shape) =>
  shape.kind === "spline"
    ? shape.smoothness === 0 || shape.points.every((p) => p.corner)
    : shape.kind !== "text";

/** Stretch a shape so that its bounding box `from` becomes `to`. */
export function resizeShape(shape: Shape, from: BBox, to: BBox): Shape {
  const sx = bboxWidth(from) > 1e-9 ? bboxWidth(to) / bboxWidth(from) : 1;
  const sy = bboxHeight(from) > 1e-9 ? bboxHeight(to) / bboxHeight(from) : 1;
  const map = (p: Vec): Vec => ({
    x: to.minX + (p.x - from.minX) * sx,
    y: to.minY + (p.y - from.minY) * sy,
  });
  switch (shape.kind) {
    case "rect": {
      const p = map({ x: shape.x, y: shape.y });
      return {
        ...shape,
        x: p.x,
        y: p.y,
        width: shape.width * sx,
        height: shape.height * sy,
      };
    }
    case "ellipse":
    case "polygon": {
      const c = map({ x: shape.cx, y: shape.cy });
      return {
        ...shape,
        cx: c.x,
        cy: c.y,
        rx: shape.rx * sx,
        ry: shape.ry * sy,
      };
    }
    case "text": {
      // taller → bigger text; wider than that → horizontal stretch
      const size = Math.max(1, shape.size * sy);
      const a = map({ x: shape.x, y: shape.y });
      return {
        ...shape,
        x: a.x,
        y: a.y,
        size,
        stretch: Math.min(
          20,
          Math.max(0.05, (shape.stretch * sx * shape.size) / size),
        ),
      };
    }
    case "path":
      return {
        kind: "path",
        pieces: shape.pieces.map((piece) =>
          piece.map((sub) => mapSubpath(sub, map)),
        ),
      };
    case "spline":
      return {
        ...shape,
        points: shape.points.map((p) => ({ ...map(p), corner: p.corner })),
      };
  }
}

export const SHAPE_LABELS: Record<Shape["kind"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
  path: "Path",
  spline: "Path",
  text: "Text",
};
