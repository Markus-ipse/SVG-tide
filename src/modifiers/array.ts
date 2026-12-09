import {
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
import { addCopies, defineModifier, safeCount } from "./types";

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
  apply(geometry, p, copy = () => geometry) {
    const count = safeCount(p.count, geometry);
    const box = bounds(geometry);
    const center = bboxCenter(box);
    const dx = p.relativeX * bboxWidth(box) + p.offsetX;
    const dy = p.relativeY * bboxHeight(box) + p.offsetY;
    return addCopies(geometry, count, (i) => {
      const s = Math.pow(p.scale, i);
      const m = compose(
        translation(dx * i, dy * i),
        about(
          compose(rotation(toRadians(p.rotation * i)), scaling(s, s)),
          center,
        ),
      );
      return transformGeometry(copy(i), m);
    });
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
