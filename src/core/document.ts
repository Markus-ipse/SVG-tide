import { Field, ParamValue, Params } from "../modifiers/types";
import { getModifier } from "../modifiers";
import { getEffect } from "../effects";
import { isHexColor } from "../effects/types";
import { Piece, PieceDepth, Segment, Subpath, pointCount } from "./geometry";
import { DEFAULT_FONT, isFontId } from "./fonts";
import {
  MAX_VIEW_DISTANCE,
  MIN_VIEW_DISTANCE,
  Perspective,
  defaultPerspective,
} from "./perspective";
import { createId } from "./random";
import { MAX_TEXT_LENGTH } from "./text";
import { MAX_SPLINE_POINTS, MIN_SPLINE_POINTS, SplinePoint } from "./spline";
import { Shape } from "./shapes";
import { Vec } from "./vec";

export interface Style {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  opacity: number;
}

export interface ModifierInstance {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  expanded: boolean;
  params: Record<string, ParamValue>;
}

/** An effect in an object's effect list: same fields as a modifier instance. */
export type EffectInstance = ModifierInstance;

export interface SceneObject {
  id: string;
  name: string;
  visible: boolean;
  /** Position of the object's origin on the canvas. */
  x: number;
  y: number;
  /** Degrees, clockwise, around the origin. */
  rotation: number;
  shape: Shape;
  style: Style;
  /** Evaluated top to bottom, exactly like Blender's modifier stack. */
  modifiers: ModifierInstance[];
  /**
   * Look of the finished object (blur, shadow, …), applied after the
   * modifier stack as one SVG filter; same shape as a modifier instance.
   */
  effects: EffectInstance[];
}

export interface Doc {
  width: number;
  height: number;
  background: string | null;
  perspective: Perspective;
  /** Back to front. */
  objects: SceneObject[];
}

export const DEFAULT_STYLE: Style = {
  fill: "#38bdf8",
  stroke: "#0f172a",
  strokeWidth: 2,
  opacity: 1,
};

/** Text reads better filled and without an outline. */
export const TEXT_STYLE: Style = {
  fill: "#0f172a",
  stroke: null,
  strokeWidth: 2,
  opacity: 1,
};

export const emptyDoc = (): Doc => ({
  width: 800,
  height: 600,
  background: "#ffffff",
  perspective: defaultPerspective(800, 600),
  objects: [],
});

/** Most drawn points (paths and curves) a loaded document may hold in total. */
export const MAX_DOC_POINTS = 500000;

const finite = (v: unknown, fallback: number, min = -1e6, max = 1e6) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : fallback;
const text = (v: unknown, fallback: string) =>
  typeof v === "string" ? v.slice(0, 200) : fallback;
const color = (v: unknown, fallback: string | null) =>
  v === null ? null : typeof v === "string" ? v.slice(0, 64) : fallback;
type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null;

function parsePoint(v: unknown): Vec | null {
  if (!isRecord(v)) return null;
  const x = finite(v.x, NaN);
  const y = finite(v.y, NaN);
  return Number.isNaN(x) || Number.isNaN(y) ? null : { x, y };
}

function parseDepth(v: Raw): PieceDepth {
  const near = finite(v.near, 0);
  return {
    near,
    far: Math.max(near, finite(v.far, near)),
    shade: finite(v.shade, 0, 0, 1),
    open: v.open === true,
  };
}

function parseSubpath(v: unknown): Subpath | null {
  if (!isRecord(v) || !Array.isArray(v.segments)) return null;
  const start = parsePoint(v.start);
  if (!start) return null;
  const segments: Segment[] = [];
  for (const raw of v.segments) {
    if (!isRecord(raw)) return null;
    const to = parsePoint(raw.to);
    if (!to) return null;
    if (raw.type === "L") segments.push({ type: "L", to });
    else if (raw.type === "C") {
      const c1 = parsePoint(raw.c1);
      const c2 = parsePoint(raw.c2);
      if (!c1 || !c2) return null;
      segments.push({ type: "C", c1, c2, to });
    } else return null;
  }
  return {
    start,
    segments,
    closed: v.closed === true,
    ...(isRecord(v.depth) ? { depth: parseDepth(v.depth) } : {}),
    ...(isRecord(v.side)
      ? {
          side: {
            amount: finite(v.side.amount, 0, 0, 1),
            light: finite(v.side.light, 0, -1, 1),
          },
        }
      : {}),
  };
}

