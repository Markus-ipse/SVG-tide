import { ModifierInstance, SceneObject } from "./document";
import { evaluateStack } from "./evaluate";
import {
  BBox,
  Geometry,
  bounds,
  pointCount,
  transformGeometry,
} from "./geometry";
import {
  MAX_SCALE,
  MIN_SCALE,
  Perspective,
  Placement,
  Plane,
  distanceOf,
  isMovedFreely,
  isOnPlane,
  planeIn,
  planePoint,
  roomAxis,
  sceneFor,
  slide,
} from "./perspective";
import { projectGeometry } from "./project";
import { remember } from "./remember";
import { Shape } from "./shapes";
import {
  Mat,
  Vec,
  add,
  compose,
  lerp,
  rotation,
  scale,
  scaling,
  sub,
  toRadians,
  translation,
} from "./vec";

/** What moving and scaling several objects together needs to know of each. */
type Spot = Pick<Placement, "plane" | "x" | "y" | "scale">;
export type Position = Pick<Placement, "x" | "y" | "scale">;

/** The planes that can be seen at the same time, those of a room apart. */
type Surface = Exclude<Plane, "side"> | "ceiling" | "left side" | "right side";

/**
 * Objects with the same answer can be on one wall, floor or page, so they keep
 * their places on it when they move together.
 */
function planeOf(perspective: Perspective, o: Spot): Surface {
  if (isMovedFreely(perspective, o)) return "page";
  const plane = planeIn(perspective, o.plane);
  if (plane === "side") return o.x < perspective.x ? "left side" : "right side";
  return plane === "floor" && o.y < perspective.y ? "ceiling" : plane;
}

/**
 * Whether it is still on its plane after a move. When it gets so big that the
 * viewer's eyes are almost level with its floor, or so far off that it is on
 * the horizon, there would be no way back.
 */
const keepsTo = (perspective: Perspective, o: Spot, next: Position) =>
  isMovedFreely(perspective, o) ||
  planeOf(perspective, { ...o, ...next }) === planeOf(perspective, o);

/** Where `p` is seen on the plane of `o`, measured from its origin. */
const seenFrom = (perspective: Perspective, o: Spot, p: Vec): Vec =>
  isMovedFreely(perspective, o) ? sub(p, o) : planePoint(perspective, o, p);

/** How far off that place is, with 1 for the origin of `o`. */
const howFar = (perspective: Perspective, o: Spot, place: Vec) =>
  isMovedFreely(perspective, o) ? 1 : distanceOf(perspective, o, place);

/**
 * Whether `o` can be moved to what is seen at `p` in one go: not to its horizon
 * or vanishing point, where a small step on the canvas has no end.
 */
const canReach = (perspective: Perspective, o: Spot, p: Vec) =>
  isMovedFreely(perspective, o) || isOnPlane(perspective, o, p);

/**
 * The object closest to the viewer. The others move no further than it as seen,
 * so nothing shoots off when it leads.
 */
const nearestOf = <T extends Spot>(perspective: Perspective, objects: T[]) => {
  const [first] = objects;
  const away = (o: T) =>
    howFar(perspective, first, seenFrom(perspective, first, o));
  return objects.reduce((best, o) => (away(o) < away(best) ? o : best));
};

function byPlane<T extends Spot>(perspective: Perspective, objects: T[]) {
  const groups = new Map<string, T[]>();
  for (const o of objects) {
    const plane = planeOf(perspective, o);
    groups.set(plane, [...(groups.get(plane) ?? []), o]);
  }
  return [...groups.values()];
}

/**
 * One movement of a whole plane, measured on it from the origin of `lead`:
 * everything goes `by`, after growing `grow` times around that origin.
 */
interface Step {
  lead: Spot;
  by: Vec;
  grow: number;
}

/** The placement after a step, or null when that is past the viewer or a limit. */
function carry(
  perspective: Perspective,
  o: Spot,
  { lead, by, grow }: Step,
): Position | null {
  const from = seenFrom(perspective, lead, o);
  // the same step, by the size things have at this object
  const step = scale(
    add(by, scale(from, grow - 1)),
    1 / howFar(perspective, lead, from),
  );
  const size = o.scale / howFar(perspective, o, step);
  // with room for rounding, or an object at a limit could never leave it
  const fits = (s: number) =>
    s > MIN_SCALE * 0.999999 && s < MAX_SCALE * 1.000001;
  if (!fits(size) || !fits(size * grow)) return null;
  if (isMovedFreely(perspective, o))
    return { ...add(o, step), scale: o.scale * grow };
  const at = slide(perspective, o, step);
  const next = { ...at, scale: at.scale * grow };
  return keepsTo(perspective, o, next) ? next : null;
}

