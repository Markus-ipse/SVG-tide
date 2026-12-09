import { BBox, Geometry } from "../core/geometry";
import { Vec } from "../core/vec";

export type ParamValue = number | boolean | string;
export type Params = Record<string, ParamValue>;

interface FieldBase<P> {
  key: keyof P & string;
  label: string;
  /** Hide the field when it is irrelevant for the current params. */
  visible?: (params: P) => boolean;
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
  apply(geometry: Geometry, params: P): Geometry;
  fields: Field<P>[];
  gizmo?: Gizmo<P>;
}

/** Most pieces a duplicating modifier may output, so stacked arrays cannot freeze the tab. */
export const MAX_PIECES = 20000;

/** Clamp a copy count so `pieces * count` stays within MAX_PIECES. */
export const safeCount = (count: number, pieces: number) =>
  Math.max(
    1,
    Math.min(
      Math.round(count) || 1,
      Math.floor(MAX_PIECES / Math.max(1, pieces)),
    ),
  );

export const defineModifier = <P extends Params>(def: ModifierDef<P>) => def;
