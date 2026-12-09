import { mapGeometry } from "../core/geometry";
import { MAX_PIECES, defineModifier } from "./types";

export const mirror = defineModifier({
  type: "mirror",
  label: "Mirror",
  description: "Reflect the shape across one or both axes",
  defaults: (bbox) => ({
    x: true,
    y: false,
    centerX: Math.round(bbox.maxX),
    centerY: Math.round(bbox.maxY),
  }),
  apply(geometry, p) {
    if (geometry.length * 4 > MAX_PIECES) return geometry;
    let out = geometry;
    if (p.x) {
      out = [
        ...out,
        ...mapGeometry(out, (v) => ({ x: 2 * p.centerX - v.x, y: v.y })),
      ];
    }
    if (p.y) {
      out = [
        ...out,
        ...mapGeometry(out, (v) => ({ x: v.x, y: 2 * p.centerY - v.y })),
      ];
    }
    return out;
  },
  fields: [
    { key: "x", label: "Axis X", type: "boolean" },
    { key: "y", label: "Axis Y", type: "boolean" },
    { key: "centerX", label: "Center X", type: "number", visible: (p) => p.x },
    { key: "centerY", label: "Center Y", type: "number", visible: (p) => p.y },
  ],
  gizmo: {
    point: (p) => ({ x: p.centerX, y: p.centerY }),
    // only the enabled axes follow the handle
    move: (p, to) => ({
      ...(p.x ? { centerX: Math.round(to.x) } : {}),
      ...(p.y ? { centerY: Math.round(to.y) } : {}),
    }),
    guides: (p) => ({ vertical: p.x, horizontal: p.y }),
  },
});
