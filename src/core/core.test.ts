import { describe, expect, it } from "vitest";
import { demoDoc } from "./demo";
import { ModifierInstance, parseDoc } from "./document";
import { evaluateStack, exportSvg } from "./evaluate";
import { bounds, pathData } from "./geometry";
import { Shape, resizeShape, shapeBounds, shapeToGeometry } from "./shapes";
import { getModifier, MODIFIERS } from "../modifiers";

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
