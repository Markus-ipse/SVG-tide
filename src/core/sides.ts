import { getModifier } from "../modifiers";
import type { ModifierInstance, SceneObject } from "./document";
import { BACK, SideLook, Sides } from "./geometry";
import { isHexColor } from "../effects/types";
import { Shape } from "./shapes";
import { SplineShape, insertPoint, removePoint } from "./spline";
import { Vec } from "./vec";

/*
 * The sides of an extruded shape that look different from the others. A side is
 * known by the edge of the base shape it stands on (`Subpath.edges`).
 */

/** Most sides with a look of their own in a loaded document. */
const MAX_SIDES = 4000;

export function parseSides(v: unknown): Sides {
  const sides: Sides = {};
  if (typeof v !== "object" || v === null) return sides;
  for (const [key, look] of Object.entries(v).slice(0, MAX_SIDES)) {
    if (key !== BACK && !/^\d{1,7}(\.5)?$/.test(key)) continue;
    if (typeof look !== "object" || look === null) continue;
    const { fill, hidden } = look as Record<string, unknown>;
    if (isHexColor(fill) || hidden === true)
      sides[key] = {
        ...(isHexColor(fill) && { fill }),
        ...(hidden === true && { hidden }),
      };
  }
  return sides;
}

/**
 * The sides with some of them changed; `undefined` takes a setting away. Gives
 * back the same ones when they look like that already.
 */
export function withLook(sides: Sides, keys: string[], look: SideLook): Sides {
  const changed = keys.filter(
    (key) => !isSameLook(sides[key], { ...sides[key], ...look }),
  );
  if (changed.length === 0) return sides;
  const next = { ...sides };
  for (const key of changed) {
    const { fill, hidden } = { ...next[key], ...look };
    if (fill || hidden)
      next[key] = { ...(fill && { fill }), ...(hidden && { hidden }) };
    else delete next[key];
  }
  return next;
}

export const isSameLook = (a: SideLook = {}, b: SideLook = {}) =>
  a.fill === b.fill && Boolean(a.hidden) === Boolean(b.hidden);

/**
 * What looks like one side together with this one: the stretches of a drawn
 * curve up to the nearest corners.
 */
export function smoothSide(shape: Shape, key: string): string[] {
  const edge = Number(key);
  if (shape.kind !== "spline" || !Number.isInteger(edge)) return [key];
  const { points, closed, smoothness } = shape;
  const n = points.length;
  const count = closed ? n : n - 1;
  const runsOn = (i: number) =>
    smoothness > 0 && (closed || (i > 0 && i < n - 1)) && !points[i].corner;
  const found = new Set([edge]);
  // point i is where edge i starts
  let i = (edge + 1) % n;
  while (edge < count && runsOn(i) && !found.has(i)) {
    found.add(i);
    i = (i + 1) % n;
  }
  i = edge;
  while (edge < count && runsOn(i)) {
    i = (i + n - 1) % n;
    if (found.has(i)) break;
    found.add(i);
  }
  return [...found].sort((a, b) => a - b).map(String);
}

/** Give the sides of every modifier other keys; null drops one. */
function renumber(
  modifiers: ModifierInstance[],
  keysFor: (edge: number) => number[],
) {
  for (const { type, params } of modifiers)
    for (const field of getModifier(type)?.fields ?? []) {
      if (field.type !== "sides") continue;
      params[field.key] = Object.fromEntries(
        Object.entries(params[field.key]).flatMap(([key, look]) =>
          key === BACK
            ? [[key, look]]
            : keysFor(Number(key)).map((edge) => [String(edge), look]),
        ),
      );
    }
}

type Drawn = Pick<SceneObject, "shape" | "modifiers">;

/** Add a point on edge `index` of a drawn path. Both halves look as it did. */
export function addPoint(o: Drawn, index: number, at: Vec) {
  const before = o.shape as SplineShape;
  o.shape = insertPoint(before, index, at);
  if (o.shape.points.length === before.points.length) return;
  renumber(o.modifiers, (edge) =>
    edge === index ? [edge, edge + 1] : [edge > index ? edge + 1 : edge],
  );
}

/** Remove a point of a drawn path. The edge before it goes on to the next point. */
export function dropPoint(o: Drawn, index: number) {
  const before = o.shape as SplineShape;
  const last = before.points.length - 1;
  o.shape = removePoint(before, index);
  if (o.shape.points.length === before.points.length) return;
  // no edge starts at the end of an open line; the one that ends there goes
  const gone = before.closed || index < last ? index : index - 1;
  // the corner at a point has the number of the edge before it, and a half
  const corner = (index > 0 ? index - 1 : last) + 0.5;
  renumber(o.modifiers, (edge) => {
    if (edge === gone || edge === corner) return [];
    const moved = edge > index ? edge - 1 : edge;
    // the corner after edge 0 comes after the last one when that edge is gone
    return [moved < 0 ? moved + last : moved];
  });
}
