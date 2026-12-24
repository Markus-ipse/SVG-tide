import { SceneObject, isDrawn } from "../core/document";
import { evaluateStack } from "../core/evaluate";
import { BBox, bounds } from "../core/geometry";
import {
  DepthHandle,
  Perspective,
  Placement,
  Plane,
  depthHandle,
  poseOf,
} from "../core/perspective";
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
  /**
   * The plane the object is on, or the wall it moves to when the handle is
   * pulled: with two vanishing points, one flat on the page can go to either.
   */
  plane: Plane;
}

/** The depth handles to show for an object. */
export function depthHandles(
  {
    shape,
    modifiers,
    plane,
  }: Pick<SceneObject, "shape" | "modifiers" | "plane">,
  { enabled, points }: Pick<Perspective, "enabled" | "points">,
): DepthHandleInfo[] {
  const planes: Plane[] =
    points === 2 && plane === "page" ? ["right", "left"] : [plane];
  const handles: DepthHandleInfo[] = [];
  let extruded = false;
  let others = 0;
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
    const info = {
      modifierId: id,
      key: handle.key,
      value,
      title: `${getModifier(type)!.label}: ${handle.title}`,
      extrudes,
      box: bounds(handle.target(params, input)),
      // the best corner is for the shape's own depth
      rank: extrudes ? 0 : ++others,
    };
    for (const plane of planes) handles.push({ ...info, plane });
  };
  modifiers.forEach((m, i) => m.enabled && add(m.id, i, m.type, m.params));
  add(null, modifiers.length, extrude.type, { depth: 0 });
  return handles;
}

/** Where a handle is on the canvas; `px` is the size of a screen pixel. */
export function placeDepthHandle(
  info: DepthHandleInfo,
  object: Pick<SceneObject, "shape" | keyof Placement>,
  perspective: Perspective,
  px: number,
): DepthHandle | null {
  const pose = poseOf(perspective, { ...object, plane: info.plane });
  const seenAs = isDrawn(object.shape) ? poseOf(perspective, object) : pose;
  return depthHandle(info.box, pose, info.value, px, info.rank, seenAs);
}
