import { polyline, resample } from "../core/geometry";
import { toRadians } from "../core/vec";
import { budgetSpacing, defineModifier } from "./types";

export const wave = defineModifier({
  type: "wave",
  label: "Wave",
  description: "Bend the shape along a sine wave",
  defaults: () => ({
    amplitude: 10,
    wavelength: 80,
    phase: 0,
    direction: "vertical" as string,
  }),
  apply(geometry, p) {
    const wavelength = Math.max(2, Math.abs(p.wavelength));
    const phase = toRadians(p.phase);
    const k = (Math.PI * 2) / wavelength;
    const spacing = budgetSpacing(geometry, wavelength / 16);
    return geometry.map((piece) =>
      piece.map((sub) => {
        const { points, edges } = resample(sub, spacing);
        return {
          ...sub,
          edges,
          ...polyline(
            points.map((v) =>
              p.direction === "vertical"
                ? { x: v.x, y: v.y + p.amplitude * Math.sin(v.x * k + phase) }
                : { x: v.x + p.amplitude * Math.sin(v.y * k + phase), y: v.y },
            ),
            sub.closed,
          ),
        };
      }),
    );
  },
  fields: [
    { key: "amplitude", label: "Amplitude", type: "number" },
    {
      key: "wavelength",
      label: "Wavelength",
      type: "number",
      min: 2,
      max: 5000,
    },
    { key: "phase", label: "Phase", type: "number", step: 5, suffix: "°" },
    {
      key: "direction",
      label: "Displace",
      type: "select",
      options: [
        { value: "vertical", label: "Vertically" },
        { value: "horizontal", label: "Horizontally" },
      ],
    },
  ],
});
