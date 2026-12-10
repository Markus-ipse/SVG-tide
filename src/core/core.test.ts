import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { demoDoc } from "./demo";
import { ModifierInstance, parseDoc } from "./document";
import { evaluateStack, exportSvg, objectFilter } from "./evaluate";
import { bounds, pathData } from "./geometry";
import { Shape, resizeShape, shapeBounds, shapeToGeometry } from "./shapes";
import { getModifier, MODIFIERS } from "../modifiers";
import { FONTS, registerFont } from "./fonts";
import { TextShape, newText, numberLabel, textGeometry } from "./text";
import { bboxCenter, bboxWidth, pointCount } from "./geometry";
import { budgetSpacing, MAX_POINTS } from "../modifiers/types";
import { MAX_FILTER_PAD } from "../effects/filter";

beforeAll(() => {
  // the app fetches the bundled fonts; tests read the same files from disk
  for (const f of FONTS) {
    const file = f.url
      .slice(f.url.indexOf("node_modules/"))
      .replace(/\?.*$/, "");
    const data = readFileSync(file);
    registerFont(
      f.id,
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    );
  }
});

const rect: Shape = {
  kind: "rect",
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  radius: 0,
};

const mod = (
  type: string,
  params: Record<string, number | boolean | string> = {},
  enabled = true,
): ModifierInstance => ({
  id: type + Math.random(),
  type,
  name: type,
  enabled,
  expanded: true,
  params: { ...getModifier(type)!.defaults(shapeBounds(rect)), ...params },
});

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("geometry", () => {
  it("computes exact bounds for curves", () => {
    const b = shapeBounds({ kind: "ellipse", cx: 10, cy: 20, rx: 30, ry: 5 });
    close(b.minX, -20);
    close(b.maxX, 40);
    close(b.minY, 15);
    close(b.maxY, 25);
  });

  it("serialises path data", () => {
    expect(pathData(shapeToGeometry(rect)[0])).toBe("M0 0L100 0L100 50L0 50Z");
  });

  it("resizes shapes to a new bounding box", () => {
    const resized = resizeShape(rect, shapeBounds(rect), {
      minX: -10,
      minY: 0,
      maxX: 190,
      maxY: 25,
    });
    expect(shapeBounds(resized)).toEqual({
      minX: -10,
      minY: 0,
      maxX: 190,
      maxY: 25,
    });
  });
});

describe("modifiers", () => {
  it("mirror duplicates across the axis", () => {
    const out = evaluateStack(rect, [mod("mirror", { centerX: 120 })]);
    expect(out).toHaveLength(2);
    expect(bounds(out)).toEqual({ minX: 0, minY: 0, maxX: 240, maxY: 50 });
  });

  it("mirror on both axes gives four copies", () => {
    expect(evaluateStack(rect, [mod("mirror", { y: true })])).toHaveLength(4);
  });

  it("array repeats with a relative offset", () => {
    const out = evaluateStack(rect, [mod("array", { count: 4, relativeX: 2 })]);
    expect(out).toHaveLength(4);
    close(bounds(out).maxX, 700);
  });

  it("radial array places copies around the centre", () => {
    const out = evaluateStack(rect, [
      mod("radial", { count: 4, centerX: 50, centerY: 125 }),
    ]);
    expect(out).toHaveLength(4);
    const b = bounds(out);
    close(b.minY, 0);
    close(b.maxY, 250);
    close(b.minX, -75);
    close(b.maxX, 175);
  });

  it("stack order matters", () => {
    const array = mod("array", { count: 2, relativeX: 1 });
    const mirror = mod("mirror", { centerX: 0 });
    const a = bounds(evaluateStack(rect, [array, mirror]));
    const b = bounds(evaluateStack(rect, [mirror, array]));
    expect(a).toEqual({ minX: -200, minY: 0, maxX: 200, maxY: 50 });
    expect(b).toEqual({ minX: -100, minY: 0, maxX: 300, maxY: 50 });
  });

  it("skips disabled modifiers", () => {
    expect(evaluateStack(rect, [mod("array", {}, false)])).toHaveLength(1);
  });

  it("round corners keeps the outline closed and inside the original", () => {
    const [[sub]] = evaluateStack(rect, [mod("roundCorners", { radius: 10 })]);
    expect(sub.closed).toBe(true);
    expect(sub.segments.filter((s) => s.type === "C")).toHaveLength(4);
    expect(sub.segments[sub.segments.length - 1].to).toEqual(sub.start);
    const b = bounds([[sub]]);
    close(b.minX, 0);
    close(b.maxX, 100);
    close(b.maxY, 50);
  });

  it("roughen is deterministic per seed", () => {
    const run = (seed: number) =>
      JSON.stringify(evaluateStack(rect, [mod("roughen", { seed })]));
    expect(run(3)).toBe(run(3));
    expect(run(3)).not.toBe(run(4));
  });

  it("every modifier produces finite geometry from its defaults", () => {
    for (const def of MODIFIERS) {
      const b = bounds(evaluateStack(rect, [mod(def.type)]));
      expect(Object.values(b).every(Number.isFinite), def.type).toBe(true);
    }
  });
});

