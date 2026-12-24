import {
  BBox,
  bboxCenter,
  bboxHeight,
  bboxWidth,
  bounds,
  transformGeometry,
  withDepth,
} from "../core/geometry";
import {
  Mat,
  about,
  compose,
  rotation,
  scaling,
  toRadians,
  translation,
} from "../core/vec";
import { MAX_DEPTH, addCopies, defineModifier, safeCount } from "./types";

const defaults = {
  count: 3,
  relativeX: 1.2,
  relativeY: 0,
  offsetX: 0,
  offsetY: 0,
  offsetDepth: 0,
  rotation: 0,
  scale: 1,
};

/** Where copy `i` goes on the page; `box` is the bounds of the input. */
function placement(p: typeof defaults, box: BBox, i: number): Mat {
  const dx = p.relativeX * bboxWidth(box) + p.offsetX;
  const dy = p.relativeY * bboxHeight(box) + p.offsetY;
  const s = Math.pow(p.scale, i);
  return compose(
    translation(dx * i, dy * i),
    about(
      compose(rotation(toRadians(p.rotation * i)), scaling(s, s)),
      bboxCenter(box),
    ),
  );
}

export const array = defineModifier({
  type: "array",
  label: "Array",
  description: "Repeat the shape along an offset",
  defaults: () => ({ ...defaults }),
  apply(geometry, p, copy = () => geometry) {
    const count = safeCount(p.count, geometry);
    const box = bounds(geometry);
    return addCopies(geometry, count, (i) => {
      const moved = transformGeometry(copy(i), placement(p, box, i));
      if (p.offsetDepth === 0) return moved;
      return withDepth(moved, (d) => ({
        ...d,
        near: d.near + p.offsetDepth * i,
        far: d.far + p.offsetDepth * i,
      }));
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
    {
      key: "offsetDepth",
      label: "Offset depth",
      type: "number",
      min: -MAX_DEPTH,
      max: MAX_DEPTH,
      visible: (p, doc) => doc.perspective || p.offsetDepth !== 0,
    },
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
  depthHandle: {
    key: "offsetDepth",
    title: "pull towards the vanishing point to space the copies in depth",
    visible: (p) => p.count > 1,
    // it moves the second copy
    target: (p, input) =>
      transformGeometry(input.slice(0, 1), placement(p, bounds(input), 1)),
  },
});
