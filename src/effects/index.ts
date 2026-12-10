import { blur } from "./blur";
import { glow } from "./glow";
import { grain } from "./grain";
import { shadow } from "./shadow";
import { EffectDef } from "./types";

/** All available effects, in the order they appear in the "Add" menu. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const EFFECTS: EffectDef<any>[] = [blur, shadow, glow, grain];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getEffect = (type: string): EffectDef<any> | undefined =>
  EFFECTS.find((e) => e.type === type);

export { buildFilter, filterMarkup } from "./filter";
export type { FilterSpec } from "./filter";
export type { EffectDef, FilterPrimitive } from "./types";
