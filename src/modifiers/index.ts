import { array } from "./array";
import { extrude } from "./extrude";
import { mirror } from "./mirror";
import { radial } from "./radial";
import { roughen } from "./roughen";
import { roundCorners } from "./roundCorners";
import { transform } from "./transform";
import { ModifierDef } from "./types";
import { wave } from "./wave";

/** All available modifiers, in the order they appear in the "Add" menu. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const MODIFIERS: ModifierDef<any>[] = [
  mirror,
  array,
  radial,
  transform,
  extrude,
  roundCorners,
  wave,
  roughen,
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getModifier = (type: string): ModifierDef<any> | undefined =>
  MODIFIERS.find((m) => m.type === type);

export type { ModifierDef, Field, Params, ParamValue, Gizmo } from "./types";
