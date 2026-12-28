import {
  BBox,
  Geometry,
  Sides,
  geometryLength,
  pointCount,
} from "../core/geometry";
import { Vec } from "../core/vec";

export type ParamValue = number | boolean | string | Sides;
export type Params = Record<string, ParamValue>;

interface FieldBase<P> {
  key: keyof P & string;
  label: string;
  /** Hide the field when it is irrelevant for the current params or document. */
  visible?: (params: P, doc: { perspective: boolean }) => boolean;
}

export type Field<P> =
  | (FieldBase<P> & {
      type: "number";
      min?: number;
      max?: number;
      step?: number;
      integer?: boolean;
      suffix?: string;
    })
  | (FieldBase<P> & { type: "boolean" })
  /** A "#rrggbb" colour. */
  | (FieldBase<P> & { type: "color" })
  /** Sides of an extruded shape that look different, picked on the canvas. */
  | (FieldBase<P> & { type: "sides" })
  | (FieldBase<P> & {
      type: "select";
      options: { value: string; label: string }[];
    });

/** An on-canvas handle (in object-local coordinates) for a modifier. */
export interface Gizmo<P> {
  point(params: P): Vec;
  move(params: P, to: Vec): Partial<P>;
  /** Guide lines drawn through the handle point. */
  guides?(params: P): { vertical: boolean; horizontal: boolean };
}

/** An on-canvas handle that is pulled the way depth goes. */
export interface DepthHandle<P> {
  /** The number field it sets: a distance into the page, or up from a floor. */
  key: keyof P & string;
  /** What to pull it for, as in "pull up for depth". */
  title: string;
  visible?(params: P): boolean;
  /**
   * The outlines whose box it slides from a corner of. A single piece keeps the
   * handle on something in view instead of in between copies.
   */
  target(params: P, input: Geometry): Geometry;
}

/** Most depth one modifier can add. */
export const MAX_DEPTH = 1000000;

/**
 * The modifier's input as copy number `index` sees it. Only numbered text
 * (`#`) differs between copies; for anything else it returns the input.
 */
export type CopySource = (index: number) => Geometry;

/**
 * A modifier is a pure function from geometry to geometry plus a description
 * of its parameters. The UI is generated from `fields`, so adding a new
 * modifier is a single file plus one line in the registry.
 */
export interface ModifierDef<P extends Params = Params> {
  type: string;
  label: string;
  description: string;
  /** Initial params; `bbox` is the geometry the modifier will receive. */
  defaults(bbox: BBox): P;
  /**
   * Duplicating modifiers fill copy i (i ≥ 1) from `copy(i)`, so numbered
   * text counts up, but take all placement from `geometry` (copy 0), so
   * copies with wider numbers still land on the same evenly spaced slots.
   */
  apply(geometry: Geometry, params: P, copy?: CopySource): Geometry;
  fields: Field<P>[];
  gizmo?: Gizmo<P>;
  depthHandle?: DepthHandle<P>;
}

/** Most pieces a duplicating modifier may output, so stacked arrays cannot freeze the tab. */
export const MAX_PIECES = 20000;

/**
 * Most points a duplicating modifier may output. Pieces alone are not a safe
 * limit: one piece can be a long text with thousands of points.
 */
export const MAX_POINTS = 200000;

/**
 * The point spacing to resample `geometry` at: `spacing`, or wider when
 * `spacing` would give more than MAX_POINTS points (a fine Wave or Roughen on
 * a long text), so the result gets coarser instead of freezing the tab.
 * `resample` adds up to one point per segment on top of length / spacing.
 */
export const budgetSpacing = (geometry: Geometry, spacing: number) =>
  Math.max(
    spacing,
    geometryLength(geometry) / Math.max(1, MAX_POINTS - pointCount(geometry)),
  );

/**
 * Clamp a copy count so `count` copies of `geometry` stay within MAX_PIECES
 * and MAX_POINTS.
 */
export const safeCount = (count: number, geometry: Geometry) =>
  Math.max(
    1,
    Math.min(
      Math.round(count) || 1,
      Math.floor(MAX_PIECES / Math.max(1, geometry.length)),
      Math.floor(MAX_POINTS / Math.max(1, pointCount(geometry))),
    ),
  );

/**
 * Copy 0 plus copies 1…count-1 from `make`, stopping before the output passes
 * MAX_POINTS. `safeCount` can only measure copy 0, and a numbered copy
 * ("19999") can be much bigger than copy 0 ("1").
 */
export function addCopies(
  geometry: Geometry,
  count: number,
  make: (i: number) => Geometry,
): Geometry {
  const out: Geometry = [...geometry];
  let points = pointCount(geometry);
  for (let i = 1; i < count; i++) {
    const next = make(i);
    points += pointCount(next);
    if (points > MAX_POINTS) break;
    out.push(...next);
  }
  return out;
}

export const defineModifier = <P extends Params>(def: ModifierDef<P>) => def;