describe("export", () => {
  it("writes one path per evaluated piece", () => {
    const svg = exportSvg(demoDoc());
    expect(svg.startsWith("<svg xmlns")).toBe(true);
    expect(svg.match(/<path /g)).toHaveLength(10 + 10 + 1);
    expect(svg).not.toMatch(/NaN|undefined/);
  });
});

describe("parseDoc", () => {
  it("round-trips a valid document", () => {
    const doc = demoDoc();
    const parsed = parseDoc(JSON.parse(JSON.stringify(doc)))!;
    expect(exportSvg(parsed)).toBe(exportSvg(doc));
  });

  it("drops malformed objects and repairs bad values", () => {
    const parsed = parseDoc({
      width: "wide",
      objects: [
        { shape: { kind: "path" } },
        { shape: { kind: "banana" } },
        {
          shape: { kind: "polygon", sides: NaN, rx: 1e99 },
          style: { fill: 5 },
          modifiers: [
            { type: "array", params: { count: 1e9 } },
            { type: "nope" },
            { type: "mirror" },
          ],
        },
      ],
    })!;
    expect(parsed.width).toBe(800);
    expect(parsed.objects).toHaveLength(1);
    const [o] = parsed.objects;
    expect(o.modifiers.map((m) => m.type)).toEqual(["array", "mirror"]);
    expect(o.modifiers[0].params.count).toBe(200);
    expect(() => exportSvg(parsed)).not.toThrow();
    expect(parseDoc("nope")).toBeNull();
  });

  it("caps runaway duplication", () => {
    const stack = [1, 2, 3].map(() => mod("array", { count: 500 }));
    expect(evaluateStack(rect, stack).length).toBeLessThanOrEqual(20000);
  });
});

