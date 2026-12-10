import { defineEffect, FilterPrimitive } from "./types";

export const grain = defineEffect({
  type: "grain",
  label: "Grain",
  description: "Noise texture for a printed look",
  defaults: () => ({ amount: 0.3, scale: 1.5, seed: 1 }),
  build: (p, { input, result }): FilterPrimitive[] => [
    {
      tag: "feTurbulence",
      attrs: {
        type: "fractalNoise",
        baseFrequency: 1 / Math.max(0.1, p.scale),
        numOctaves: 2,
        seed: p.seed,
        result: `${result}-noise`,
      },
    },
    {
      // grey noise from the red channel, fully opaque
      tag: "feColorMatrix",
      attrs: {
        in: `${result}-noise`,
        type: "matrix",
        values: "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1",
        result: `${result}-grey`,
      },
    },
    {
      // the input's colours, fully opaque (colour matrices work on
      // un-premultiplied colour), so the mix below can't touch transparency
      tag: "feColorMatrix",
      attrs: {
        in: input,
        type: "matrix",
        values: "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1",
        result: `${result}-opaque`,
      },
    },
    {
      // colour + amount·(noise − ½): lightens and darkens around the original
      tag: "feComposite",
      attrs: {
        in: `${result}-opaque`,
        in2: `${result}-grey`,
        operator: "arithmetic",
        k1: 0,
        k2: 1,
        k3: p.amount,
        k4: -p.amount / 2,
        result: `${result}-mixed`,
      },
    },
    {
      // put the input's own transparency back (shape, soft edges, shadows)
      tag: "feComposite",
      attrs: { in: `${result}-mixed`, in2: input, operator: "in", result },
    },
  ],
  extent: () => 0,
  fields: [
    {
      key: "amount",
      label: "Amount",
      type: "number",
      min: 0,
      max: 1,
      step: 0.05,
    },
    {
      key: "scale",
      label: "Grain size",
      type: "number",
      min: 0.1,
      max: 50,
      step: 0.1,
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
  ],
});
