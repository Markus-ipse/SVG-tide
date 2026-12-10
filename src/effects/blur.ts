import { blurPrimitive, defineEffect, FilterPrimitive } from "./types";

export const blur = defineEffect({
  type: "blur",
  label: "Blur",
  description: "Soften the whole object",
  defaults: () => ({ amount: 4 }),
  build: (p, { input, result }): FilterPrimitive[] => [
    blurPrimitive(input, Math.max(0, p.amount), result),
  ],
  extent: (p) => 3 * Math.max(0, p.amount),
  fields: [
    {
      key: "amount",
      label: "Amount",
      type: "number",
      min: 0,
      max: 500,
      step: 0.5,
      suffix: "px",
    },
  ],
});