describe("text", () => {
  const numbered = (patch: Partial<TextShape> = {}): TextShape => ({
    ...newText("#"),
    ...patch,
  });
  const textMod = (shape: Shape, type: string, params = {}) => ({
    ...mod(type, params),
    params: { ...getModifier(type)!.defaults(shapeBounds(shape)), ...params },
  });

  it("turns text into closed glyph outlines in one piece", () => {
    const geometry = textGeometry(newText("bo"));
    expect(geometry).toHaveLength(1);
    // b and o both have a hole
    expect(geometry[0]).toHaveLength(4);
    expect(geometry[0].every((s) => s.closed)).toBe(true);
    expect(pathData(geometry[0])).not.toMatch(/NaN/);
  });

  it("centres the text on its anchor", () => {
    const c = bboxCenter(
      bounds(textGeometry({ ...newText("H"), x: 10, y: 20 })),
    );
    expect(Math.abs(c.x - 10)).toBeLessThan(1);
    expect(Math.abs(c.y - 20)).toBeLessThan(1);
  });

  it("numbers with start, step, wrap and digits", () => {
    const clock = numbered({ start: 12, wrap: 12 });
    expect([0, 1, 2, 11, 12].map((i) => numberLabel(clock, i))).toEqual([
      "12",
      "1",
      "2",
      "11",
      "12",
    ]);
    expect(numberLabel(numbered({ start: 0, step: 5, digits: 2 }), 1)).toBe(
      "05",
    );
    expect(numberLabel(numbered({ start: -1 }), 0)).toBe("-1");
  });

  it("builds a clock face: 12 at the top, counting clockwise, upright", () => {
    const shape = numbered({ start: 12, wrap: 12 });
    const radial = textMod(shape, "radial", {
      count: 12,
      angle: 360,
      centerX: 0,
      centerY: 200,
      rotateCopies: false,
    });
    const pieces = evaluateStack(shape, [radial]);
    expect(pieces).toHaveLength(12);
    pieces.forEach((piece, i) => {
      // each copy shows its own number…
      const own = bounds(textGeometry(shape, i));
      expect(bboxWidth(bounds([piece]))).toBeCloseTo(bboxWidth(own), 6);
      // …centred on an even ring around the pivot, wide numbers included
      const c = bboxCenter(bounds([piece]));
      expect(Math.hypot(c.x, c.y - 200)).toBeCloseTo(200, -1);
    });
    // copy 1 ("1") is at one o'clock: right of and below "12"
    const one = bboxCenter(bounds([pieces[1]]));
    expect(one.x).toBeGreaterThan(50);
    expect(one.y).toBeGreaterThan(0);
  });

  it("continues the count through nested duplicators", () => {
    const shape = numbered();
    const row = textMod(shape, "array", {
      count: 3,
      relativeX: 0,
      offsetX: 100,
    });
    const rows = textMod(shape, "array", {
      count: 4,
      relativeX: 0,
      offsetY: 100,
    });
    const pieces = evaluateStack(shape, [row, rows]);
    expect(pieces).toHaveLength(12);
    pieces.forEach((piece, i) => {
      expect(bboxWidth(bounds([piece]))).toBeCloseTo(
        bboxWidth(bounds(textGeometry(shape, i))),
        6,
      );
    });
    // 4 is the start of the second row
    const four = bboxCenter(bounds([pieces[3]]));
    expect(four.y).toBeCloseTo(bboxCenter(bounds([pieces[0]])).y + 100, -1);
  });

  it("does not count up through Mirror", () => {
    const shape = numbered();
    const pieces = evaluateStack(shape, [textMod(shape, "mirror")]);
    expect(pieces).toHaveLength(2);
    expect(bboxWidth(bounds([pieces[1]]))).toBeCloseTo(
      bboxWidth(bounds([pieces[0]])),
      6,
    );
  });

  it("keeps text without # identical across copies", () => {
    const shape = newText("A");
    const pieces = evaluateStack(shape, [
      textMod(shape, "array", { count: 3 }),
    ]);
    expect(pieces).toHaveLength(3);
  });

  it("caps copies by size, not only by piece count", () => {
    const long = newText("x".repeat(100));
    const plain = evaluateStack(long, [
      textMod(long, "array", { count: 20000 }),
    ]);
    expect(pointCount(plain)).toBeLessThanOrEqual(MAX_POINTS);
    expect(plain.length).toBeGreaterThan(1);
    // numbered copies grow ("1" → "19999"), so the cap is checked per copy
    const shape = numbered();
    const counted = evaluateStack(shape, [
      textMod(shape, "array", { count: 20000 }),
    ]);
    expect(pointCount(counted)).toBeLessThanOrEqual(MAX_POINTS);
  });

  it("keeps Wave and Roughen within the point limit on huge text", () => {
    const huge = { ...newText("W".repeat(2000)), size: 5000 };
    for (const [type, params] of [
      ["wave", { wavelength: 2 }],
      ["roughen", { detail: 2 }],
    ] as const) {
      const out = evaluateStack(huge, [textMod(huge, type, params)]);
      // resample may add one point per input segment on top of the budget
      expect(pointCount(out)).toBeLessThanOrEqual(
        MAX_POINTS + pointCount(shapeToGeometry(huge)),
      );
    }
    // shapes well under the limit keep the spacing asked for
    expect(budgetSpacing(shapeToGeometry(newText("Hi")), 2)).toBe(2);
  });

  it("resizes text by changing its size and stretch", () => {
    const shape = newText("Hi");
    const box = shapeBounds(shape);
    const resized = resizeShape(shape, box, {
      ...box,
      maxX: box.minX + bboxWidth(box) * 2,
      maxY: box.minY + (box.maxY - box.minY) * 2,
    }) as TextShape;
    expect(resized.size).toBeCloseTo(96, 6);
    expect(resized.stretch).toBeCloseTo(1, 6);
  });

  it("survives a save and load", () => {
    const doc = {
      ...demoDoc(),
      objects: [
        {
          ...demoDoc().objects[0],
          shape: numbered({ start: 12, wrap: 12, font: "serif" }),
          modifiers: [mod("radial")],
        },
      ],
    };
    const parsed = parseDoc(JSON.parse(JSON.stringify(doc)))!;
    expect(parsed.objects[0].shape).toEqual(doc.objects[0].shape);
    expect(exportSvg(parsed)).toBe(exportSvg(doc));
    const bad = parseDoc({
      objects: [{ shape: { kind: "text", text: 5, font: "comic", size: -3 } }],
    })!;
    expect(bad.objects[0].shape).toMatchObject({
      text: "",
      font: "sans",
      size: 1,
    });
  });
});

