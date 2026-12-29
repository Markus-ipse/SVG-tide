import { ModifierDef, getModifier } from "../modifiers";
import { shadeColor } from "./color";
import {
  Doc,
  ModifierInstance,
  SceneObject,
  Style,
  goesDeep,
} from "./document";
import { buildFilter, filterMarkup, FilterSpec } from "../effects/filter";
import {
  Geometry,
  Piece,
  bboxCenter,
  bounds,
  mapSubpath,
  pathData,
  polyline,
} from "./geometry";
import {
  Perspective,
  planeIn,
  poseOf,
  sceneFor,
  slide,
  Placement,
  Scene,
} from "./perspective";
import { projectGeometry } from "./project";
import {
  MIN_WEIGHT,
  invertProjective,
  isOpen,
  lift,
  weightOf,
} from "./projective";
import { remember } from "./remember";
import { Shape, shapeBounds, shapeToGeometry } from "./shapes";
import { isNumbered } from "./text";
import { Vec, applyMat, rotation, scale, sub, toRadians } from "./vec";

interface ActiveModifier {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  def: ModifierDef<any>;
  params: ModifierInstance["params"];
}

/**
 * Run the first `end` modifiers with copy numbers starting at `offset`.
 * Returns the geometry and how many numbered copies it holds, so a
 * duplicating modifier further down can continue the count: its copy j
 * re-runs the stack above it starting at `offset + j * copies`.
 */
function run(
  shape: Shape,
  modifiers: ActiveModifier[],
  end: number,
  offset: number,
): { geometry: Geometry; copies: number } {
  let geometry = shapeToGeometry(shape, offset);
  let copies = 1;
  for (let i = 0; i < end; i++) {
    const { def, params } = modifiers[i];
    const before = copies;
    let highest = 0;
    const copy = (j: number) => {
      highest = Math.max(highest, j);
      return run(shape, modifiers, i, offset + j * before).geometry;
    };
    geometry = def.apply(geometry, params, copy);
    copies = before * (highest + 1);
  }
  return { geometry, copies };
}

/**
 * Run a modifier stack over a base shape. Disabled and unknown modifiers are
 * skipped. The result is in the object's local coordinate space, before
 * perspective: `drawnGeometry` is what the viewer sees.
 */
export function evaluateStack(
  shape: Shape,
  modifiers: ModifierInstance[],
): Geometry {
  const active: ActiveModifier[] = [];
  for (const m of modifiers) {
    const def = m.enabled ? getModifier(m.type) : undefined;
    if (def) active.push({ def, params: m.params });
  }
  if (isNumbered(shape)) return run(shape, active, active.length, 0).geometry;
  // nothing differs between copies: duplicators reuse their input
  let geometry = shapeToGeometry(shape);
  for (const { def, params } of active) geometry = def.apply(geometry, params);
  return geometry;
}

/** `evaluateStack`, remembering the result for what is only moved around. */
export const stackOf = remember((shape: Shape) =>
  remember((modifiers: ModifierInstance[]) => evaluateStack(shape, modifiers)),
);

/** The first line of a drawing without closed shapes, or null for the rest. */
function firstLine(shape: Shape): Piece | null {
  if (shape.kind === "spline")
    return shape.closed ? null : [polyline(shape.points, false)];
  if (shape.kind !== "path" || !shape.pieces.every(isOpen)) return null;
  return shape.pieces.find((piece) => piece.length > 0) ?? null;
}

/**
 * The scene that an object is drawn in. An open line is nothing but outline, so
 * on a wall or floor that is as thick as on the page, however far or near its
 * ends are. Copies of it that are further away are thinner.
 */
export function sceneOf(
  o: Pick<SceneObject, "shape" | keyof Placement>,
  perspective: Perspective,
): Scene {
  const scene = sceneFor(perspective, o);
  const { view } = scene;
  const line = view && firstLine(o.shape);
  if (!line) return scene;
  const seen = line.map((sub) => mapSubpath(sub, (p) => lift(view.flat, p)));
  return { ...scene, scale: scene.scale * weightOf(seen, true) };
}

