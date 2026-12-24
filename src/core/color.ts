import { isHexColor } from "../effects/types";
import { SideShade } from "./geometry";

/**
 * The colour of a shaded side: `fill` mixed towards black, less so the more
 * the side faces the light. A fill too dark for black to show is mixed towards
 * white instead, more so towards the light. Colours other than "#rrggbb" are
 * returned unchanged.
 */
export function shadeColor(fill: string, { amount, light }: SideShade): string {
  if (!isHexColor(fill)) return fill;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
  const dark = 0.299 * r + 0.587 * g + 0.114 * b < 60;
  const target = dark ? 255 : 0;
  const mix = amount * (1 + (dark ? 0.6 : -0.6) * light);
  const k = Math.min(1, Math.max(0, mix));
  return (
    "#" +
    [r, g, b]
      .map((c) =>
        Math.round(c + (target - c) * k)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
