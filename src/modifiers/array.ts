import {
  Geometry,
  bboxCenter,
  bboxHeight,
  bboxWidth,
  bounds,
  transformGeometry,
} from "../core/geometry";
import {
  about,
  compose,
  rotation,
  scaling,
  toRadians,
  translation,
} from "../core/vec";
import { defineModifier } from "./types";

export const array = defineModifier({
  type: "array",
  label: "Array",
  description: "Repeat the shape along an offset",
  defaults: () => ({
    count: 3,
    relativeX: 1.2,
    relativeY: 0,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scale: 1,
  }),
  apply(geometry, p) {
    const count = Math.max(1, Math.min(500, Math.round(p.count)));
    const box = bounds(geometry);
    const center = bboxCenter(box);
    const dx = p.relativeX * bboxWidth(box) + p.offsetX;
    const dy = p.relativeY * bboxHeight(box) + p.offsetY;
    const out: Geometry = [...geometry];
    for (let i = 1; i < count; i++) {
      const s = Math.pow(p.scale, i);
      const m = compose(
        translation(dx * i, dy * i),
        about(
          compose(rotation(toRadians(p.rotation * i)), scaling(s, s)),
          center,
        ),
      );
      out.push(...transformGeometry(geometry, m));
    }
    return out;
  },
  fields: [
    {
      key: "count",
      label: "Count",
      type: "number",
      min: 1,
      max: 200,
      integer: true,
    },
    {
      key: "relativeX",
      label: "Relative X",
      type: "number",
      step: 0.05,
      suffix: "×",
    },
    {
      key: "relativeY",
      label: "Relative Y",
      type: "number",
      step: 0.05,
      suffix: "×",
    },
    { key: "offsetX", label: "Offset X", type: "number" },
    { key: "offsetY", label: "Offset Y", type: "number" },
    { key: "rotation", label: "Rotate each", type: "number", suffix: "°" },
    {
      key: "scale",
      label: "Scale each",
      type: "number",
      min: 0.05,
      max: 4,
      step: 0.01,
      suffix: "×",
    },
  ],
});
