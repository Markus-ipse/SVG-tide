import { SceneObject } from "../core/document";
import { evaluateStack } from "../core/evaluate";
import { BBox, bounds } from "../core/geometry";
import { getModifier } from "../modifiers";
import { extrude } from "../modifiers/extrude";

/** A handle that slides towards the vanishing point to set a modifier's depth. */
export interface DepthHandleInfo {
  /** Null: there is no Extrude yet, pulling the handle adds one. */
  modifierId: string | null;
  key: string;
  value: number;
  title: string;
  /** For the depth of the shape itself, not the distance between copies. */
  extrudes: boolean;
  /** The box whose corner it slides from, at the size it has on the page. */
  box: BBox;
  /** Which corner to use, so that the handles of one object stay apart. */
  rank: number;
}

/** The depth handles to show for an object; `enabled` is for the guides. */
export function depthHandles(
  { shape, modifiers }: Pick<SceneObject, "shape" | "modifiers">,
  enabled: boolean,
): DepthHandleInfo[] {
  const handles: DepthHandleInfo[] = [];
  let extruded = false;
  const add = (
    id: string | null,
    end: number,
    type: string,
    params: object,
  ) => {
    const handle = getModifier(type)?.depthHandle;
    if (!handle || handle.visible?.(params) === false) return;
    // a second Extrude only adds to the first
    const extrudes = type === extrude.type;
    if (extrudes && extruded) return;
    extruded ||= extrudes;
    const value = Number((params as Record<string, unknown>)[handle.key]);
    if (!enabled && value === 0) return;
    const input = evaluateStack(shape, modifiers.slice(0, end));
    if (input.length === 0) return; // an empty text
    handles.push({
      modifierId: id,
      key: handle.key,
      value,
      title: `${getModifier(type)!.label}: ${handle.title}`,
      extrudes,
      box: bounds(handle.target(params, input)),
      // the best corner is for the shape's own depth
      rank: extrudes ? 0 : 1 + handles.filter((h) => !h.extrudes).length,
    });
  };
  modifiers.forEach((m, i) => m.enabled && add(m.id, i, m.type, m.params));
  add(null, modifiers.length, extrude.type, { depth: 0 });
  return handles;
}
