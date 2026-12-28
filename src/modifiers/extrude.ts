import { Sides, withDepth } from "../core/geometry";
import { remember } from "../core/remember";
import { MAX_DEPTH, defineModifier } from "./types";

export const extrude = defineModifier({
  type: "extrude",
  label: "Extrude",
  description: "Give the shape depth, or height when it is on the floor",
  defaults: () => ({
    depth: 100,
    shade: 0.25,
    open: false,
    sides: {} as Sides,
  }),
  // the sides themselves are made when the finished stack is drawn
  // (core/project.ts), so they fit wherever later modifiers put the shape
  apply(geometry, p) {
    if (p.depth <= 0) return geometry;
    // a second Extrude makes the shape deeper, its sides stay the same
    const merged = remember((sides: Sides) => ({ ...sides, ...p.sides }));
    return withDepth(geometry, (d) => ({
      near: d.near,
      far: d.far + p.depth,
      shade: p.shade,
      open: p.open,
      sides: d.sides ? merged(d.sides) : p.sides,
    }));
  },
  fields: [
    { key: "depth", label: "Depth", type: "number", min: 0, max: MAX_DEPTH },
    {
      key: "shade",
      label: "Shade sides",
      type: "number",
      min: 0,
      max: 1,
      step: 0.01,
    },
    { key: "open", label: "Open front", type: "boolean" },
    {
      key: "sides",
      label: "Sides",
      type: "sides",
      visible: (p) => p.depth > 0,
    },
  ],
  depthHandle: {
    key: "depth",
    title: "for depth",
    target: (_params, input) => input.slice(0, 1),
  },
});
