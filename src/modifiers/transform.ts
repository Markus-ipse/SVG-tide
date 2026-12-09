import { bboxCenter, bounds, transformGeometry } from "../core/geometry";
import {
  about,
  compose,
  rotation,
  scaling,
  toRadians,
  translation,
} from "../core/vec";
import { defineModifier } from "./types";

export const transform = defineModifier({
  type: "transform",
  label: "Transform",
  description: "Move, rotate and scale everything above it in the stack",
  defaults: () => ({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }),
  apply(geometry, p) {
    const center = bboxCenter(bounds(geometry));
    return transformGeometry(
      geometry,
      compose(
        translation(p.x, p.y),
        about(
          compose(rotation(toRadians(p.rotation)), scaling(p.scaleX, p.scaleY)),
          center,
        ),
      ),
    );
  },
  fields: [
    { key: "x", label: "Move X", type: "number" },
    { key: "y", label: "Move Y", type: "number" },
    { key: "rotation", label: "Rotate", type: "number", suffix: "°" },
    {
      key: "scaleX",
      label: "Scale X",
      type: "number",
      step: 0.01,
      suffix: "×",
    },
    {
      key: "scaleY",
      label: "Scale Y",
      type: "number",
      step: 0.01,
      suffix: "×",
    },
  ],
});
