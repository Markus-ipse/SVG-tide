import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { demoDoc } from "./demo";
import { MAX_DOC_POINTS, ModifierInstance, parseDoc } from "./document";
import { evaluateStack, exportSvg, objectFilter } from "./evaluate";
import { Geometry, Piece, bounds, cubicAt, pathData } from "./geometry";
import { Shape, resizeShape, shapeBounds, shapeToGeometry } from "./shapes";
import { getModifier, MODIFIERS } from "../modifiers";
import { FONTS, registerFont } from "./fonts";
import { TextShape, newText, numberLabel, textGeometry } from "./text";
import {
  SplineShape,
  insertPoint,
  nearestSpan,
  removePoint,
  splineSubpath,
} from "./spline";
import { bboxCenter, bboxHeight, bboxWidth, pointCount } from "./geometry";
import { budgetSpacing, MAX_PIECES, MAX_POINTS } from "../modifiers/types";
import { MAX_FILTER_PAD } from "../effects/filter";
import { shadeColor } from "./color";
import {
  Perspective,
  Scene,
  defaultPerspective,
  depthForScale,
  depthHandle,
  depthScale,
  scaleAlong,
  snapToPerspective,
} from "./perspective";
import { projectGeometry } from "./project";
import { Vec, cross, distance, sub } from "./vec";
import { depthHandles } from "../ui/depthHandles";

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

