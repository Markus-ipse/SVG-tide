import { blurPrimitive, defineEffect, FilterPrimitive } from "./types";

export const glow = defineEffect({
  type: "glow",
  label: "Glow",
  description: "A coloured halo around the object",
  defaults: () => ({ color: "#f97316", size: 8, strength: 2 }),
  build: (p, { input, result }): FilterPrimitive[] => [
    blurPrimitive(input, Math.max(0, p.size), `${result}-blur`),
    {
      tag: "feFlood",
      attrs: { "flood-color": p.color, result: `${result}-color` },
    },
    {
      tag: "feComposite",
      attrs: {
        in: `${result}-color`,
        in2: `${result}-blur`,
        operator: "in",
        result: `${result}-halo`,
      },
    },
    {
      tag: "feComponentTransfer",
      attrs: { in: `${result}-halo`, result: `${result}-strong` },
      children: [
        { tag: "feFuncA", attrs: { type: "linear", slope: p.strength } },
      ],
    },
    {
      tag: "feMerge",
      attrs: { result },
      children: [
        { tag: "feMergeNode", attrs: { in: `${result}-strong` } },
        { tag: "feMergeNode", attrs: { in: input } },
      ],
    },
  ],
  extent: (p) => 3 * Math.max(0, p.size),
  fields: [
    { key: "color", label: "Colour", type: "color" },
    {
      key: "size",
      label: "Size",
      type: "number",
      min: 0,
      max: 500,
      step: 0.5,
      suffix: "px",
    },
    {
      key: "strength",
      label: "Strength",
      type: "number",
      min: 0,
      max: 10,
      step: 0.1,
    },
  ],
});