/** The evaluated stack as the viewer sees it, in the object's local space. */
export const drawnGeometry = (
  o: Pick<SceneObject, "shape" | "modifiers" | keyof Placement>,
  perspective: Perspective,
) =>
  projectGeometry(evaluateStack(o.shape, o.modifiers), sceneOf(o, perspective));

/**
 * How one piece is painted when it differs from the rest of the object: a
 * shaded side gets its own fill, and outlines get thinner with distance.
 * Without an outline, sides get a hairline in their own colour, or the
 * background would shine through between adjacent ones.
 */
export function piecePaint(
  piece: Piece,
  { fill, stroke, strokeWidth }: Pick<Style, "fill" | "stroke" | "strokeWidth">,
): { fill?: string; stroke?: string; strokeWidth?: number } {
  const { side, strokeScale = 1, isBacking } = piece[0] ?? {};
  const paint: ReturnType<typeof piecePaint> = {};
  const colour = side?.fill ?? fill;
  if (side && colour) {
    paint.fill = shadeColor(colour, side);
    if (!stroke) {
      paint.stroke = paint.fill;
      paint.strokeWidth = 0.5;
    }
  }
  if (stroke && strokeScale !== 1)
    paint.strokeWidth = round(strokeWidth * strokeScale);
  if (stroke && isBacking && !colour) paint.strokeWidth = 0;
  return paint;
}

/** Change rotation while keeping the base shape's centre where it is. */
export function rotateAboutCenter(
  o: SceneObject,
  degrees: number,
  perspective: Perspective,
) {
  const centre = bboxCenter(shapeBounds(o.shape));
  const turned = (angle: number) =>
    applyMat(rotation(toRadians(angle)), scale(centre, o.scale));
  const by = sub(turned(o.rotation), turned(degrees));
  Object.assign(o, slide(perspective, o, by));
  o.rotation = degrees;
}

/**
 * The spot on its plane that follows the pointer when an object is grabbed at
 * `p` and dragged. For something that stands out from the plane that is the foot
 * of the part that is grabbed: what is seen behind it at `p` can be far off, or
 * past the horizon.
 */