describe("curves and editable paths", () => {
  const curve = (
    points: [number, number, boolean?][],
    closed = false,
    smoothness = 1,
  ): SplineShape => ({
    kind: "spline",
    points: points.map(([x, y, corner]) => ({ x, y, corner: !!corner })),
    closed,
    smoothness,
  });

  it("passes through every point", () => {
    const shape = curve([
      [0, 0],
      [50, 40],
      [100, 0],
      [150, 40],
    ]);
    const sub = splineSubpath(shape);
    expect(sub.start).toEqual({ x: 0, y: 0 });
    expect(sub.segments.map((s) => s.to)).toEqual([
      { x: 50, y: 40 },
      { x: 100, y: 0 },
      { x: 150, y: 40 },
    ]);
    expect(sub.segments.every((s) => s.type === "C")).toBe(true);
  });

  it("draws straight lines between corners and at smoothness 0", () => {
    const pen = curve(
      [
        [0, 0, true],
        [50, 40, true],
        [100, 0, true],
      ],
      true,
    );
    const sub = splineSubpath(pen);
    expect(sub.segments.every((s) => s.type === "L")).toBe(true);
    expect(sub.segments).toHaveLength(3); // closed: back to the start
    const flat = splineSubpath(
      curve(
        [
          [0, 0],
          [50, 40],
          [100, 0],
        ],
        false,
        0,
      ),
    );
    expect(flat.segments.every((s) => s.type === "L")).toBe(true);
  });

  it("makes a sharp corner where a point is a corner", () => {
    const sub = splineSubpath(
      curve([
        [0, 0],
        [50, 40, true],
        [100, 0],
      ]),
    );
    const [a, b] = sub.segments;
    // handles collapse onto the corner point on both sides
    expect(a.type === "C" && a.c2).toEqual({ x: 50, y: 40 });
    expect(b.type === "C" && b.c1).toEqual({ x: 50, y: 40 });
  });

  it("doesn't loop when two points are close together", () => {
    // the shape that looped in the browser with a uniform Catmull-Rom curve
    const sub = splineSubpath(
      curve([
        [-75, -180],
        [63, 92],
        [75, 100],
        [225, -100],
      ]),
    );
    const span = sub.segments[1];
    if (span.type !== "C") throw new Error("expected a curve");
    const from = { x: 63, y: 92 };
    const length = Math.hypot(75 - 63, 100 - 92);
    // handles shorter than the span itself can't make the curve loop back
    expect(Math.hypot(span.c1.x - from.x, span.c1.y - from.y)).toBeLessThan(
      length,
    );
    expect(Math.hypot(span.c2.x - 75, span.c2.y - 100)).toBeLessThan(length);
  });

  it("adds and removes points", () => {
    const shape = curve([
      [0, 0, true],
      [100, 0, true],
    ]);
    const span = nearestSpan(shape, { x: 40, y: 3 }, 5)!;
    expect(span.index).toBe(0);
    expect(span.point.x).toBeCloseTo(40, 0);
    expect(nearestSpan(shape, { x: 40, y: 30 }, 5)).toBeNull();
    const added = insertPoint(shape, 0, span.point);
    expect(added.points).toHaveLength(3);
    // a point added between two corners stays a corner, so the line stays straight
    expect(added.points[1].corner).toBe(true);
    expect(removePoint(added, 1).points).toHaveLength(2);
    expect(removePoint(shape, 0)).toBe(shape); // never fewer than 2
    const triangle = curve(
      [
        [0, 0],
        [50, 50],
        [100, 0],
      ],
      true,
    );
    expect(removePoint(triangle, 0).closed).toBe(false);
  });

  it("resizes by moving the points", () => {
    const shape = curve([
      [0, 0],
      [100, 50, true],
    ]);
    const box = shapeBounds(shape);
    const out = resizeShape(shape, box, {
      ...box,
      maxX: box.minX + bboxWidth(box) * 2,
    }) as SplineShape;
    expect(out.points[1]).toEqual({ x: 200, y: 50, corner: true });
  });

  it("works with modifiers and survives a save and load", () => {
    const shape = curve(
      [
        [0, 0],
        [40, -60],
        [80, 0],
      ],
      true,
    );
    expect(
      evaluateStack(shape, [
        mod("radial", { count: 6, centerX: 40, centerY: 60 }),
      ]),
    ).toHaveLength(6);
    const doc = parseDoc({ objects: [{ shape }] })!;
    expect(doc.objects[0].shape).toEqual(shape);
  });

  it("limits the total points a file can load", () => {
    const big = {
      shape: {
        kind: "spline",
        points: Array.from({ length: 2000 }, (_, i) => ({ x: i, y: 0 })),
      },
    };
    const doc = parseDoc({ objects: Array.from({ length: 5000 }, () => big) })!;
    const total = doc.objects.reduce(
      (n, o) => n + (o.shape as SplineShape).points.length,
      0,
    );
    expect(total).toBeLessThanOrEqual(MAX_DOC_POINTS);
    expect(doc.objects.length).toBeGreaterThan(0);
  });

  it("repairs bad curves from a file", () => {
    const load = (shape: unknown) =>
      parseDoc({ objects: [{ shape }] })!.objects;
    expect(load({ kind: "spline", points: [{ x: 1, y: 1 }] })).toHaveLength(0);
    expect(
      load({ kind: "spline", points: [{ x: 1 }, { x: 2, y: 2 }] }),
    ).toHaveLength(0);
    const [o] = load({
      kind: "spline",
      points: [
        { x: 0, y: 0, corner: "yes" },
        { x: 10, y: 0 },
      ],
      closed: true,
      smoothness: 99,
    });
    const s = o.shape as SplineShape;
    expect(s.closed).toBe(false); // two points can't enclose anything
    expect(s.smoothness).toBe(2);
    expect(s.points[0].corner).toBe(false);
  });
});

