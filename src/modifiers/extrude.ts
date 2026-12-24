import { withDepth } from "../core/geometry";
import { MAX_DEPTH, defineModifier } from "./types";

export const extrude = defineModifier({
  type: "extrude",
  label: "Extrude",
  description: "Give the shape depth towards the vanishing point",
  defaults: () => ({ depth: 100, shade: 0.25, open: false }),
  // the sides themselves are made when the finished stack is drawn
  // (core/project.ts), so they fit wherever later modifiers put the shape
  apply: (geometry, p) =>
    p.depth <= 0
      ? geometry
      : withDepth(geometry, (d) => ({
          near: d.near,
          far: d.far + p.depth,
          shade: p.shade,
          open: p.open,
        })),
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
  ],
  depthHandle: {
    key: "depth",
    title: "pull towards the vanishing point for depth",
    target: (_params, input) => input.slice(0, 1),
  },
});
