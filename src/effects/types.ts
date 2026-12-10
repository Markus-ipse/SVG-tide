import type { Field, ParamValue, Params } from "../modifiers/types";

export type { Field, ParamValue, Params };

/** One SVG filter primitive (`feGaussianBlur`, `feMerge`, …) as plain data. */
export interface FilterPrimitive {
  tag: string;
  attrs: Record<string, string | number>;
  children?: FilterPrimitive[];
}

export interface EffectContext {
  /** Name of the image this effect reads: "SourceGraphic" or the previous result. */
  input: string;
  /** Name this effect must give its final primitive; also a prefix for its own intermediate results. */
  result: string;
  /** The object's rotation in degrees, so shadows can keep a fixed direction on the page. */
  rotation: number;
}

/**
 * An effect changes how the finished object looks (blur, shadow, …), after
 * the modifier stack has run. Unlike a modifier it never touches geometry: it
 * becomes a chain of SVG filter primitives. Like modifiers, its panel UI is
 * generated from `fields`, and parseDoc validates params against them.
 */
export interface EffectDef<P extends Params = Params> {
  type: string;
  label: string;
  description: string;
  defaults(): P;
  fields: Field<P>[];
  build(params: P, ctx: EffectContext): FilterPrimitive[];
  /** How far (in local units) the effect can paint beyond its input, so the filter region doesn't cut it off. */
  extent(params: P): number;
}

export const defineEffect = <P extends Params>(def: EffectDef<P>) => def;

/**
 * A Gaussian blur, or a plain pass-through when `amount` is 0: some renderers
 * outside browsers follow SVG 1.1 and turn `stdDeviation="0"` into nothing,
 * which would make the object vanish from an exported file.
 */
export const blurPrimitive = (
  input: string,
  amount: number,
  result: string,
): FilterPrimitive =>
  amount > 0
    ? {
        tag: "feGaussianBlur",
        attrs: { in: input, stdDeviation: amount, result },
      }
    : { tag: "feOffset", attrs: { in: input, dx: 0, dy: 0, result } };

/** Hex colour as the colour picker gives it. */
export const isHexColor = (v: unknown): v is string =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
