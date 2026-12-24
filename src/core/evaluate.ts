import { ModifierDef, getModifier } from "../modifiers";
import { shadeColor } from "./color";
import { Doc, ModifierInstance, SceneObject, Style } from "./document";
import { buildFilter, filterMarkup, FilterSpec } from "../effects/filter";
import { Geometry, Piece, bboxCenter, bounds, pathData } from "./geometry";
import { Perspective, Scene, sceneFor } from "./perspective";
import { projectGeometry } from "./project";
import { Shape, shapeBounds, shapeToGeometry } from "./shapes";
import { isNumbered } from "./text";
import {
  Mat,
  Vec,
  applyMat,
  compose,
  rotation,
  toRadians,
  translation,
} from "./vec";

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

/** Local → canvas transform of an object. */
export const objectMatrix = (
  o: Pick<SceneObject, "x" | "y" | "rotation">,
): Mat => compose(translation(o.x, o.y), rotation(toRadians(o.rotation)));

/** The document's perspective in the object's local space. */
export const objectScene = (
  o: Pick<SceneObject, "x" | "y" | "rotation">,
  perspective: Perspective,
): Scene => sceneFor(perspective, objectMatrix(o), toRadians(o.rotation));

/** The evaluated stack as the viewer sees it, in the object's local space. */
export const drawnGeometry = (o: SceneObject, perspective: Perspective) =>
  projectGeometry(
    evaluateStack(o.shape, o.modifiers),
    objectScene(o, perspective),
  );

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
  const { side, strokeScale = 1 } = piece[0] ?? {};
  const paint: ReturnType<typeof piecePaint> = {};
  if (side && fill) {
    paint.fill = shadeColor(fill, side);
    if (!stroke) {
      paint.stroke = paint.fill;
      paint.strokeWidth = 0.5;
    }
  }
  if (stroke && strokeScale !== 1)
    paint.strokeWidth = round(strokeWidth * strokeScale);
  return paint;
}

/** Canvas position of the centre of the object's base shape. */
export const objectCenter = (o: SceneObject): Vec =>
  applyMat(objectMatrix(o), bboxCenter(shapeBounds(o.shape)));

/** Change rotation while keeping the base shape's centre where it is. */
export function rotateAboutCenter(o: SceneObject, degrees: number) {
  const local = bboxCenter(shapeBounds(o.shape));
  const world = applyMat(objectMatrix(o), local);
  const spun = applyMat(rotation(toRadians(degrees)), local);
  o.rotation = degrees;
  o.x = world.x - spun.x;
  o.y = world.y - spun.y;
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
  );
}

export function objectTransformAttr(o: SceneObject): string | undefined {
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
