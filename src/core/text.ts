import { Font, Glyph, PathCommand } from "opentype.js";
import { DEFAULT_FONT, FontId, getFont } from "./fonts";
import { BBox, Geometry, Subpath, bounds } from "./geometry";
import { Vec } from "./vec";

export type TextAlign = "start" | "middle" | "end";

/**
 * Text, turned into glyph outlines so every modifier can work on it.
 * `x`/`y` is the anchor: the alignment point horizontally, the middle of the
 * capital letters vertically, so numbers sit centred on it.
 */
export interface TextShape {
  kind: "text";
  text: string;
  font: FontId;
  /** Font size in canvas units. */
  size: number;
  x: number;
  y: number;
  align: TextAlign;
  /** Extra space after each character, in em. */
  letterSpacing: number;
  /** Distance between baselines, in em. */
  lineHeight: number;
  /** Horizontal scale; 1 = the font's own proportions. */
  stretch: number;
  /** Numbering for `#` in the text: copy i shows start + i * step. */
  start: number;
  step: number;
  /** When above 0, numbers above this start over from 1 (12 → 1 on a clock). */
  wrap: number;
  /** Minimum number of digits, padded with zeros. */
  digits: number;
}

/** Longest text kept; a saved document is cut to this on load. */
export const MAX_TEXT_LENGTH = 2000;

/** A new text, anchored at the origin. */
export const newText = (text = "Text"): TextShape => ({
  kind: "text",
  text,
  font: DEFAULT_FONT,
  size: 48,
  x: 0,
  y: 0,
  align: "middle",
  letterSpacing: 0,
  lineHeight: 1.2,
  stretch: 1,
  start: 1,
  step: 1,
  wrap: 0,
  digits: 1,
});

/** The text has a `#` that copies number. */
export const isNumbered = (shape: { kind: string; text?: string }) =>
  shape.kind === "text" && !!shape.text?.includes("#");

export function numberLabel(shape: TextShape, index: number): string {
  let n = shape.start + shape.step * index;
  if (shape.wrap > 0)
    n = ((((n - 1) % shape.wrap) + shape.wrap) % shape.wrap) + 1;
  const digits = String(Math.abs(n)).padStart(shape.digits, "0");
  return n < 0 ? `-${digits}` : digits;
}

