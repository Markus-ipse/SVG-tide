import type { ModifierInstance } from "../core/document";
import { BBox } from "../core/geometry";
import { getEffect } from "./index";
import { EffectDef, FilterPrimitive, Params } from "./types";

/** A complete `<filter>`: region in the object's local units plus its primitives. */
export interface FilterSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  primitives: FilterPrimitive[];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Most padding around an object's filter region. Enough for any single
 * effect at its maximum (a 500 px blur reaches 1500, a shadow ~2900), but
 * stops a file with dozens of huge effects from asking the browser for a
 * gigantic filter buffer.
 */
export const MAX_FILTER_PAD = 3000;

const tidy = (p: FilterPrimitive): FilterPrimitive => ({
  tag: p.tag,
  attrs: Object.fromEntries(
    Object.entries(p.attrs).map(([k, v]) => [
      k,
      typeof v === "number" ? round(v) : v,
    ]),
  ),
  children: p.children?.map(tidy),
});

/**
 * An effect's settings on something seen at `scale`: lengths (in px) shrink and
 * grow with it, like its outline, but not beyond what can be set by hand.
 */
const seenParams = (def: EffectDef, params: Params, scale: number): Params => {
  const seen = { ...params };
  for (const field of def.fields) {
    const value = seen[field.key];
    if (field.type !== "number" || field.suffix !== "px") continue;
    if (typeof value !== "number" || scale === 1) continue;
    const { min = -Infinity, max = Infinity } = field;
    seen[field.key] = Math.min(max, Math.max(min, value * scale));
  }
  return seen;
};

/**
 * The filter for an object's enabled effects, chained in list order (each
 * reads the previous one's result), or null when there is nothing to apply.
 * `bbox` is the evaluated geometry's bounds (stroke included); the region is
 * padded by every effect's reach, because SVG clips filters to a box around
 * the object, which would cut off large blurs and distant shadows. `scale` is
 * the object's.
 */
export function buildFilter(
  effects: ModifierInstance[],
  bbox: BBox,
  rotation: number,
  scale = 1,
): FilterSpec | null {
  const active = effects
    .filter((e) => e.enabled)
    .flatMap((e) => {
      const def = getEffect(e.type);
      return def ? [{ def, params: seenParams(def, e.params, scale) }] : [];
    });
  if (active.length === 0 || !Number.isFinite(bbox.minX)) return null;
  const primitives: FilterPrimitive[] = [];
  let pad = 1;
  active.forEach(({ def, params }, i) => {
    primitives.push(
      ...def.build(params, {
        input: i === 0 ? "SourceGraphic" : `fx${i - 1}`,
        result: `fx${i}`,
        rotation,
      }),
    );
    pad += Math.max(0, def.extent(params));
  });
  pad = Math.min(pad, MAX_FILTER_PAD);
  return {
    x: round(bbox.minX - pad),
    y: round(bbox.minY - pad),
    width: round(bbox.maxX - bbox.minX + 2 * pad),
    height: round(bbox.maxY - bbox.minY + 2 * pad),
    primitives: primitives.map(tidy),
  };
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

const primitiveMarkup = (p: FilterPrimitive, indent: string): string => {
  const attrs = Object.entries(p.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join("");
  if (!p.children?.length) return `${indent}<${p.tag}${attrs}/>`;
  return [
    `${indent}<${p.tag}${attrs}>`,
    ...p.children.map((c) => primitiveMarkup(c, indent + "  ")),
    `${indent}</${p.tag}>`,
  ].join("\n");
};

/** The `<filter>` element as SVG markup, for export. */
export const filterMarkup = (id: string, spec: FilterSpec, indent = "") =>
  [
    `${indent}<filter id="${id}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="${spec.x}" y="${spec.y}" width="${spec.width}" height="${spec.height}">`,
    ...spec.primitives.map((p) => primitiveMarkup(p, indent + "  ")),
    `${indent}</filter>`,
  ].join("\n");
