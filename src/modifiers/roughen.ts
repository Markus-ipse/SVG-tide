import { polyline, resample, smoothThrough } from "../core/geometry";
import { createRandom } from "../core/random";
import { budgetSpacing, defineModifier } from "./types";

export const roughen = defineModifier({
  type: "roughen",
  label: "Roughen",
  description: "Randomly displace the outline for a hand-drawn look",
  defaults: () => ({ amount: 4, detail: 24, seed: 1, smooth: true }),
  apply(geometry, p) {
    const random = createRandom(p.seed);
    const detail = budgetSpacing(geometry, Math.max(2, p.detail));
    return geometry.map((piece) =>
      piece.map((sub) => {
        const { points: spots, edges } = resample(sub, detail);
        const points = spots.map((v, i, all) => {
          // keep the end points of open paths in place
          if (!sub.closed && (i === 0 || i === all.length - 1)) {
            random();
            random();
            return v;
          }
          const angle = random() * Math.PI * 2;
          const r = random() * p.amount;
          return { x: v.x + Math.cos(angle) * r, y: v.y + Math.sin(angle) * r };
        });
        return {
          ...sub,
          edges,
          ...(p.smooth
            ? smoothThrough(points, sub.closed)
            : polyline(points, sub.closed)),
        };
      }),
    );
  },
  fields: [
    {
      key: "amount",
      label: "Amount",
      type: "number",
      min: 0,
      max: 500,
      step: 0.5,
    },
    {
      key: "detail",
      label: "Detail",
      type: "number",
      min: 2,
      max: 500,
      suffix: "px",
    },
    {
      key: "seed",
      label: "Seed",
      type: "number",
      min: 0,
      max: 9999,
      integer: true,
    },
    { key: "smooth", label: "Smooth", type: "boolean" },
  ],
});