describe("perspective", () => {
  const scene = (x: number, y: number, viewDistance = 100): Scene => ({
    vanishing: { x, y },
    distance: viewDistance,
    rotation: 0,
  });
  const drawn = (shape: Shape, modifiers: ModifierInstance[], at: Scene) =>
    projectGeometry(evaluateStack(shape, modifiers), at);
  // depth 100 at view distance 100: the far side is half as big
  const extruded = (shape: Shape, at: Scene, params = {}) =>
    drawn(shape, [mod("extrude", { depth: 100, ...params })], at);
  /** Distance from `v` to the endless line through a and b. */
  const offLine = (v: Vec, a: Vec, b: Vec) =>
    Math.abs(cross(sub(b, a), sub(v, a))) / distance(a, b);
  const persp: Perspective = {
    ...defaultPerspective(800, 600),
    enabled: true,
    x: 400,
    y: 200,
  };

  it("extrudes a box towards the vanishing point, showing only visible sides", () => {
    const at = scene(300, -100); // up and to the right of the 100 × 50 box
    const out = extruded(rect, at);
    expect(out).toHaveLength(3); // top, right, front
    expect(pathData(out[2])).toBe(pathData(shapeToGeometry(rect)[0])); // the front goes on top
    const d = out.map(pathData);
    expect(d).toContain("M0 0L100 0L200 -50L150 -50Z");
    expect(d).toContain("M100 0L100 50L200 -25L200 -50Z");
    for (const [side] of out.slice(0, 2)) {
      const [, to, back] = [side.start, ...side.segments.map((s) => s.to)];
      expect(offLine(at.vanishing, to, back)).toBeLessThan(1e-9);
      expect(side.side!.amount).toBeGreaterThan(0);
    }
  });

  it("shows no sides when the vanishing point is behind the front", () => {
    expect(extruded(rect, scene(50, 25))).toHaveLength(1);
  });

  it("shows the inside when the front is open, like a room", () => {
    const out = extruded(rect, scene(50, 25), { open: true });
    expect(out).toHaveLength(5); // back wall, then the four sides
    expect(bounds([out[0]])).toEqual({
      minX: 25,
      minY: 12.5,
      maxX: 75,
      maxY: 37.5,
    });
    const light = out.slice(1).map(([s]) => s.side!.light);
    const floor = out.slice(1).findIndex((p) => bounds([p]).minY >= 37.5);
    expect(light[floor]).toBe(Math.max(...light)); // lit from above
  });

  it("gives a cylinder one smooth side that ends at its silhouette", () => {
    const at = scene(400, 60);
    const circle: Shape = { kind: "ellipse", cx: 0, cy: 0, rx: 50, ry: 50 };
    const out = extruded(circle, at);
    expect(out).toHaveLength(2);
    const [side] = out[0];
    // the edge from the front to the back is a tangent of the circle
    const line = side.segments.findIndex((s) => s.type === "L");
    const from = side.segments[line - 1].to;
    const to = side.segments[line].to;
    expect(offLine(at.vanishing, from, to)).toBeLessThan(1e-6);
    expect(offLine({ x: 0, y: 0 }, from, to)).toBeCloseTo(50, 1);
  });

  it("shows the inside of holes, whichever way the outline is drawn", () => {
    const ring = (flip: 1 | -1): Shape => {
      const square = (r: number, dir: number) => {
        const points = [
          { x: -r, y: -r * dir },
          { x: r, y: -r * dir },
          { x: r, y: r * dir },
          { x: -r, y: r * dir },
        ];
        return {
          start: points[0],
          segments: points.slice(1).map((to) => ({ type: "L" as const, to })),
          closed: true,
        };
      };
      return { kind: "path", pieces: [[square(50, flip), square(20, -flip)]] };
    };
    for (const flip of [1, -1] as const) {
      // straight to the right: the outer right side, and all of the hole's
      // sides but the right one
      const out = extruded(ring(flip), scene(500, 0));
      expect(out).toHaveLength(5);
      const lefts = out
        .slice(0, 4)
        .map((p) => bounds([p]).minX)
        .sort((a, b) => a - b);
      expect(lefts).toEqual([-20, -20, -20, 50]);
    }
  });

  it("paints a nearer side over a farther one, however long it is", () => {
    // seen from the vanishing point the long bar is in front of the small one,
    // though the middle of the long bar is further away
    const bar = (x: number, y: number, w: number, h: number) => ({
      start: { x, y },
      segments: [
        { type: "L" as const, to: { x: x + w, y } },
        { type: "L" as const, to: { x: x + w, y: y + h } },
        { type: "L" as const, to: { x, y: y + h } },
      ],
      closed: true,
    });
    const small = bar(1, -310, 50, 10);
    const long = bar(1, -110, 1000, 10);
    for (const pieces of [
      [[small], [long]],
      [[long], [small]],
    ]) {
      const out = extruded({ kind: "path", pieces }, scene(0, 0));
      const undersides = out
        .slice(0, -2)
        .map((p) => bounds([p]))
        .filter((b) => b.maxX - b.minX > 45);
      expect(undersides.map((b) => b.minY)).toEqual([-300, -100]);
    }
  });

  it("extrudes an open line into a sheet", () => {
    const line: Shape = {
      kind: "path",
      pieces: [
        [
          {
            start: { x: 0, y: 0 },
            segments: [{ type: "L", to: { x: 100, y: 0 } }],
            closed: false,
          },
        ],
      ],
    };
    // seen from above or below, but not edge-on
    expect(extruded(line, scene(50, -80))).toHaveLength(2);
    expect(extruded(line, scene(50, 80))).toHaveLength(2);
    expect(extruded(line, scene(500, 0))).toHaveLength(1);
  });

  it("follows the document's vanishing point when an object moves or turns", () => {
    const load = (o: object, perspective = {}) =>
      parseDoc({
        perspective: { x: 400, y: 200, ...perspective },
        objects: [
          { shape: rect, modifiers: [{ type: "extrude" }], x: 0, ...o },
        ],
      })!;
    const paths = (doc: ReturnType<typeof load>) =>
      exportSvg(doc).match(/<path /g)!.length;
    expect(paths(load({}))).toBe(3); // down and to the right of the box
    expect(paths(load({ x: 350, y: 175 }))).toBe(1); // right behind it
    // on its side, level with the point: only the right side is in view
    expect(paths(load({ rotation: 90, y: 150 }))).toBe(2);
    // moving the point instead of the object gives the same drawing
    const strip = (svg: string) => svg.replace(/ transform="[^"]*"/, "");
    expect(strip(exportSvg(load({ x: 60 })))).toBe(
      strip(exportSvg(load({}, { x: 340 }))),
    );
  });

  it("draws nothing extra without depth, and stays within limits", () => {
    expect(extruded(rect, scene(300, -100), { depth: 0 })).toHaveLength(1);
    const text = newText("W".repeat(2000));
    const stack = Array.from({ length: 6 }, () => mod("extrude"));
    const out = drawn(text, stack, scene(300, -500));
    expect(pointCount(out)).toBeLessThanOrEqual(MAX_POINTS);
  });

  it("keeps the shaded sides through other modifiers, Apply and a save", () => {
    const at = scene(300, -100);
    for (const def of MODIFIERS) {
      const out = drawn(rect, [mod("extrude"), mod(def.type)], at);
      expect(
        out.some(([s]) => s.side),
        def.type,
      ).toBe(true);
    }
    const applied = {
      kind: "path",
      pieces: evaluateStack(rect, [mod("extrude", { shade: 0.5 })]),
    };
    const doc = parseDoc({
      objects: [
        { shape: applied, style: { fill: "#38bdf8", stroke: "#000000" } },
      ],
    })!;
    expect(doc.objects[0].shape).toEqual(applied);
    // front: the object's fill; bottom and right: darker shades of their own
    const fills = exportSvg(doc).match(/<path [^>]*fill="[^"]+"/g)!;
    expect(new Set(fills).size).toBe(2);
  });

  it("still loads sides that older versions baked into the outlines", () => {
    const pieces = extruded(rect, scene(300, -100)).map((piece) =>
      piece.map(({ start, segments, closed, side }) => ({
        start,
        segments,
        closed,
        ...(side && { side }),
      })),
    );
    const doc = parseDoc({ objects: [{ shape: { kind: "path", pieces } }] })!;
    expect(doc.objects[0].shape).toEqual({ kind: "path", pieces });
    expect(drawn(doc.objects[0].shape, [], scene(0, 0))).toEqual(pieces);
  });

  it("gives every sideways copy the sides that face the vanishing point", () => {
    // three boxes, the middle one straight below the point
    const stack = [mod("extrude"), mod("array", { count: 3, relativeX: 2 })];
    const out = drawn(rect, stack, scene(250, -200));
    const sides = out.filter(([s]) => s.side).map((p) => bounds([p]));
    expect(sides).toHaveLength(5); // three tops, and one side each for the outer two
    const upright = sides.filter((b) => b.maxY > 0);
    expect(upright.map((b) => b.minX).sort((a, b) => a - b)).toEqual([
      100,
      expect.closeTo(325, 6),
    ]);
  });

  it("spaces copies in depth, smaller and closer together further away", () => {
    const at = scene(0, 0);
    const stack = [mod("array", { relativeX: 0, offsetDepth: 100, count: 4 })];
    const out = drawn(rect, stack, at);
    const widths = out.map((p) => bboxWidth(bounds([p])));
    // 1/1, 1/2, 1/3, 1/4 of the size, the farthest painted first
    [25, 100 / 3, 50, 100].forEach((w, i) => expect(widths[i]).toBeCloseTo(w));
    // outlines get thinner at the same rate
    expect(out.map(([s]) => s.strokeScale)).toEqual([
      0.25,
      expect.closeTo(1 / 3),
      0.5,
      1,
    ]);
  });

  it("makes boxes meet when spaced by their depth, in either order", () => {
    const at = scene(300, -100);
    const box = mod("extrude", { depth: 40 });
    const row = mod("array", { relativeX: 0, offsetDepth: 40, count: 3 });
    const out = drawn(rect, [box, row], at);
    expect(drawn(rect, [row, box], at)).toEqual(out);
    const light = Math.max(...out.map(([s]) => s.side?.light ?? -1));
    const tops = out
      .filter(([s]) => s.side?.light === light)
      .map((p) => bounds([p]))
      .sort((a, b) => b.maxY - a.maxY);
    expect(tops).toHaveLength(3);
    expect(tops[1].maxY).toBeCloseTo(tops[0].minY);
    expect(tops[2].maxY).toBeCloseTo(tops[1].minY);
  });

  it("counts copies into the page from the nearest one", () => {
    const row = mod("array", { relativeX: 0, offsetDepth: 100, count: 3 });
    const out = drawn(newText("#"), [row], scene(500, 500));
    const heights = ["3", "2", "1"].map(
      (label, i) =>
        bboxHeight(bounds(shapeToGeometry(newText(label)))) / (3 - i),
    );
    out.forEach((piece, i) =>
      expect(bboxHeight(bounds([piece]))).toBeCloseTo(heights[i]),
    );
  });

  it("leaves out copies that are beside or behind the viewer", () => {
    const row = mod("array", { relativeX: 0, offsetDepth: -60, count: 4 });
    const out = drawn(rect, [row], scene(0, 0));
    expect(out).toHaveLength(2); // at 0 and -60; the viewer is at -100
    expect(bboxWidth(bounds([out[1]]))).toBeCloseTo(250); // nearest on top
  });

  it("paints boxes in depth over what they hide", () => {
    // a wide box in front of a tall one that sticks up behind it
    const box = (x: number, y: number, w: number, h: number, near: number) =>
      shapeToGeometry({ ...rect, x, y, width: w, height: h })[0].map((s) => ({
        ...s,
        depth: { near, far: near + 50, shade: 0.25, open: false },
      }));
    const wide = box(0, 0, 200, 50, 0);
    const tall = box(50, -100, 50, 150, 100);
    for (const pieces of [
      [wide, tall],
      [tall, wide],
    ]) {
      const out = drawn({ kind: "path", pieces }, [], scene(100, -300));
      const scales = out.map(([s]) => s.strokeScale!);
      expect(scales).toEqual([...scales].sort((a, b) => a - b));
      expect(out[out.length - 1][0].side).toBeUndefined();
    }
  });

  it("shows the box that a view line meets first, also when staggered", () => {
    const size = 60;
    const box: Shape = { ...rect, width: size, height: size };
    const inside = (piece: Piece, p: Vec) => {
      const { start, segments } = piece[0];
      const corners = [start, ...segments.map((s) => s.to)];
      const turns = corners.map((a, i) =>
        Math.sign(cross(sub(corners[(i + 1) % corners.length], a), sub(p, a))),
      );
      return Math.abs(turns.reduce((a, b) => a + b, 0)) === corners.length;
    };
    let compared = 0;
    for (const [dx, dy, gap] of [
      [1.1, 1, 20],
      [1, 0, 30],
      [1.2, -0.5, -15],
      [0, 0, 130],
    ])
      for (const at of [scene(300, 180), scene(90, -150), scene(-200, 40)]) {
        const row = {
          count: 3,
          relativeX: dx,
          relativeY: dy,
          offsetDepth: gap,
        };
        const out = drawn(box, [mod("extrude"), mod("array", row)], at);
        /** The size of the nearest box on the view line through `p`, 0 for none. */
        const firstHit = (p: Vec) => {
          const hits = [0, 1, 2].flatMap((i) => {
            // the line is at vanishing + (p - vanishing) * m, with m from 1 up
            let from = 1 + (i * gap) / at.distance;
            const size0 = 1 / from;
            let to = from + 100 / at.distance;
            for (const [v, d, lo] of [
              [at.vanishing.x, p.x - at.vanishing.x, i * dx * size],
              [at.vanishing.y, p.y - at.vanishing.y, i * dy * size],
            ]) {
              const ends = [(lo - v) / d, (lo + size - v) / d];
              from = Math.max(from, Math.min(...ends));
              to = Math.min(to, Math.max(...ends));
            }
            return from < to ? [{ from, size0 }] : [];
          });
          return hits.sort((a, b) => a.from - b.from)[0]?.size0 ?? 0;
        };
        for (let x = -100.3; x < 300; x += 9)
          for (let y = -120.7; y < 220; y += 9) {
            const expected = firstHit({ x, y });
            // right at an edge rounding decides
            const near = [-0.1, 0.1].flatMap((d) => [
              firstHit({ x: x + d, y }),
              firstHit({ x, y: y + d }),
            ]);
            if (near.some((n) => n !== expected)) continue;
            const top = out.filter((piece) => inside(piece, { x, y })).pop();
            expect(top?.[0].strokeScale ?? 0).toBeCloseTo(expected, 9);
            if (expected) compared++;
          }
      }
    expect(compared).toBeGreaterThan(1000);
  });

  it("keeps the fronts of extruded letters clear of the sides behind them", () => {
    const text = { ...newText("PERSPEKTIV"), size: 60 };
    const at = scene(200, -300, 600);
    const row = { count: 6, relativeX: 0, relativeY: -1.1, offsetDepth: 30 };
    const out = drawn(text, [mod("extrude"), mod("array", row)], at);
    const outlines = out.map((piece) =>
      piece.map(({ start, segments }) =>
        segments.reduce(
          (points, seg) => {
            if (seg.type === "L") return [...points, seg.to];
            const from = points[points.length - 1];
            for (let t = 0.125; t <= 1; t += 0.125)
              points.push(cubicAt(from, seg.c1, seg.c2, seg.to, t));
            return points;
          },
          [start],
        ),
      ),
    );
    const covers = (i: number, p: Vec) => {
      let turns = 0;
      for (const points of outlines[i])
        points.forEach((a, j) => {
          const b = points[(j + 1) % points.length];
          if (a.y <= p.y === b.y <= p.y) return;
          const side = cross(sub(b, a), sub(p, a));
          if (a.y <= p.y ? side > 0 : side < 0) turns += a.y <= p.y ? 1 : -1;
        });
      return turns !== 0;
    };
    let checked = 0;
    out.forEach(([front], i) => {
      if (front.side) return;
      const box = bounds([out[i]]);
      for (let x = box.minX; x < box.maxX; x += 7.3)
        for (let y = box.minY; y < box.maxY; y += 5.1) {
          if (!covers(i, { x, y })) continue;
          checked++;
          // only something that starts closer to the viewer may cover it
          for (let j = i + 1; j < out.length; j++)
            if (out[j][0].strokeScale! <= front.strokeScale! + 1e-9)
              expect(covers(j, { x, y })).toBe(false);
        }
    });
    expect(checked).toBeGreaterThan(300);
  });

  it("gives the nearest shapes their sides when there are too many", () => {
    const stack = [
      mod("extrude"),
      mod("array", { count: 200, relativeX: 1.2 }),
      mod("array", { count: 60, relativeX: 0, offsetDepth: 100 }),
    ];
    const out = drawn(rect, stack, scene(300, -5000));
    expect(out.length).toBeLessThanOrEqual(MAX_PIECES);
    expect(pointCount(out)).toBeLessThanOrEqual(MAX_POINTS);
    const depths = (withSide: boolean) =>
      out
        .filter(([s]) => Boolean(s.side) === withSide)
        .map(([s]) => s.strokeScale!);
    expect(depths(false)).toHaveLength(12000); // every front is there
    expect(depths(true).length).toBeGreaterThan(7000);
    expect(Math.max(...depths(true))).toBe(1);
    expect(Math.min(...depths(true))).toBeGreaterThan(1 / 30);
  });

  it("draws a file with one huge, winding outline", () => {
    // every curve turns its other side to the viewer twice, which makes more
    // sides than a function call can take as arguments
    const segments = Array.from({ length: 49000 }, (_, i) => ({
      type: "C" as const,
      c1: { x: i % 2 ? 90 : -40, y: i / 100 },
      c2: { x: i % 2 ? -40 : 90, y: i / 100 },
      to: { x: (i % 2) * 50, y: i / 100 },
    }));
    for (const far of [10, 100]) {
      const depth = { near: 10, far, shade: 0.25, open: false };
      const outline = { start: { x: 0, y: 0 }, segments, closed: true, depth };
      const out = projectGeometry([[outline]], scene(25, -100000));
      expect(out.length).toBeGreaterThan(0);
    }
  });

  it("keeps depth handles apart around the vanishing point", () => {
    const box = shapeBounds(rect);
    const [a, b, c] = [0, 1, 2].map(
      (rank) => depthHandle(box, bboxCenter(box), 0.5, 1, rank)!.at,
    );
    expect(distance(a, b)).toBeGreaterThan(10);
    expect(distance(b, c)).toBeGreaterThan(10);
    expect(distance(a, c)).toBeGreaterThan(10);
  });

  it("widens the filter for outlines closer than the page", () => {
    const o = parseDoc({
      objects: [
        {
          shape: rect,
          style: { stroke: "#000000", strokeWidth: 10 },
          effects: [{ type: "blur" }],
        },
      ],
    })!.objects[0];
    const near = shapeToGeometry(rect).map((p) =>
      p.map((s) => ({ ...s, strokeScale: 4 })),
    );
    const width = (g: Geometry) => objectFilter(o, g)!.width;
    expect(width(near) - width(shapeToGeometry(rect))).toBe(30);
  });

  it("puts depth handles on copies in view, each on its own corner", () => {
    const row = mod("array", { count: 3, relativeX: 2, offsetDepth: 100 });
    const handles = (modifiers: ModifierInstance[], enabled = true) =>
      depthHandles({ shape: rect, modifiers }, enabled);
    const boxes = handles([row]).map((h) => [h.key, h.box.minX, h.box.maxX]);
    // the second copy sets the spacing; the first gets the new Extrude
    expect(boxes).toEqual([
      ["offsetDepth", 200, 300],
      ["depth", 0, 100],
    ]);
    const all = handles([mod("extrude"), row, { ...row, id: "second" }]);
    expect(all.map((h) => h.rank)).toEqual([0, 1, 2]);
    // only what already has depth keeps its handle without the guides
    expect(handles([row], false).map((h) => h.key)).toEqual(["offsetDepth"]);
    expect(handles([], false)).toEqual([]);
    expect(handles([{ ...row, enabled: false }])).toHaveLength(1);
    expect(depthHandles({ shape: newText(""), modifiers: [] }, true)).toEqual(
      [],
    );
  });

  it("offers the depth of an array in perspective, or when it is set", () => {
    const field = getModifier("array")!.fields.find(
      (f) => f.key === "offsetDepth",
    )!;
    const shown = (offsetDepth: number, perspective: boolean) =>
      field.visible!(
        { ...getModifier("array")!.defaults(bounds([])), offsetDepth },
        { perspective },
      );
    expect(shown(0, false)).toBe(false);
    expect(shown(0, true)).toBe(true);
    expect(shown(10, false)).toBe(true);
    // files from before the field existed
    const old = parseDoc({
      objects: [
        { shape: rect, modifiers: [{ type: "array", params: { count: 2 } }] },
      ],
    })!;
    expect(old.objects[0].modifiers[0].params.offsetDepth).toBe(0);
  });

  it("shades light and dark fills with the bright side towards the light", () => {
    const side = (light: number) => ({ amount: 0.5, light });
    expect(shadeColor("#ffffff", side(0))).toBe("#808080");
    expect(shadeColor("#000000", side(0))).toBe("#808080");
    for (const fill of ["#ffffff", "#000000"])
      expect(shadeColor(fill, side(1)) > shadeColor(fill, side(-1))).toBe(true);
    expect(shadeColor("tomato", side(0))).toBe("tomato");
  });

  it("gives both loops of a self-crossing outline their visible sides", () => {
    // a bow tie: the loops are drawn in opposite directions
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    const tie: Shape = {
      kind: "spline",
      points: points.map((p) => ({ ...p, corner: true })),
      closed: true,
      smoothness: 1,
    };
    // from above, the notch is in view as two slopes, the outer sides are not
    const out = extruded(tie, scene(50, -500));
    expect(out).toHaveLength(3);
    const boxes = out.slice(0, 2).map((p) => bounds([p]));
    expect(boxes.map((b) => b.minX).sort((a, b) => a - b)).toEqual([0, 50]);
    expect(boxes.every((b) => Math.abs(b.maxY - 50) < 1e-9)).toBe(true);
  });

  it("snaps a line to horizontal, vertical or the vanishing point", () => {
    const from = [{ x: 100, y: 500 }];
    const snapped = (x: number, y: number, force = false) =>
      snapToPerspective(persp, { x, y }, { from, tolerance: 8, force })?.point;
    expect(snapped(300, 505)).toEqual({ x: 300, y: 500 });
    expect(snapped(95, 300)).toEqual({ x: 100, y: 300 });
    expect(snapped(300.4, 505.2)).toEqual({ x: 300, y: 500 }); // whole units
    const p = snapped(255, 351)!; // roughly 45° up, towards (400, 200)
    expect(offLine(persp, from[0], p)).toBeLessThan(1e-9);
    expect(distance(p, { x: 255, y: 351 })).toBeLessThan(8);
    expect(snapped(200, 460)).toBeUndefined(); // near nothing
    expect(snapped(200, 460, true)).toBeDefined(); // Shift: always
  });

  it("finds the corner that closes a shape on the floor", () => {
    // front edge from a to b, right edge towards the vanishing point to c; the
    // last corner is level with c and on the line from a
    const a = { x: 300, y: 500 };
    const b = { x: 500, y: 500 };
    const c = { x: 450, y: 350 };
    const hit = snapToPerspective(
      persp,
      { x: 354, y: 353 },
      { from: [c], align: [a, b], tolerance: 8 },
    )!;
    expect(hit.point.x).toBeCloseTo(350, 6);
    expect(hit.point.y).toBeCloseTo(350, 6);
    expect(hit.guides).toHaveLength(2);
  });

  it("maps the depth handle to depth and back", () => {
    const box = shapeBounds(rect);
    const v = { x: 400, y: -200 };
    const k = depthScale(300, 800);
    const handle = depthHandle(box, v, k, 1)!;
    expect(handle.corner).toEqual({ x: 100, y: 0 }); // nearest the point
    expect(scaleAlong(handle.corner, v, handle.back)).toBeCloseTo(k, 9);
    expect(depthForScale(k, 800)).toBeCloseTo(300, 9);
    const point = { minX: 5, minY: 5, maxX: 5, maxY: 5 };
    expect(depthHandle(point, { x: 5, y: 5 }, 1, 1)).toBeNull();
  });

  it("loads the perspective, with defaults for older documents", () => {
    expect(parseDoc({ objects: [] })!.perspective).toEqual(
      defaultPerspective(800, 600),
    );
    const { perspective } = parseDoc({
      objects: [],
      perspective: { enabled: true, x: -50, y: "top", distance: -5 },
    })!;
    expect(perspective).toEqual({
      enabled: true,
      x: -50,
      y: 240,
      distance: 10,
    });
  });
});
