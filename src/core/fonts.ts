import { Font, parse } from "opentype.js";
import interBoldUrl from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import interUrl from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import monoUrl from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff?url";
import serifUrl from "@fontsource/lora/files/lora-latin-400-normal.woff?url";
import scriptUrl from "@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url";

/**
 * Fonts bundled with the editor (all SIL Open Font License). Text is turned
 * into glyph outlines, so only fonts we can parse are available, and an
 * exported SVG never depends on the viewer's fonts.
 */
export const FONTS = [
  { id: "sans", label: "Sans (Inter)", url: interUrl },
  { id: "sans-bold", label: "Sans Bold (Inter)", url: interBoldUrl },
  { id: "serif", label: "Serif (Lora)", url: serifUrl },
  { id: "mono", label: "Mono (JetBrains Mono)", url: monoUrl },
  { id: "script", label: "Script (Pacifico)", url: scriptUrl },
] as const;

export type FontId = (typeof FONTS)[number]["id"];
export const DEFAULT_FONT: FontId = "sans";

export const isFontId = (v: unknown): v is FontId =>
  FONTS.some((f) => f.id === v);

const loaded = new Map<FontId, Font>();

/** The parsed font, or undefined while it has not loaded (or failed to). */
export const getFont = (id: FontId): Font | undefined => loaded.get(id);

export function registerFont(id: FontId, data: ArrayBuffer) {
  loaded.set(id, parse(data));
}

/**
 * Fetch and parse every bundled font. Geometry code is synchronous, so the
 * app waits for this before its first render. A font that fails to load
 * leaves its text empty rather than blocking the editor.
 */
export async function loadFonts(): Promise<void> {
  const results = await Promise.allSettled(
    FONTS.map(async (f) => {
      // a stalled request must not keep the editor from starting
      const response = await fetch(f.url, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`${response.status} ${f.url}`);
      registerFont(f.id, await response.arrayBuffer());
    }),
  );
  for (const r of results) {
    if (r.status === "rejected") console.warn("Font failed to load", r.reason);
  }
}