function parseShape(v: unknown): Shape | null {
  if (!isRecord(v)) return null;
  switch (v.kind) {
    case "rect":
      return {
        kind: "rect",
        x: finite(v.x, 0),
        y: finite(v.y, 0),
        width: finite(v.width, 100, 0),
        height: finite(v.height, 100, 0),
        radius: finite(v.radius, 0, 0),
      };
    case "ellipse":
      return {
        kind: "ellipse",
        cx: finite(v.cx, 0),
        cy: finite(v.cy, 0),
        rx: finite(v.rx, 50, 0),
        ry: finite(v.ry, 50, 0),
      };
    case "polygon":
      return {
        kind: "polygon",
        cx: finite(v.cx, 0),
        cy: finite(v.cy, 0),
        rx: finite(v.rx, 50, 0),
        ry: finite(v.ry, 50, 0),
        sides: Math.round(finite(v.sides, 6, 3, 64)),
        inset: finite(v.inset, 0, 0, 0.95),
      };
    case "path": {
      if (!Array.isArray(v.pieces)) return null;
      const pieces: Piece[] = [];
      for (const piece of v.pieces) {
        if (!Array.isArray(piece)) return null;
        const subpaths = piece.map(parseSubpath);
        if (subpaths.some((s) => s === null)) return null;
        pieces.push(subpaths as Subpath[]);
      }
      return { kind: "path", pieces };
    }
    case "spline": {
      if (!Array.isArray(v.points)) return null;
      const points: SplinePoint[] = [];
      for (const raw of v.points.slice(0, MAX_SPLINE_POINTS)) {
        const p = parsePoint(raw);
        if (!p) return null;
        points.push({ ...p, corner: isRecord(raw) && raw.corner === true });
      }
      if (points.length < MIN_SPLINE_POINTS) return null;
      return {
        kind: "spline",
        points,
        closed: v.closed === true && points.length >= 3,
        smoothness: finite(v.smoothness, 1, 0, 2),
      };
    }
    case "text": {
      const int = (x: unknown, fallback: number, min: number, max: number) =>
        Math.round(finite(x, fallback, min, max));
      return {
        kind: "text",
        text:
          typeof v.text === "string" ? v.text.slice(0, MAX_TEXT_LENGTH) : "",
        font: isFontId(v.font) ? v.font : DEFAULT_FONT,
        size: finite(v.size, 48, 1, 5000),
        x: finite(v.x, 0),
        y: finite(v.y, 0),
        align: v.align === "start" || v.align === "end" ? v.align : "middle",
        letterSpacing: finite(v.letterSpacing, 0, -1, 5),
        lineHeight: finite(v.lineHeight, 1.2, 0.5, 5),
        stretch: finite(v.stretch, 1, 0.05, 20),
        start: int(v.start, 1, -1e6, 1e6),
        step: int(v.step, 1, -1e6, 1e6),
        wrap: int(v.wrap, 0, 0, 1e6),
        digits: int(v.digits, 1, 1, 10),
      };
    }
    default:
      return null;
  }
}

/** A modifier or effect, validated against its definition's fields. */
interface ItemDef {
  label: string;
  fields: Field<Params>[];
  /** Fresh default params, overwritten field by field from the input. */
  params: Params;
}