export function heldAt(o: SceneObject, p: Vec, perspective: Perspective): Vec {
  const pose = poseOf(perspective, o);
  const { view, vanishing, distance } = pose.scene;
  if (planeIn(perspective, o.plane) === "page" || !view || !goesDeep(o))
    return p;
  // The view line through `p` starts at the viewer, who is in front of
  // `vanishing`, and runs through the place on the plane that is seen there.
  const drawn = applyMat(rotation(-toRadians(o.rotation)), sub(p, o));
  const { x, y, w } = lift(invertProjective(view.flat), drawn);
  const eye = [vanishing.x, vanishing.y, -distance];
  const dir = [x - vanishing.x * w, y - vanishing.y * w, distance * w];
  const boxes = evaluateStack(o.shape, o.modifiers).map((piece) => {
    const { minX, minY, maxX, maxY } = bounds([piece]);
    const { near, far } = piece[0]?.depth ?? { near: 0, far: 0 };
    return [
      [minX, maxX],
      [minY, maxY],
      [near, far],
    ];
  });
  /** How far along the view line the first box is, with room for an outline. */
  const firstHit = (outline: number) =>
    boxes.reduce((first, box) => {
      let [from, to] = [0, Infinity];
      box.forEach(([low, high], i) => {
        const room = i < 2 ? outline : 0;
        const ends = [low - room, high + room].map(
          (v) => (v - eye[i]) / dir[i],
        );
        from = Math.max(from, Math.min(...ends));
        to = Math.min(to, Math.max(...ends));
      });
      return from <= to ? Math.min(first, from) : first;
    }, Infinity);
  let first = firstHit(0);
  if (first === Infinity && o.style.stroke)
    first = firstHit(o.style.strokeWidth);
  const foot = { x: eye[0] + dir[0] * first, y: eye[1] + dir[1] * first };
  // it can also be beside the viewer
  return first < Infinity && lift(view.flat, foot).w > MIN_WEIGHT
    ? pose.toCanvas(foot)
    : { x: o.x, y: o.y };
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The SVG filter for an object's effects, in its local space, or null when it
 * has none. `geometry` is the evaluated stack; half the stroke is added so a
 * thick outline's blur or shadow isn't cut off either.
 */
export function objectFilter(
  o: SceneObject,
  geometry: Geometry,
): FilterSpec | null {
  if (o.effects.length === 0) return null;
  const box = bounds(geometry);
  const thickest = geometry.reduce(
    (max, [sub]) => Math.max(max, sub?.strokeScale ?? 1),
    1,
  );
  const s = o.style.stroke ? (o.style.strokeWidth * thickest) / 2 : 0;
  return buildFilter(
    o.effects,
    {
      minX: box.minX - s,
      minY: box.minY - s,
      maxX: box.maxX + s,
      maxY: box.maxY + s,
    },
    o.rotation,
    o.scale,
  );
}

export function objectTransformAttr(
  o: Pick<Placement, "x" | "y" | "rotation">,
): string | undefined {
  const parts: string[] = [];
  if (o.x !== 0 || o.y !== 0)
    parts.push(`translate(${round(o.x)} ${round(o.y)})`);
  if (o.rotation !== 0) parts.push(`rotate(${round(o.rotation)})`);
  return parts.length ? parts.join(" ") : undefined;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** Serialise the evaluated document as a standalone SVG file. */
export function exportSvg(doc: Doc): string {
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">`,
  ];
  if (doc.background) {
    lines.push(
      `  <rect width="100%" height="100%" fill="${escapeXml(doc.background)}"/>`,
    );
  }
  let filterCount = 0;
  const visible = doc.objects
    .filter((o) => o.visible)
    .map((o) => {
      const geometry = drawnGeometry(o, doc.perspective);
      const filter = objectFilter(o, geometry);
      const filterId = filter ? `effects-${++filterCount}` : null;
      return { o, geometry, filter, filterId };
    });
  if (filterCount > 0) {
    lines.push("  <defs>");
    for (const { filter, filterId } of visible) {
      if (filter && filterId) {
        lines.push(filterMarkup(filterId, filter, "    "));
      }
    }
    lines.push("  </defs>");
  }
  for (const { o, geometry, filterId } of visible) {
    const attrs = [
      `fill="${escapeXml(o.style.fill ?? "none")}"`,
      `stroke="${escapeXml(o.style.stroke ?? "none")}"`,
    ];
    if (o.style.stroke) {
      attrs.push(
        `stroke-width="${round(o.style.strokeWidth)}"`,
        `stroke-linejoin="round"`,
        `stroke-linecap="round"`,
      );
    }
    if (o.style.opacity < 1) attrs.push(`opacity="${round(o.style.opacity)}"`);
    if (filterId) attrs.push(`filter="url(#${filterId})"`);
    const transform = objectTransformAttr(o);
    if (transform) attrs.push(`transform="${transform}"`);
    lines.push(`  <g ${attrs.join(" ")}>`);
    for (const piece of geometry) {
      const paint = piecePaint(piece, o.style);
      const own = [
        paint.fill && ` fill="${escapeXml(paint.fill)}"`,
        paint.stroke &&
          ` stroke="${escapeXml(paint.stroke)}" stroke-linejoin="round"`,
        paint.strokeWidth !== undefined &&
          ` stroke-width="${paint.strokeWidth}"`,
      ];
      lines.push(
        `    <path d="${pathData(piece)}"${own.filter(Boolean).join("")}/>`,
      );
    }
    lines.push(`  </g>`);
  }
  lines.push(`</svg>`, "");
  return lines.join("\n");
}