describe("effects", () => {
  const withEffects = (effects: unknown[], extra: object = {}) =>
    parseDoc({
      objects: [
        {
          shape: { kind: "rect", width: 100, height: 50, radius: 0 },
          style: { fill: "#ff0000", stroke: null },
          effects,
          ...extra,
        },
      ],
    })!;

  it("loads effects, repairing bad values and dropping unknown ones", () => {
    const doc = withEffects([
      { type: "blur", params: { amount: 1e9 } },
      { type: "sparkle" },
      { type: "shadow", params: { color: "url(#evil)", offsetX: 3 } },
    ]);
    const [o] = doc.objects;
    expect(o.effects.map((e) => e.type)).toEqual(["blur", "shadow"]);
    expect(o.effects[0].params.amount).toBe(500);
    expect(o.effects[1].params.color).toBe("#000000");
    expect(o.effects[1].params.offsetX).toBe(3);
    // documents saved before effects existed load with none
    expect(
      parseDoc({ objects: [{ shape: rect }] })!.objects[0].effects,
    ).toEqual([]);
  });

  it("exports effects as a filter that is not cut off", () => {
    const doc = withEffects([{ type: "blur", params: { amount: 10 } }]);
    const svg = exportSvg(doc);
    expect(svg).toContain(
      '<filter id="effects-1" filterUnits="userSpaceOnUse"',
    );
    expect(svg).toContain('stdDeviation="10"');
    expect(svg).toContain('filter="url(#effects-1)"');
    const filter = objectFilter(
      doc.objects[0],
      evaluateStack(doc.objects[0].shape, []),
    )!;
    // padded by the blur's reach (3σ) on every side
    expect(filter.x).toBeLessThanOrEqual(-30);
    expect(filter.width).toBeGreaterThanOrEqual(160);
    // survives a save and load
    expect(exportSvg(parseDoc(JSON.parse(JSON.stringify(doc)))!)).toBe(svg);
  });

  it("chains effects in order and skips disabled ones", () => {
    const doc = withEffects([
      { type: "glow" },
      { type: "blur", enabled: false },
      { type: "grain" },
    ]);
    const o = doc.objects[0];
    const spec = objectFilter(o, evaluateStack(o.shape, []))!;
    const blurs = spec.primitives.filter((p) => p.tag === "feGaussianBlur");
    expect(blurs).toHaveLength(1); // the glow's own; the disabled blur is gone
    const last = spec.primitives[spec.primitives.length - 1];
    expect(last.attrs.in2).toBe("fx0"); // grain reads the glow's result
    o.effects.forEach((e) => (e.enabled = false));
    expect(objectFilter(o, evaluateStack(o.shape, []))).toBeNull();
    expect(exportSvg(doc)).not.toContain("<defs>");
  });

  it("limits how far effects can reach, even from a hostile file", () => {
    const doc = withEffects(
      Array.from({ length: 50 }, () => ({
        type: "shadow",
        params: { offsetX: 1e6, offsetY: 1e6, blur: 1e6 },
      })),
    );
    const o = doc.objects[0];
    expect(o.effects[0].params.offsetX).toBe(1000);
    const spec = objectFilter(o, evaluateStack(o.shape, []))!;
    expect(spec.width).toBeLessThanOrEqual(100 + 2 * MAX_FILTER_PAD);
  });

  it("keeps a shadow's direction on the page when the object rotates", () => {
    const doc = withEffects(
      [{ type: "shadow", params: { offsetX: 6, offsetY: 0 } }],
      { rotation: 90 },
    );
    const o = doc.objects[0];
    const spec = objectFilter(o, evaluateStack(o.shape, []))!;
    const offset = spec.primitives.find((p) => p.tag === "feOffset")!;
    // local −y is page +x after a 90° turn
    expect(offset.attrs.dx).toBeCloseTo(0);
    expect(offset.attrs.dy).toBeCloseTo(-6);
  });
});