function parseStackItem(
  v: unknown,
  lookup: (type: string) => ItemDef | undefined,
): ModifierInstance | null {
  if (!isRecord(v) || typeof v.type !== "string") return null;
  const def = lookup(v.type);
  if (!def) return null;
  const raw = isRecord(v.params) ? v.params : {};
  const params = def.params;
  for (const field of def.fields) {
    const value = raw[field.key];
    if (field.type === "number") {
      const n = finite(value, Number(params[field.key]), field.min, field.max);
      params[field.key] = field.integer ? Math.round(n) : n;
    } else if (field.type === "boolean") {
      if (typeof value === "boolean") params[field.key] = value;
    } else if (field.type === "color") {
      if (isHexColor(value)) params[field.key] = value;
    } else if (field.options.some((o) => o.value === value)) {
      params[field.key] = value as string;
    }
  }
  return {
    id: createId(),
    type: v.type,
    name: text(v.name, def.label),
    enabled: v.enabled !== false,
    expanded: v.expanded !== false,
    params,
  };
}

const parseModifier = (v: unknown) =>
  parseStackItem(v, (type) => {
    const def = getModifier(type);
    return (
      def && {
        label: def.label,
        fields: def.fields,
        params: def.defaults({ minX: 0, minY: 0, maxX: 0, maxY: 0 }),
      }
    );
  });

const parseEffect = (v: unknown) =>
  parseStackItem(v, (type) => {
    const def = getEffect(type);
    return (
      def && { label: def.label, fields: def.fields, params: def.defaults() }
    );
  });

function parsePerspective(
  v: unknown,
  width: number,
  height: number,
): Perspective {
  const base = defaultPerspective(width, height);
  if (!isRecord(v)) return base;
  return {
    enabled: v.enabled === true,
    x: finite(v.x, base.x),
    y: finite(v.y, base.y),
    distance: finite(
      v.distance,
      base.distance,
      MIN_VIEW_DISTANCE,
      MAX_VIEW_DISTANCE,
    ),
  };
}

/**
 * Rebuild a document from untrusted data (a project file or localStorage),
 * keeping only well-formed parts. Returns null if it is not a document at all.
 */
export function parseDoc(value: unknown): Doc | null {
  if (!isRecord(value) || !Array.isArray(value.objects)) return null;
  const objects: SceneObject[] = [];
  let points = 0;
  for (const raw of value.objects.slice(0, 5000)) {
    if (!isRecord(raw)) continue;
    const shape = parseShape(raw.shape);
    if (!shape) continue;
    // drawn paths carry their own points; past the budget, drop the rest
    // rather than freeze the tab on a huge or hostile file
    points +=
      shape.kind === "spline"
        ? shape.points.length
        : shape.kind === "path"
          ? pointCount(shape.pieces)
          : 0;
    if (points > MAX_DOC_POINTS) break;
    const style = isRecord(raw.style) ? raw.style : {};
    objects.push({
      id: createId(),
      name: text(raw.name, "Object"),
      visible: raw.visible !== false,
      x: finite(raw.x, 0),
      y: finite(raw.y, 0),
      rotation: finite(raw.rotation, 0),
      shape,
      style: {
        fill: color(style.fill, DEFAULT_STYLE.fill),
        stroke: color(style.stroke, DEFAULT_STYLE.stroke),
        strokeWidth: finite(style.strokeWidth, 2, 0, 200),
        opacity: finite(style.opacity, 1, 0, 1),
      },
      modifiers: (Array.isArray(raw.modifiers)
        ? raw.modifiers.slice(0, 100)
        : []
      )
        .map(parseModifier)
        .filter((m): m is ModifierInstance => m !== null),
      effects: (Array.isArray(raw.effects) ? raw.effects.slice(0, 50) : [])
        .map(parseEffect)
        .filter((e): e is EffectInstance => e !== null),
    });
  }
  const width = Math.round(finite(value.width, 800, 1, 10000));
  const height = Math.round(finite(value.height, 600, 1, 10000));
  return {
    width,
    height,
    background: color(value.background, "#ffffff"),
    perspective: parsePerspective(value.perspective, width, height),
    objects,
  };
}
