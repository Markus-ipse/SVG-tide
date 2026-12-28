import { SceneObject, fitsOn, goesDeep, isDrawn } from "../core/document";
import { evaluateStack } from "../core/evaluate";
import { BBox, bounds } from "../core/geometry";
import {
  DepthHandle,
  Perspective,
  Placement,
  Plane,
  depthHandle,
  planeIn,
  planesIn,
  poseOf,
  roomAxis,
} from "../core/perspective";
import { distance } from "../core/vec";
import { getModifier } from "../modifiers";
import { extrude } from "../modifiers/extrude";

/** A handle that slides the way depth goes, to set a modifier's depth. */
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
   * The plane the object is on, or the one it moves to when the handle is
   * pulled: one flat on the page can go to either wall when there are two
   * vanishing points, and a drawing can also become a floor plan, or something
   * on a side wall when there is one.
   */
  plane: Plane;
}

type DepthTarget = Omit<DepthHandleInfo, "plane" | "title"> & {
  type: string;
};

/**
 * What can be given depth: the part of `depthHandles` that takes time, and
 * stays the same wherever the object is.
 */
export function depthTargets(
  { shape, modifiers }: Pick<SceneObject, "shape" | "modifiers">,
  enabled: boolean,
): DepthTarget[] {
  const targets: DepthTarget[] = [];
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
    targets.push({
      type,
      modifierId: id,
      key: handle.key,
      value,
      extrudes,
      box: bounds(handle.target(params, input)),
      // the best corner is for the shape's own depth
      rank: extrudes ? 0 : ++others,
    });
  };
  modifiers.forEach((m, i) => m.enabled && add(m.id, i, m.type, m.params));
  add(null, modifiers.length, extrude.type, { depth: 0 });
  return targets;
}

/** The depth handles to show for an object. */
export function depthHandles(
  object: Pick<SceneObject, "shape" | "modifiers" | keyof Placement>,
  perspective: Perspective,
  targets = depthTargets(object, perspective.enabled),
): DepthHandleInfo[] {
  const plane = planeIn(perspective, object.plane);
  const isFlat = plane === "page";
  const planes: Plane[] =
    isFlat && perspective.points === 2 ? ["right", "left"] : [plane];
  const canStandOut = isFlat && isDrawn(object.shape) && !goesDeep(object);
  const around = canStandOut
    ? planesIn(perspective).filter(
        (plane) => roomAxis(plane) && fitsOn(perspective, object, plane),
      )
    : [];
  const pulls: Partial<Record<Plane, string>> = {
    floor: object.y < perspective.y ? "pull down" : "pull up",
    side: object.x < perspective.x ? "pull right" : "pull left",
  };
  return targets.flatMap(({ type, ...target }) => {
    const { label, depthHandle } = getModifier(type)!;
    const to: Plane[] = target.extrudes ? [...planes, ...around] : planes;
    return to.map((plane) => {
      const pull = pulls[plane] ?? "pull towards the vanishing point";
      const title = `${label}: ${pull} ${depthHandle!.title}`;
      return { ...target, plane, title };
    });
  });
}

/** Handles closer together than this, in screen pixels, are hard to tell apart. */
const CLEAR = 24;

/** Where the handles are on the canvas; `px` is the size of a screen pixel. */
export function placeDepthHandles(
  infos: DepthHandleInfo[],
  object: Pick<SceneObject, "shape" | keyof Placement>,
  perspective: Perspective,
  px: number,
): (DepthHandle | null)[] {
  const seen = poseOf(perspective, object);
  const isFlat = planeIn(perspective, object.plane) === "page";
  const placed: (DepthHandle | null)[] = [];
  for (const { box, plane, value, rank } of infos) {
    const pose = poseOf(perspective, { ...object, plane });
    const seenAs = isDrawn(object.shape) ? seen : pose;
    const at = (rank: number) =>
      depthHandle(box, pose, value, px, rank, seenAs);
    const isClear = (handle: DepthHandle | null) =>
      handle &&
      placed.every((p) => !p || distance(p.at, handle.at) >= CLEAR * px);
    // The ones that make a drawing stand out from a floor or side wall can point
    // the same way as the one to the vanishing point, so they take the first
    // corner that is still free.
    const free =
      isFlat && roomAxis(plane) ? [0, 1, 2, 3].map(at).find(isClear) : null;
    placed.push(free ?? at(rank));
  }
  return placed;
}
