import { applyMat, rotation, toRadians } from "../core/vec";
import { blurPrimitive, defineEffect, FilterPrimitive } from "./types";

export const shadow = defineEffect({
  type: "shadow",
  label: "Drop shadow",
  description: "A soft shadow behind the object",
  defaults: () => ({
    offsetX: 6,
    offsetY: 6,
    blur: 6,
    color: "#000000",
    opacity: 0.35,
  }),
  build(p, { input, result, rotation: degrees }): FilterPrimitive[] {
    // the offset is on the page, so a rotated object's shadow still falls the same way
    const offset = applyMat(rotation(toRadians(-degrees)), {
      x: p.offsetX,
      y: p.offsetY,
    });
    return [
      blurPrimitive(input, Math.max(0, p.blur), `${result}-blur`),
      {
        tag: "feOffset",
        attrs: {
          in: `${result}-blur`,
          dx: offset.x,
          dy: offset.y,
          result: `${result}-offset`,
        },
      },
      {
        tag: "feFlood",
        attrs: {
          "flood-color": p.color,
          "flood-opacity": p.opacity,
          result: `${result}-color`,
        },
      },
      {
        tag: "feComposite",
        attrs: {
          in: `${result}-color`,
          in2: `${result}-offset`,
          operator: "in",
          result: `${result}-shadow`,
        },
      },
      {
        tag: "feMerge",
        attrs: { result },
        children: [
          { tag: "feMergeNode", attrs: { in: `${result}-shadow` } },
          { tag: "feMergeNode", attrs: { in: input } },
        ],
      },
    ];
  },
  extent: (p) => 3 * Math.max(0, p.blur) + Math.hypot(p.offsetX, p.offsetY),
  fields: [
    {
      key: "offsetX",
      label: "Offset X",
      type: "number",
      min: -1000,
      max: 1000,
      suffix: "px",
    },
    {
      key: "offsetY",
      label: "Offset Y",
      type: "number",
      min: -1000,
      max: 1000,
      suffix: "px",
    },
    {
      key: "blur",
      label: "Blur",
      type: "number",
      min: 0,
      max: 500,
      step: 0.5,
      suffix: "px",
    },
    { key: "color", label: "Colour", type: "color" },
    {
      key: "opacity",
      label: "Opacity",
      type: "number",
      min: 0,
      max: 1,
      step: 0.05,
    },
  ],
});