/**
 * The positions `place` gives for all of the way (1), or for as much of it as
 * every object can go. Null means that one of them can't.
 */
function furthest<T extends Spot>(
  objects: T[],
  place: (part: number) => (Position | null)[],
): Map<T, Position> {
  const attempt = (part: number) => {
    const places = place(part);
    return places.every((p) => p !== null) ? (places as Position[]) : null;
  };
  let best = attempt(1);
  if (!best) {
    let [low, high] = [0, 1];
    for (let i = 0; i < 20; i++) {
      const part = (low + high) / 2;
      const places = attempt(part);
      if (places) [best, low] = [places, part];
      else high = part;
    }
  }
  return new Map(
    objects.map((o, i) => [o, best?.[i] ?? { x: o.x, y: o.y, scale: o.scale }]),
  );
}

/**
 * Where all objects go when one of them, `lead`, is moved to `to`. The ones on
 * the same plane keep their places on it, so further off they are seen to move
 * less. The rest goes as far on the canvas, each along its own plane, and what
 * is on the ceiling as far into the distance as what is on the floor, or on the
 * right wall as on the left one. When one of them can't go on, they all stop.
 */
export function moveTogether<T extends Spot>(
  perspective: Perspective,
  objects: T[],
  lead: T,
  to: Position,
): Map<T, Position> {
  const axisOf = (o: Spot) =>
    isMovedFreely(perspective, o)
      ? null
      : roomAxis(planeIn(perspective, o.plane));
  const groups = byPlane(perspective, objects).map((members) => {
    const leader = members.includes(lead)
      ? lead
      : nearestOf(perspective, members);
    // further into a room is up on its floor, but down on its ceiling
    const axis = leader === lead ? null : axisOf(lead);
    const mirrored = axis && axis === axisOf(leader) ? axis : null;
    return { members, leader, mirrored };
  });
  return furthest(objects, (part) => {
    const goal = lerp(lead, to, part);
    const places = new Map<T, Position | null>();
    for (const { members, leader, mirrored } of groups) {
      const step = sub(goal, lead);
      if (mirrored) step[mirrored] *= -1;
      const at = leader === lead ? goal : add(leader, step);
      const isInReach = leader === lead || canReach(perspective, leader, at);
      const by = seenFrom(perspective, leader, at);
      for (const o of members)
        places.set(
          o,
          isInReach
            ? carry(perspective, o, { lead: leader, by, grow: 1 })
            : null,
        );
    }
    if (part === 1)
      places.set(lead, keepsTo(perspective, lead, to) ? to : null);
    return objects.map((o) => places.get(o)!);
  });
}

const LEADING: Surface[] = [
  "page",
  "right",
  "left",
  "right side",
  "left side",
  "floor",
  "ceiling",
];

/**
 * The one that arrow keys move: the others follow it with `moveTogether`. One
 * that faces the viewer goes straight in the direction of the arrow, and one on
 * a wall at least up and down, so they go before the ones on a floor.
 */
export function leaderOf<T extends Spot>(
  perspective: Perspective,
  objects: T[],
): T {
  const rank = (o: T) => LEADING.indexOf(planeOf(perspective, o));
  const first = Math.min(...objects.map(rank));
  return nearestOf(
    perspective,
    objects.filter((o) => rank(o) === first),
  );
}

// ---- the box around several objects ----------------------------------------

/** The evaluated stack, kept while the object is only moved. */
const stackOf = remember((shape: Shape) =>
  remember((modifiers: ModifierInstance[]) => evaluateStack(shape, modifiers)),
);

/** An object's box on the canvas, with its modifiers and depth. */
export const seenBox = remember((perspective: Perspective) =>
  remember((o: SceneObject): BBox => {
    const matrix = compose(
      translation(o.x, o.y),
      rotation(toRadians(o.rotation)),
    );
    const seen = projectGeometry(
      stackOf(o.shape)(o.modifiers),
      sceneFor(perspective, o),
    );
    return boxOf(seen, matrix, o);
  }),
);