/** The text copy number `index` displays. */
export const textContent = (shape: TextShape, index = 0) =>
  shape.text.replace(/#/g, () => numberLabel(shape, index));

interface Line {
  text: string;
  /** Left edge of the line, before stretching about the anchor. */
  left: number;
  width: number;
  baseline: number;
}

function layout(shape: TextShape, index: number) {
  const font = getFont(shape.font);
  if (!font) return null;
  const options = { kerning: true, letterSpacing: shape.letterSpacing };
  const scale = shape.size / font.unitsPerEm;
  const capHeight =
    (font.tables.os2?.sCapHeight || font.ascender * 0.7) * scale;
  const lineGap = shape.size * shape.lineHeight;
  const texts = textContent(shape, index).split("\n");
  // centre the block between the first line's cap height and the last baseline
  const firstBaseline =
    shape.y - ((texts.length - 1) * lineGap - capHeight) / 2;
  const lines: Line[] = texts.map((text, i) => {
    const glyphs = Array.from(text).length;
    // opentype adds the spacing after every glyph, the last one included
    const width =
      font.getAdvanceWidth(text, shape.size, options) -
      (glyphs ? shape.letterSpacing * shape.size : 0);
    const shift =
      shape.align === "start"
        ? 0
        : shape.align === "middle"
          ? width / 2
          : width;
    return {
      text,
      left: shape.x - shift,
      width,
      baseline: firstBaseline + i * lineGap,
    };
  });
  return { font, options, lines, capHeight };
}

/** Each glyph's outline in font units (y down), built once per font. */
const glyphCache = new WeakMap<Font, Map<number, PathCommand[]>>();

function glyphCommands(font: Font, glyph: Glyph): PathCommand[] {
  let cache = glyphCache.get(font);
  if (!cache) glyphCache.set(font, (cache = new Map()));
  let commands = cache.get(glyph.index);
  if (!commands) {
    commands = glyph.getPath(0, 0, font.unitsPerEm).commands as PathCommand[];
    cache.set(glyph.index, commands);
  }
  return commands;
}

/** Append path commands as subpaths, mapping each point through `at`. */
function addCommands(
  commands: PathCommand[],
  at: (x: number, y: number) => Vec,
  subpaths: Subpath[],
) {
  let current: Subpath | null = null;
  let pen: Vec = { x: 0, y: 0 };
  const finish = () => {
    if (current && current.segments.length) subpaths.push(current);
    current = null;
  };
  for (const c of commands) {
    if (c.type === "M") {
      finish();
      pen = at(c.x, c.y);
      current = { start: pen, segments: [], closed: false };
    } else if (c.type === "Z") {
      if (current) current.closed = true;
      finish();
    } else if (current) {
      const to = at(c.x, c.y);
      if (c.type === "L") {
        current.segments.push({ type: "L", to });
      } else if (c.type === "C") {
        current.segments.push({
          type: "C",
          c1: at(c.x1, c.y1),
          c2: at(c.x2, c.y2),
          to,
        });
      } else {
        // quadratic → cubic
        const q = at(c.x1, c.y1);
        current.segments.push({
          type: "C",
          c1: {
            x: pen.x + (2 / 3) * (q.x - pen.x),
            y: pen.y + (2 / 3) * (q.y - pen.y),
          },
          c2: {
            x: to.x + (2 / 3) * (q.x - to.x),
            y: to.y + (2 / 3) * (q.y - to.y),
          },
          to,
        });
      }
      pen = to;
    }
  }
  finish();
}

/** Glyph outlines of the text as one piece (so letter holes stay holes). */
export function textGeometry(shape: TextShape, index = 0): Geometry {
  const result = layout(shape, index);
  if (!result) return [];
  const { font, options, lines } = result;
  const scale = shape.size / font.unitsPerEm;
  const subpaths: Subpath[] = [];
  for (const line of lines) {
    if (!line.text.trim()) continue;
    // positions only; each glyph's outline comes from the cache
    font.forEachGlyph(line.text, 0, 0, shape.size, options, (glyph, gx) =>
      addCommands(
        glyphCommands(font, glyph),
        (x, y) => ({
          x: shape.x + (line.left + gx + x * scale - shape.x) * shape.stretch,
          y: line.baseline + y * scale,
        }),
        subpaths,
      ),
    );
  }
  return subpaths.length ? [subpaths] : [];
}

/**
 * Selection box: the glyphs plus the line boxes, so the box stays put while
 * typing and an empty text can still be grabbed.
 */
export function textBounds(shape: TextShape): BBox {
  const result = layout(shape, 0);
  const glyphs = bounds(textGeometry(shape));
  if (!result) return glyphs;
  const box: BBox = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const line of result.lines) {
    const left = shape.x + (line.left - shape.x) * shape.stretch;
    box.minX = Math.min(box.minX, left);
    box.maxX = Math.max(box.maxX, left + line.width * shape.stretch);
    box.minY = Math.min(box.minY, line.baseline - result.capHeight);
    box.maxY = Math.max(box.maxY, line.baseline);
  }
  const hasGlyphs = glyphs.maxX > glyphs.minX || glyphs.maxY > glyphs.minY;
  if (!hasGlyphs) return box;
  return {
    minX: Math.min(box.minX, glyphs.minX),
    minY: Math.min(box.minY, glyphs.minY),
    maxX: Math.max(box.maxX, glyphs.maxX),
    maxY: Math.max(box.maxY, glyphs.maxY),
  };
}
