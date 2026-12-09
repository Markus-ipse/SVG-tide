import {
  Geometry,
  bboxCenter,
  bboxHeight,
  bounds,
  transformGeometry,
} from "../core/geometry";
import { about, applyMat, rotation, toRadians, translation } from "../core/vec";
import { defineModifier } from "./types";

export const radial = defineModifier({
  type: "radial",
  label: "Radial Array",
  description: "Repeat the shape around a center point",
  defaults: (bbox) => ({
    count: 8,
    angle: 360,
    centerX: Math.round(bboxCenter(bbox).x),
    centerY: Math.round(bbox.maxY + Math.max(20, bboxHeight(bbox) * 0.5)),
    rotateCopies: true,
  }),
  apply(geometry, p) {
    const count = Math.max(1, Math.min(500, Math.round(p.count)));
    const fullCircle = Math.abs(Math.abs(p.angle) - 360) < 1e-6;
    const step = count > 1 ? p.angle / (fullCircle ? count : count - 1) : 0;
    const pivot = { x: p.centerX, y: p.centerY };
    const center = bboxCenter(bounds(geometry));
    const out: Geometry = [...geometry];
    for (let i = 1; i < count; i++) {
      const spin = about(rotation(toRadians(step * i)), pivot);
      if (p.rotateCopies) {
        out.push(...transformGeometry(geometry, spin));
      } else {
        const moved = applyMat(spin, center);
        out.push(
          ...transformGeometry(
            geometry,
            translation(moved.x - center.x, moved.y - center.y),
          ),
        );
      }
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
      key: "angle",
      label: "Sweep",
      type: "number",
      min: -360,
      max: 360,
      suffix: "°",
    },
    { key: "centerX", label: "Center X", type: "number" },
    { key: "centerY", label: "Center Y", type: "number" },
    { key: "rotateCopies", label: "Rotate copies", type: "boolean" },
  ],
  gizmo: {
    point: (p) => ({ x: p.centerX, y: p.centerY }),
    move: (_p, to) => ({
      centerX: Math.round(to.x),
      centerY: Math.round(to.y),
    }),
  },
});