/** The box around moved geometry, or only its origin for an empty text. */
const boxOf = (geometry: Geometry, m: Mat, { x, y }: Vec): BBox =>
  pointCount(geometry) > 0
    ? bounds(transformGeometry(geometry, m))
    : { minX: x, minY: y, maxX: x, maxY: y };

const union = (boxes: BBox[]): BBox => ({
  minX: Math.min(...boxes.map((b) => b.minX)),
  minY: Math.min(...boxes.map((b) => b.minY)),
  maxX: Math.max(...boxes.map((b) => b.maxX)),
  maxY: Math.max(...boxes.map((b) => b.maxY)),
});

export const cornersOf = ({ minX, minY, maxX, maxY }: BBox): Vec[] => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

/** A box around several objects, in the local coordinates of `spot`. */
export interface GroupFrame {
  spot: Placement;
  box: BBox;
}

/** The canvas itself as a place for a frame. */
const CANVAS: Placement = {
  x: 0,
  y: 0,
  rotation: 0,
  plane: "page",
  scale: 1,
};

/** A corner this much closer to the viewer than the nearest object is no use. */
const CLOSEST_CORNER = 0.25;

/**
 * The box to scale several objects by. When they are all on one wall or floor
 * it lies there with them, otherwise it is upright on the canvas.
 */
export function groupFrame(
  perspective: Perspective,
  objects: SceneObject[],
): GroupFrame {
  const { plane, x, y } = nearestOf(perspective, objects);
  const spot = { ...CANVAS, plane, x, y };
  const isShared = byPlane(perspective, objects).length === 1;
  const isFree = [spot, ...objects].some((o) => isMovedFreely(perspective, o));
  if (isShared && !isFree) {
    const box = union(
      objects.map((o) => {
        const from = planePoint(perspective, spot, o);
        const size = o.scale * distanceOf(perspective, spot, from);
        const matrix = compose(
          translation(from.x, from.y),
          scaling(size, size),
          rotation(toRadians(o.rotation)),
        );
        const flat = stackOf(o.shape)(o.modifiers);
        return boxOf(flat, matrix, from);
      }),
    );
    const isInView = cornersOf(box).every(
      (p) => distanceOf(perspective, spot, p) > CLOSEST_CORNER,
    );
    if (isInView) return { spot, box };
  }
  return { spot: CANVAS, box: union(objects.map(seenBox(perspective))) };
}

/**
 * Where all objects go when they grow `grow` times around `anchor`, a point in
 * the coordinates of their `groupFrame`. They get bigger by their scale, so outlines and
 * modifiers grow along. When one of them can't go on, they all stop.
 */
export function scaleTogether<T extends Spot>(
  perspective: Perspective,
  objects: T[],
  { spot }: GroupFrame,
  anchor: Vec,
  grow: number,
): Map<T, Position> {
  const isOnCanvas = spot.plane === "page";
  const groups = byPlane(perspective, objects).map((members) => ({
    members,
    leader: nearestOf(perspective, members),
  }));
  return furthest(objects, (part) => {
    const k = 1 + (grow - 1) * part;
    /** Around the anchor, on the plane of the frame. */
    const around: Step = { lead: spot, by: scale(anchor, 1 - k), grow: k };
    const places = new Map<T, Position | null>();
    for (const { members, leader } of groups) {
      let step: Step | null = around;
      if (isOnCanvas && !isMovedFreely(perspective, leader)) {
        // on a wall or floor of their own: one goes where the canvas would take
        // it, at the size it would have there, and the rest keeps with it
        const at = add(anchor, scale(sub(leader, anchor), k));
        const by = planePoint(perspective, leader, at);
        step = canReach(perspective, leader, at)
          ? { lead: leader, by, grow: k * distanceOf(perspective, leader, by) }
          : null;
      }
      for (const o of members)
        places.set(o, step && carry(perspective, o, step));
    }
    return objects.map((o) => places.get(o)!);
  });
}

/** How much a corner of a frame is pulled out: 1 at the corner itself. */
export function growth(anchor: Vec, corner: Vec, p: Vec): number {
  const diagonal = sub(corner, anchor);
  const pulled = sub(p, anchor);
  const length = diagonal.x ** 2 + diagonal.y ** 2;
  return length > 0
    ? (pulled.x * diagonal.x + pulled.y * diagonal.y) / length
    : 1;
}
