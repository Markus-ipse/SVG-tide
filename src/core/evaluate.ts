import { getModifier } from "../modifiers";
import { Doc, ModifierInstance, SceneObject } from "./document";
import { Geometry, bboxCenter, pathData } from "./geometry";
import { Shape, shapeBounds, shapeToGeometry } from "./shapes";
import {
  Mat,
  Vec,
  applyMat,
  compose,
  rotation,
  toRadians,
  translation,
} from "./vec";

/**
 * Run a modifier stack over a base shape. Disabled and unknown modifiers are
 * skipped. The result is in the object's local coordinate space.
 */
export function evaluateStack(
  shape: Shape,
  modifiers: ModifierInstance[],
): Geometry {
  let geometry = shapeToGeometry(shape);
  for (const modifier of modifiers) {
    if (!modifier.enabled) continue;
    const def = getModifier(modifier.type);
    if (!def) continue;
    geometry = def.apply(geometry, modifier.params);
  }
  return geometry;
}

/** Local → canvas transform of an object. */
export const objectMatrix = (
  o: Pick<SceneObject, "x" | "y" | "rotation">,
): Mat => compose(translation(o.x, o.y), rotation(toRadians(o.rotation)));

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
  for (const o of doc.objects) {
    if (!o.visible) continue;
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
    const transform = objectTransformAttr(o);
    if (transform) attrs.push(`transform="${transform}"`);
    lines.push(`  <g ${attrs.join(" ")}>`);
    for (const piece of evaluateStack(o.shape, o.modifiers)) {
      lines.push(`    <path d="${pathData(piece)}"/>`);
    }
    lines.push(`  </g>`);
  }
  lines.push(`</svg>`, "");
  return lines.join("\n");
}
