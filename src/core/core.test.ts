import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { demoDoc } from "./demo";
import {
  MAX_DOC_POINTS,
  ModifierInstance,
  SceneObject,
  moveToPlane,
  parseDoc,
} from "./document";
import {
  drawnGeometry,
  evaluateStack,
  exportSvg,
  piecePaint,
  objectFilter,
  heldAt,
  rotateAboutCenter,
} from "./evaluate";
import {
  Geometry,
  Piece,
  Sides,
  Subpath,
  bounds,
  cubicAt,
  explicitSegments,
  mapGeometry,
  pathData,
  polyline,
} from "./geometry";
import {
  Shape,
  fillsItsBox,
  resizeShape,
  shapeBounds,
  shapeToGeometry,
} from "./shapes";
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
  Placement,
  Plane,
  Scene,
  defaultPerspective,
  depthAt,
  depthHandle,
  depthScale,
  drag,
  canMoveTo,
  clearOfEdge,
  furthestOffset,
  MIN_SCALE,
  isMovedFreely,
  moveTo,
  nudge,
  offEdge,
  ontoPlane,
  pointReach,
  planeIn,
  planesIn,
  poseOf,
  offsetTo,
  sceneFor,
  lineThrough,
  slide,
  slideOnto,
  snapToPerspective,
} from "./perspective";
import {
  Position,
  cornersOf,
  groupFrame,
  growth,
  leaderOf,
  moveTogether,
  scaleTogether,
  seenBox,
} from "./group";
import { moveToCorner, nearestCorner, seenCorners, seenEdges } from "./corners";
import { landOnEdge, moveAgainst } from "./edges";
import { projectGeometry } from "./project";
import { MIN_WEIGHT, invertProjective, lift } from "./projective";
import { addPoint, dropPoint, smoothSide, withLook } from "./sides";
import { onlySelected, toMove, useStore } from "../state/store";
import { emptyDoc } from "./document";
import { evaluate } from "./expression";
import {
  Vec,
  add,
  applyMat,
  compose,
  cross,
  distance,
  dot,
  lerp,
  rotation,
  scale,
  sub,
  toRadians,
  translation,
} from "./vec";
import { depthHandles, placeDepthHandles } from "../ui/depthHandles";
import {
  afterOthers,
  drawnPath,
  endsAt,
  shapeOnPlane,
  startOn,
} from "../ui/drawnShape";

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
  params: ModifierInstance["params"] = {},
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

  it("shrinks lengths with the object's scale, up to what can be set", () => {
    const shadow = {
      type: "shadow",
      params: { offsetX: 20, offsetY: 0, blur: 8, opacity: 0.5 },
    };
    const filterAt = (scale: number) => {
      const [o] = withEffects([shadow], { scale }).objects;
      const { primitives, ...region } = objectFilter(o, [])!;
      const [blur, offset, flood] = primitives.map((p) => p.attrs);
      return { blur, offset, flood, region };
    };
    const small = filterAt(0.25);
    expect(small.blur.stdDeviation).toBe(2);
    expect(small.offset.dx).toBe(5);
    expect(small.flood["flood-opacity"]).toBe(0.5);
    expect(filterAt(100).blur.stdDeviation).toBe(500);
  });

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
    scale: 1,
    view: null,
    light: { x: -1 / Math.sqrt(5), y: -2 / Math.sqrt(5), base: 0 },
  });
  /** An object at the canvas origin, with the vanishing point at `v`. */
  const poseAt = (v: Vec) =>
    poseOf(
      { ...defaultPerspective(800, 600), ...v, distance: 800 },
      { x: 0, y: 0, rotation: 0, plane: "page", scale: 1 },
    );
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
    expect(drawn(doc.objects[0].shape, [], scene(0, 0))).toMatchObject(pieces);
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
      (rank) => depthHandle(box, poseAt(bboxCenter(box)), 800, 1, rank)!.at,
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
    const flat = { x: 0, y: 0, rotation: 0, plane: "page", scale: 1 } as const;
    const handles = (modifiers: ModifierInstance[], enabled = true) =>
      depthHandles({ ...flat, shape: rect, modifiers }, { ...persp, enabled });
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
    expect(
      depthHandles({ ...flat, shape: newText(""), modifiers: [] }, persp),
    ).toEqual([]);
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
    // halfway between horizontal and vertical
    expect(snapped(200, 600, true)).toEqual({ x: 200, y: 500 });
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
    const handle = depthHandle(box, poseAt(v), 300, 1)!;
    const { line, back, to, offset } = handle;
    expect(line.from).toEqual({ x: 100, y: 0 }); // nearest the point
    expect(distance(to!, v)).toBeLessThan(1e-9);
    const k = distance(back, v) / distance(line.from, v);
    expect(k).toBeCloseTo(depthScale(300, 800), 9);
    expect(offsetTo(line, back)).toBeCloseTo(offset, 9);
    expect(depthAt(line, offset)).toBeCloseTo(300, 9);
    const point = { minX: 5, minY: 5, maxX: 5, maxY: 5 };
    expect(depthHandle(point, poseAt({ x: 5, y: 5 }), 0, 1)).toBeNull();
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
      ...defaultPerspective(800, 600),
      enabled: true,
      x: -50,
      distance: 10,
    });
  });
});

describe("walls, floors and ceilings", () => {
  const two: Perspective = {
    ...defaultPerspective(800, 600),
    enabled: true,
    points: 2,
    left: -200,
    right: 1000,
    y: 240,
  };
  const one: Perspective = { ...two, points: 1, x: 350, distance: 700 };
  const ends = { left: { x: -200, y: 240 }, right: { x: 1000, y: 240 } };
  const place = (o: Partial<Placement> = {}): Placement => ({
    x: 300,
    y: 400,
    rotation: 0,
    plane: "right",
    scale: 1,
    ...o,
  });
  const load = (o: object, perspective: object = {}) =>
    parseDoc({
      perspective: { ...two, ...perspective },
      objects: [{ shape: rect, ...place(), ...o }],
    })!;
  /** The object's drawn pieces on the canvas. */
  const onCanvas = (o: SceneObject, perspective = two) => {
    const m = compose(translation(o.x, o.y), rotation(toRadians(o.rotation)));
    return mapGeometry(drawnGeometry(o, perspective), (p) => applyMat(m, p));
  };
  /** A small, repeatable source of "random" numbers. */
  const random = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const expectClose = (a: Vec, b: Vec, digits = 6) => {
    expect(a.x).toBeCloseTo(b.x, digits);
    expect(a.y).toBeCloseTo(b.y, digits);
  };

  /**
   * The same worked out with plain 3D coordinates: the viewer at the origin
   * looks along z, y down, at a page `eye` away. The object's plane runs along
   * `u` and `v`, and its depth along `n`.
   */
  const camera = (o: Pick<Placement, "plane" | "x" | "y">, p = two) => {
    const isOne = p.points === 1;
    const eye = isOne ? p.distance : (p.right - p.left) / 2;
    const middle = isOne ? p.x : (p.left + p.right) / 2;
    const s = Math.SQRT1_2;
    const up = o.y > p.y ? -1 : 1; // or down, from a ceiling
    const out = o.x > middle ? -1 : 1; // from the right wall, or the left one
    const [u, v, n] = {
      page: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      right: [
        [s, 0, s],
        [0, 1, 0],
        [-s, 0, s],
      ],
      left: [
        [s, 0, -s],
        [0, 1, 0],
        [s, 0, s],
      ],
      side: [
        [0, 0, out],
        [0, 1, 0],
        [out, 0, 0],
      ],
      floor: isOne
        ? [
            [1, 0, 0],
            [0, 0, up],
            [0, up, 0],
          ]
        : [
            [s, 0, s],
            [-s * up, 0, s * up],
            [0, up, 0],
          ],
    }[o.plane];
    return { eye, middle, spot: [o.x - middle, o.y - p.y, eye], u, v, n };
  };
  const project3D = (o: Placement, p: Vec, d = 0, by = two): Vec => {
    const { eye, middle, spot, u, v, n } = camera(o, by);
    const turned = applyMat(rotation(toRadians(o.rotation)), p);
    const [x, y, z] = spot.map(
      (at, i) => at + (turned.x * u[i] + turned.y * v[i] + d * n[i]) * o.scale,
    );
    return { x: middle + (x * eye) / z, y: by.y + (y * eye) / z };
  };
  /** Every kind of plane, with the perspective to see it in. */
  const kinds = [
    [two, "right"],
    [two, "left"],
    [two, "floor"],
    [one, "floor"],
    [one, "side"],
  ] as const;

  it("sees a plane like a camera would, and finds the way back", () => {
    const rnd = random(7);
    for (let i = 0; i < 500; i++) {
      const [by, plane] = kinds[i % 5];
      // floors above and below the horizon, at 240, but not right at it, and
      // walls to both sides of the vanishing point, at 350
      const x = rnd() * 960;
      const y = rnd() * 560;
      const o = place({
        x: (x < 430 ? x : x + 40) - 100,
        y: y < 220 ? y : y + 40,
        rotation: rnd() * 360,
        plane,
        scale: 0.5 + rnd(),
      });
      const pose = poseOf(by, o);
      const p = { x: rnd() * 200 - 100, y: rnd() * 200 - 100 };
      const seen = project3D(o, p, 0, by);
      expectClose(pose.toCanvas(p), seen);
      expectClose(pose.toLocal(seen), p, 4);
      // and the handle's idea of what a depth looks like
      const line = pose.depthLine(p);
      const deeper = project3D(o, p, 80, by);
      expect(distance(line.from, deeper) * 1e6).toBeCloseTo(
        offsetTo(line, deeper) * 1e6,
        0,
      );
      expect(depthAt(line, offsetTo(line, deeper))).toBeCloseTo(80, 4);
    }
  });

  it("draws boxes whose edges all run to a vanishing point or straight up", () => {
    for (const at of [
      { plane: "left" },
      { plane: "right" },
      { plane: "floor" },
      { plane: "floor", y: 90 }, // from the ceiling
    ]) {
      const modifiers = [mod("extrude", { depth: 80 })];
      const pieces = onCanvas(load({ ...at, modifiers }).objects[0]);
      expect(pieces).toHaveLength(3); // the front, its top or bottom, a side
      const used = new Set<string>();
      for (const [s] of pieces) {
        let from = s.start;
        for (const { to } of explicitSegments(s)) {
          const along = Object.entries({
            left: sub(ends.left, from),
            right: sub(ends.right, from),
            up: { x: 0, y: 1 },
          }).filter(([, dir]) => {
            const e = sub(to, from);
            const length = Math.hypot(e.x, e.y) * Math.hypot(dir.x, dir.y);
            return Math.abs(cross(e, dir)) / length < 1e-9;
          });
          expect(along).toHaveLength(1);
          used.add(along[0][0]);
          from = to;
        }
      }
      expect([...used].sort()).toEqual(["left", "right", "up"]);
    }
  });

  it("shows the side of a box that a view line meets first", () => {
    const rnd = random(11);
    let hits = 0;
    const crossing = { floor: 0, side: 0 };
    for (let i = 0; i < 150; i++) {
      const [by, plane] = kinds[i % 5];
      const x = rnd() * 660;
      const y = rnd() * 560;
      const doc = {
        x: x < 330 ? x : x + 40,
        y: y < 220 ? y : y + 40,
        plane,
        scale: 0.6 + rnd(),
      };
      const { eye, middle, spot, u, v, n } = camera(doc, by);
      // on a floor they can be lower or higher than the viewer's eyes, and on a
      // side wall end before them or go past them
      const eyes =
        (plane === "side" ? Math.abs(doc.x - 350) : Math.abs(doc.y - 240)) /
        doc.scale;
      const isAround = plane === "floor" || plane === "side";
      const depth = isAround ? eyes * (0.3 + rnd()) : 60;
      if (isAround && depth > eyes) crossing[plane]++;
      const o = load({
        ...doc,
        modifiers: [
          mod("extrude", { depth }),
          mod("array", {
            count: 3,
            // side by side at different heights, or one after the other
            ...(i % 10 < 5
              ? { relativeX: 1.1 + rnd(), offsetDepth: (rnd() - 0.3) * depth }
              : {
                  relativeX: rnd() * 2,
                  offsetDepth: depth + 10 + rnd() * 100,
                }),
            relativeY: 0,
          }),
        ],
      }).objects[0];
      const pieces = onCanvas(o, by);
      const boxes = evaluateStack(o.shape, o.modifiers).map((piece) => ({
        ...bounds([piece]),
        ...piece[0].depth!,
      }));
      const area = bounds(pieces);
      for (let look = 0; look < 40; look++) {
        const p = {
          x: area.minX + rnd() * (area.maxX - area.minX),
          y: area.minY + rnd() * (area.maxY - area.minY),
        };
        // the view line in the object's own coordinates: origin and direction
        const local = (a: number[]) =>
          [u, v, n].map(
            (b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / o.scale,
          );
        const from = local(spot.map((at) => -at));
        const dir = local([p.x - middle, p.y - 240, eye]);
        let truth = "nothing";
        let nearest = Infinity;
        for (const b of boxes) {
          let enter = 0;
          let leave = Infinity;
          let face = -1;
          [
            [b.minX, b.maxX],
            [b.minY, b.maxY],
            [b.near, b.far],
          ].forEach(([lo, hi], axis) => {
            const t = [lo, hi].map((v) => (v - from[axis]) / dir[axis]);
            if (Math.min(...t) > enter) {
              enter = Math.min(...t);
              face = axis;
            }
            leave = Math.min(leave, Math.max(...t));
          });
          // skip the edges, where rounding decides, and what is cut off because
          // it is almost beside the viewer
          const isCut = enter < leave && enter < MIN_WEIGHT;
          if (Math.abs(enter - leave) < 2e-3 || isCut) truth = "edge";
          if (truth === "edge") break;
          if (enter < leave && enter < nearest) {
            nearest = enter;
            truth = face === 2 ? "front" : "side";
          }
        }
        if (truth === "edge") continue;
        const top = pieces.findLast(([{ start, segments }]) => {
          const corners = [start, ...segments.map((seg) => seg.to)];
          const turns = corners
            .map((a, j) =>
              cross(sub(corners[(j + 1) % corners.length], a), sub(p, a)),
            )
            .filter((t) => t !== 0); // one that is cut off ends where it starts
          return turns.every((t) => t > 0) || turns.every((t) => t < 0);
        });
        const got = !top ? "nothing" : top[0].side ? "side" : "front";
        expect(got, `box ${i} at ${p.x}, ${p.y}`).toBe(truth);
        if (truth !== "nothing") hits++;
      }
    }
    expect(hits).toBeGreaterThan(1000);
    expect(crossing.floor).toBeGreaterThan(10);
    expect(crossing.side).toBeGreaterThan(5);
  });

  it("keeps a circle on a wall round, and thins its outline with distance", () => {
    const circle: Shape = { kind: "ellipse", cx: 0, cy: 0, rx: 200, ry: 200 };
    const o = load({ shape: circle }).objects[0];
    const [[seen]] = onCanvas(o);
    const { toLocal } = poseOf(two, o);
    let from = seen.start;
    for (const seg of seen.segments) {
      if (seg.type !== "C") throw new Error("not a curve");
      for (const t of [0.2, 0.5, 0.8]) {
        const p = toLocal(cubicAt(from, seg.c1, seg.c2, seg.to, t));
        expect(Math.abs(Math.hypot(p.x, p.y) - 200)).toBeLessThan(0.3);
      }
      from = seg.to;
    }
    for (const modifiers of [[], [mod("extrude", { depth: 40 })]]) {
      const thickness = (x: number) => {
        // the same circle further along the same wall
        const shape = { ...circle, cx: x };
        const seen = onCanvas(load({ shape, modifiers }).objects[0]);
        return seen.map(([s]) => s.strokeScale!);
      };
      expect(Math.max(...thickness(500))).toBeLessThan(
        Math.min(...thickness(0)) * 0.75,
      );
    }
  });

  it("cuts off what is beside or behind the viewer", () => {
    for (const shape of [
      { ...rect, x: -5000, width: 6000 },
      { kind: "ellipse", cx: -900, cy: 0, rx: 1000, ry: 300 },
    ]) {
      const pieces = onCanvas(load({ shape }).objects[0]);
      expect(pieces).toHaveLength(1);
      expect(pathData(pieces[0])).not.toMatch(/NaN|Infinity|e/);
      // nothing wraps around to the other side of the vanishing point
      expect(bounds(pieces).maxX).toBeLessThan(1000);
    }
    // all of it behind the viewer
    const gone = load({ shape: { ...rect, x: -5000 } }).objects[0];
    expect(onCanvas(gone)).toEqual([]);
    expect(exportSvg(load({ shape: { ...rect, x: -5000 } }))).toContain("<svg");
  });

  it("keeps an object in view when a vanishing point is dragged across it", () => {
    const modifiers = [mod("extrude", { depth: 200 })];
    for (let right = 200; right <= 1000; right += 10) {
      const o = load({ modifiers }, { right }).objects[0];
      const pieces = onCanvas(o, { ...two, right });
      expect(pieces.length, `point at ${right}`).toBeGreaterThan(0);
      const { minX, maxX, minY, maxY } = bounds(pieces);
      expect(maxX - minX + maxY - minY, `point at ${right}`).toBeLessThan(2000);
    }
  });

  it("draws and moves what is past the end of its wall", () => {
    const o = load({
      x: 1150,
      y: 300,
      modifiers: [mod("extrude", { depth: 40 })],
    }).objects[0];
    // its depth comes nearer here, but it is in the same place as ever
    const corners = [0, 40].flatMap((depth) =>
      [0, 100].flatMap((x) =>
        [0, 50].map((y) => project3D(o, { x, y }, depth)),
      ),
    );
    const box = bounds(onCanvas(o));
    expect(box.minX).toBeCloseTo(Math.min(...corners.map((p) => p.x)), 6);
    expect(box.maxX).toBeCloseTo(Math.max(...corners.map((p) => p.x)), 6);
    expect(box.minY).toBeCloseTo(Math.min(...corners.map((p) => p.y)), 6);
    expect(box.maxY).toBeCloseTo(Math.max(...corners.map((p) => p.y)), 6);
    // and it can be dragged back
    expect(moveTo(two, o, { x: 400, y: 300 })).toMatchObject({
      x: 400,
      y: 300,
    });
  });

  it("limits the work for a wall full of large curves", () => {
    const segments = Array.from({ length: 30000 }, (_, i) => ({
      type: "C" as const,
      c1: { x: (i * 7919) % 90000, y: (i * 104729) % 90000 },
      c2: { x: (i * 15485863) % 90000, y: (i * 32452843) % 90000 },
      to: { x: (i * 49979687) % 90000, y: (i * 67867967) % 90000 },
    }));
    const outline = { start: { x: 0, y: 0 }, segments, closed: true };
    const at = sceneFor(two, place());
    expect(pointCount(projectGeometry([[outline]], at))).toBeLessThan(60000);
  });

  it("slides along the wall it is on", () => {
    const rnd = random(3);
    for (let i = 0; i < 50; i++) {
      const o = place({ plane: i % 2 ? "left" : "right", scale: 0.8 });
      const by = { x: rnd() * 300 - 150, y: rnd() * 300 - 150 };
      const moved = { ...o, ...slide(two, o, by) };
      const p = { x: rnd() * 80, y: rnd() * 80 };
      const before = { x: p.x + by.x / 0.8, y: p.y + by.y / 0.8 };
      expectClose(
        poseOf(two, moved).toCanvas(p),
        poseOf(two, o).toCanvas(before),
      );
      const target = { x: 500, y: 100 };
      expectClose({ ...o, ...moveTo(two, o, target) }, target);
    }
    // all the way down the wall and back, it is where and what it was
    const start = place({ scale: 1.5 });
    const gone = { ...start, ...moveTo(two, start, { x: 5000, y: 240 }) };
    const { x, y, scale } = moveTo(two, gone, start);
    expectClose({ x, y }, start, 4);
    expect(scale).toBeCloseTo(1.5, 4);
    // Shift keeps to the wall's direction
    const to = { x: 500, y: 430 };
    const straight = drag(two, start, start, to, true);
    expect(cross(sub(ends.right, start), sub(straight, start))).toBeCloseTo(
      0,
      6,
    );
    expect(straight.x).toBeCloseTo(500, 6);
    // past the end of the wall there is only further away
    const far = moveTo(two, place(), { x: 5000, y: 240 });
    expect(far.x).toBeLessThan(1000);
    expect(far.scale).toBeGreaterThan(0);
    // on the page nothing changes size
    expect(slide(two, place({ plane: "page" }), { x: 9, y: 9 })).toEqual({
      x: 309,
      y: 409,
      scale: 1,
    });
  });

  it("stays on its wall however far or often it is moved", () => {
    // on a wall, what is left to its end shrinks as much as the object does
    const wall = (o: Placement, p: Perspective) => (p.right - o.x) / o.scale;
    const steep = { ...two, left: 300, right: 520 };
    for (const [p, start] of [
      [two, place()],
      [steep, place({ x: 400, y: 420 })],
    ] as const) {
      const o = { ...start };
      const move = (step: () => Pick<Placement, "x" | "y" | "scale">) => {
        Object.assign(o, step());
        expect(o.x).toBeLessThan(p.right);
        expect(wall(o, p) / wall(start, p)).toBeCloseTo(1, 6);
        const off = cross(sub({ x: p.right, y: p.y }, start), sub(o, start));
        expect(off / p.right).toBeCloseTo(0, 6);
      };
      move(() => nudge(p, o, { x: 10, y: 0 }));
      expect(o.x).toBeGreaterThan(start.x);
      for (let i = 0; i < 800; i++) move(() => nudge(p, o, { x: 10, y: 0 }));
      expect(o.scale).toBeLessThan(0.01);
      for (let i = 0; i < 800; i++) move(() => nudge(p, o, { x: -10, y: 0 }));
      expect(o.x).toBeLessThan(start.x + 1);
      // and pointing past the end again and again
      Object.assign(o, start);
      const far = { x: 5000, y: p.y };
      for (let i = 0; i < 6; i++) move(() => drag(p, o, o, far, true));
    }
    // up and down is just that, and off the walls so is sideways
    expect(nudge(two, place(), { x: 0, y: 5 })).toEqual({
      x: 300,
      y: 405,
      scale: 1,
    });
    for (const o of [place({ plane: "page" }), place({ x: 1100 })])
      expect(nudge(two, o, { x: 5, y: 0 })).toMatchObject({
        x: o.x + 5,
        y: 400,
      });
  });

  it("turns an object on a wall around its centre", () => {
    const o = load({ rotation: 20, scale: 0.7 }).objects[0];
    const centre = bboxCenter(shapeBounds(rect));
    const before = poseOf(two, o).toCanvas(centre);
    rotateAboutCenter(o, 75, two);
    expect(o.rotation).toBe(75);
    expectClose(poseOf(two, o).toCanvas(centre), before);
  });

  it("puts objects with depth on a wall, and keeps the looks of drawings", () => {
    const deep = { modifiers: [mod("extrude")], plane: "page" };
    expect(load(deep).objects[0].plane).toBe("right");
    expect(load({ plane: "page" }).objects[0].plane).toBe("page");
    expect(load(deep, { points: 1 }).objects[0].plane).toBe("page");
    expect(load({ plane: "ceiling" }).objects[0].plane).toBe("page");
    expect(load({ scale: -4 }).objects[0].scale).toBe(0.001);

    const spline = {
      kind: "spline",
      points: [
        { x: -80, y: -50, corner: true },
        { x: 90, y: -30, corner: true },
        { x: 70, y: 60, corner: true },
      ],
      closed: true,
      smoothness: 1,
    };
    const path = {
      kind: "path",
      pieces: shapeToGeometry({
        kind: "ellipse",
        cx: 10,
        cy: 5,
        rx: 90,
        ry: 60,
      }),
    };
    for (const shape of [spline, path]) {
      const o = load({ shape, plane: "page" }).objects[0];
      const before = bounds(onCanvas(o));
      moveToPlane(o, "left", two);
      expect(o.plane).toBe("left");
      expect(o.shape).not.toEqual(shape);
      const after = bounds(onCanvas(o));
      for (const side of ["minX", "minY", "maxX", "maxY"] as const)
        expect(Math.abs(after[side] - before[side])).toBeLessThan(0.1);
      moveToPlane(o, "page", two);
      const back = bounds(onCanvas(o));
      for (const side of ["minX", "minY", "maxX", "maxY"] as const)
        expect(Math.abs(back[side] - before[side])).toBeLessThan(0.1);
    }
    const reaching = (to: number) =>
      load({
        plane: "page",
        shape: {
          kind: "path",
          pieces: [
            [
              polyline(
                [-100, to, 0].map((x) => ({ x, y: x / -5 })),
                true,
              ),
            ],
          ],
        },
      }).objects[0];
    // also when it almost reaches the end of the wall
    const start = reaching(0);
    const end = two.right - start.x;
    const long = reaching(end - 2);
    const seen = onCanvas(long)[0][0].segments;
    moveToPlane(long, "right", two);
    onCanvas(long)[0][0].segments.forEach((seg, i) =>
      expect(distance(seg.to, seen[i].to)).toBeLessThan(0.01),
    );
    // what is cut off beside the viewer stays that way on the page
    const past = load(
      {
        x: 300,
        y: 260,
        plane: "floor",
        shape: {
          kind: "path",
          pieces: [
            [
              polyline(
                [
                  { x: 0, y: 0 },
                  { x: 9, y: 795 },
                ],
                false,
              ),
            ],
          ],
        },
      },
      one,
    ).objects[0];
    const cut = bounds(drawnGeometry(past, one));
    moveToPlane(past, "page", one);
    expect(past.plane).toBe("page");
    expect(bounds(drawnGeometry(past, one)).maxY).toBeCloseTo(cut.maxY, 6);
    // what would be too far off to be saved turns whole
    const tall = { ...one, x: 1920, y: 1080, distance: 3840 };
    for (const near of [2, 40]) {
      const high = drawnPath(
        tall,
        "page",
        [
          { x: 100, y: 2160 },
          { x: 3800, y: 2160 },
          { x: 100, y: tall.y + near },
        ],
        false,
        false,
      );
      const before = structuredClone(high.shape);
      moveToPlane(high, "floor", tall);
      const doc = parseDoc({ perspective: tall, objects: [high] })!;
      expect(doc.objects[0].shape).toEqual(high.shape);
      if (near === 2) expect(high.shape).toEqual(before);
      else expect(high.shape).not.toEqual(before);
    }
    // one that goes past it turns whole, instead of losing a corner
    const wide = reaching(end + 1);
    const points = structuredClone(wide.shape);
    moveToPlane(wide, "right", two);
    expect(wide.shape).toEqual(points);
    // a rectangle turns instead
    const box = load({ plane: "page" }).objects[0];
    moveToPlane(box, "right", two);
    expect(box.shape).toEqual(rect);
  });

  it("offers a depth handle to each side until the object is on a wall", () => {
    const planes = (o: object) =>
      depthHandles(
        { ...place(), shape: rect, modifiers: [], plane: "page", ...o },
        two,
      ).map((h) => h.plane);
    expect(planes({})).toEqual(["right", "left"]);
    expect(planes({ plane: "left" })).toEqual(["left"]);
  });

  it("slides along a floor and a ceiling, up to the horizon", () => {
    for (const by of [one, two])
      for (const y of [500, 60]) {
        const o = place({ plane: "floor", y, scale: 0.8 });
        // the same plane at the same height, whatever way it was moved
        const height = (p: Pick<Placement, "y" | "scale">) =>
          (p.y - 240) / p.scale;
        const target = { x: 520, y: y > 240 ? 330 : 190 };
        const moved = { ...o, ...moveTo(by, o, target) };
        expectClose(moved, target);
        expect(moved.scale).toBeLessThan(0.8); // further off
        expect(height(moved)).toBeCloseTo(height(o), 6);
        expectClose(moveTo(by, moved, o), o);
        // pointing past the horizon doesn't turn a floor into a ceiling
        const far = moveTo(by, o, { x: 300, y: 480 - y });
        expect(Math.sign(far.y - 240)).toBe(Math.sign(y - 240));
        expect(height(far)).toBeCloseTo(height(o), 3);
        // the arrow keys: one step away and one back
        const step = { x: 0, y: y > 240 ? -10 : 10 };
        const away = { ...o, ...nudge(by, o, step) };
        expect(away.scale).toBeLessThan(0.8);
        expect(height(away)).toBeCloseTo(height(o), 6);
      }
    // with one point the wall sides mean nothing, but the floor does
    expect(slide(one, place({ plane: "left" }), { x: 9, y: 9 })).toEqual({
      x: 309,
      y: 409,
      scale: 1,
    });
  });

  it("holds what stands out from its plane by the foot of what is grabbed", () => {
    /** Where a spot on the object is seen before and after dragging `at`. */
    const follow = (
      o: SceneObject,
      by: Perspective,
      at: Vec,
      step: Vec,
      spot: Vec,
      depth = 0,
    ) => {
      const held = heldAt(o, at, by);
      const to = { ...o, ...drag(by, o, held, add(held, step)) };
      const before = project3D(o, spot, depth, by);
      return sub(project3D(to, spot, depth, by), before);
    };
    for (const by of [one, two])
      for (const y of [450, 30]) {
        const modifiers = [mod("extrude", { depth: 400 })];
        const o = load({ plane: "floor", y, modifiers }, by).objects[0];
        const up = y > 240 ? -1 : 1;
        // however high it is grabbed, it goes along with the pointer
        for (const height of [80, 160, 210, 300])
          for (const step of [
            { x: 20, y: 0 },
            { x: 0, y: 10 },
          ]) {
            const at = { x: 310, y: y + up * height };
            const middle = { x: 50, y: 25 };
            const moved = follow(o, by, at, step, middle);
            expect(distance(moved, step)).toBeLessThan(5);
          }
        // on the floor it is the spot itself that follows
        const flat = load({ plane: "floor", y }, by).objects[0];
        expect(heldAt(flat, { x: 1, y: 2 }, by)).toEqual({ x: 1, y: 2 });
      }

    // a box far from the origin of its row is not held by that origin
    const box = { kind: "rect", x: -30, y: -30, width: 60, height: 60 };
    const row = (step: object) => [
      mod("extrude", { depth: 60 }),
      mod("array", { count: 6, relativeX: 0, relativeY: 0, ...step }),
    ];
    const wall = {
      x: 850,
      y: 300,
      shape: box,
      modifiers: row({ relativeX: -1.5 }),
    };
    const near = load(wall, two).objects[0];
    // the middle of the side that the nearest box turns to the viewer
    const side = { x: -480, y: 0 };
    const at = project3D(near, side, 30, two);
    for (const x of [-60, -20, 20])
      expect(
        distance(follow(near, two, at, { x, y: 0 }, side, 30), { x, y: 0 }),
      ).toBeLessThan(Math.abs(x) / 3);
    const floor = {
      x: 300,
      y: 520,
      plane: "floor",
      shape: box,
      modifiers: row({ relativeY: -3 }),
    };
    const far = load(floor, one).objects[0];
    const front = { x: 0, y: -870 };
    const pulled = follow(
      far,
      one,
      project3D(far, front, 30, one),
      { x: 0, y: -40 },
      front,
    );
    // of boxes behind each other it is the first one that is held
    const tall = row({ relativeY: -1.2 });
    tall[0] = mod("extrude", { depth: 200 });
    for (const modifiers of [tall, [...tall].reverse()]) {
      const queue = load({ ...floor, modifiers }, one).objects[0];
      const seen = project3D(queue, { x: 0, y: 30 }, 100, one);
      const foot = project3D(queue, { x: 0, y: 30 }, 0, one);
      expectClose(heldAt(queue, seen, one), foot, 1);
    }
    // (a bit less, because it is above the floor)
    expect(distance(pulled, { x: 0, y: -40 })).toBeLessThan(10);
  });

  it("steps as far as it looks, and never to the viewer or the horizon", () => {
    for (const by of [one, two])
      for (const plane of ["floor", "side", "left", "right"] as const)
        for (const [x, y] of [
          [300, 450],
          [600, 100],
          [358, 450],
          [342, 30],
          [300, 248],
          [300, 232],
          [300, 30],
          [975, 245],
          [-180, 250],
        ])
          for (const size of [1, 10]) {
            const o = place({ plane, x, y });
            for (const step of [
              { x: size, y: 0 },
              { x: -size, y: 0 },
              { x: 0, y: size },
              { x: 0, y: -size },
            ]) {
              const to = nudge(by, o, step);
              const about = `${by.points} ${plane} ${x},${y} ${JSON.stringify(step)}`;
              const length = distance(to, o);
              expect(length, about).toBeLessThan(size + 1e-6);
              // only right at a vanishing point it is less
              const room = Math.min(
                ...Object.values(ends).map((end) => distance(o, end)),
                distance(o, by),
                // the other way is no direction of the wall right at its end
                plane === "side" && by === one ? Math.abs(x - 350) : Infinity,
              );
              if (room > 2 * size && Math.abs(y - 240) > 2 * size)
                expect(length, about).toBeCloseTo(size, 6);
              expect(to.scale).toBeGreaterThan(0.4);
              expect(to.scale).toBeLessThan(11);
            }
          }
  });

  it("keeps a real position when it is moved from the largest scale", () => {
    const o = place({ plane: "floor", x: 400, y: 248, scale: 8 / 68 });
    const near = { ...o, ...moveTo(one, o, { x: 400, y: 1e6 }) };
    expect(near.scale).toBeCloseTo(100, 6);
    // rounding can put it a hair over the largest scale
    near.scale = 100.00000000000001;
    for (const by of [
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: -1, y: -1 },
    ]) {
      const { x, y, scale } = slide(one, near, by);
      expect([x, y, scale].every(Number.isFinite)).toBe(true);
      expect(scale).toBeLessThan(100.001);
    }
    expect(slide(one, near, { x: 10, y: 0 }).x).toBeCloseTo(near.x + 10, 4);
    // and under the smallest one, where it can still go sideways
    const far = { ...o, scale: 0.0009999999999999998 };
    expect(slide(one, far, { x: 10, y: 0 }).x).toBeCloseTo(far.x + 10, 4);
  });

  it("keeps to the direction that it is seen to go, with Shift", () => {
    const o = place({ plane: "floor", y: 300 });
    const sideways = drag(one, o, o, { x: 360, y: 308 }, true);
    expect(sideways.y).toBeCloseTo(300, 6);
    expect(sideways.x).toBeGreaterThan(340);
    const deeper = drag(one, o, o, { x: 306, y: 280 }, true);
    expect(deeper.y).toBeCloseTo(280, 6);
  });

  it("stops at the horizon without drifting sideways", () => {
    for (const by of [one, two])
      for (const y of [450, 30]) {
        const o = place({ plane: "floor", y });
        const beyond = { x: 300, y: 480 - y };
        let at = { ...o };
        for (let i = 0; i < 4; i++) {
          at = { ...at, ...moveTo(by, at, beyond) };
          expect(at.x).toBeCloseTo(300, 4);
          expect((at.y - 240) / (y - 240)).toBeGreaterThan(0);
        }
        expect(at.scale).toBeCloseTo(0.001, 6);
        expectClose(moveTo(by, at, o), o, 1);
        // so a position typed in the panel is only used on this side of it
        expect(canMoveTo(by, o, beyond)).toBe(false);
        expect(canMoveTo(by, o, { x: 300, y: 240 + (y - 240) / 2 })).toBe(true);
        // a step is as long as it looks, also into the distance
        const step = nudge(by, o, { x: 0, y: 1 });
        expect(distance(step, o)).toBeCloseTo(1, 1);
      }
    // the horizon was dragged right to it: it can go anywhere from there
    const level = place({ plane: "floor", y: 240.5 });
    expect(moveTo(one, level, { x: 310, y: 400 })).toEqual({
      x: 310,
      y: 400,
      scale: 1,
    });
    expect(canMoveTo(one, level, { x: 310, y: 90 })).toBe(true);
  });

  it("draws a floor from the horizon to the pointer", () => {
    for (const by of [one, two])
      for (const tool of ["rect", "ellipse", "polygon"] as const)
        for (const [a, b] of [
          [240, 580],
          [243, 580],
          [237, 580], // started just on the other side
          [240, 20],
          [580, 246], // and from the viewer to the horizon
          [580, 200],
          [20, 236],
          [260, 580],
          [580, 250],
          [400, 520],
        ]) {
          const end = { x: 700, y: b };
          const drawn = shapeOnPlane(
            by,
            tool,
            "floor",
            { x: 200, y: a },
            end,
            false,
            8,
          );
          const o = { ...load({}, by).objects[0], ...drawn, plane: "floor" };
          const about = `${by.points} ${tool} ${a}-${b}`;
          // its corner is under the pointer, so nothing of it is cut off
          const { shape } = o;
          const { minX, minY, maxX, maxY } =
            shape.kind === "polygon"
              ? // the box it was dragged out in, which it doesn't fill
                shapeBounds({ ...shape, kind: "ellipse" })
              : shapeBounds(shape);
          const pose = poseOf(by, o as SceneObject);
          const corners = [minX, maxX].flatMap((x) =>
            [minY, maxY].map((y) => pose.toCanvas({ x, y })),
          );
          // past the horizon it stops just before it
          const stop = b === 200 ? { ...end, y: 246.8 } : end;
          const off = Math.min(...corners.map((p) => distance(p, stop)));
          expect(off, about).toBeLessThan(6);
          const box = bounds(onCanvas(o as SceneObject, by));
          const nearest = Math.abs(b - 240) > Math.abs(a - 240) ? b : a;
          const reach = nearest > 240 ? box.maxY : box.minY;
          if (by === one)
            expect(Math.abs(reach - nearest), about).toBeLessThan(6);
          // nothing about it is too big or too small to be saved
          const saved = load({ ...drawn, plane: "floor" }, by).objects[0];
          expect(saved, about).toMatchObject({ ...drawn, plane: "floor" });
        }
    // Shift makes a square that can go on past the viewer: it is cut off there,
    // but where it started stays in view
    for (const by of [one, two])
      for (const x of [250, 500, 900, 1900, 3000]) {
        const from = { x: 200, y: 300 };
        const to = { x, y: 310 };
        const drawn = shapeOnPlane(by, "rect", "floor", from, to, true, 8);
        const o = load({ ...drawn, plane: "floor" }, by).objects[0];
        expect(o).toMatchObject({ ...drawn, plane: "floor" });
        const { minX, minY, maxX, maxY } = shapeBounds(o.shape);
        expect(maxX - minX).toBeCloseTo(maxY - minY, 6);
        expect(o.scale).toBeLessThan(5);
        const pose = poseOf(by, o);
        const off = [minX, maxX].flatMap((x) =>
          [minY, maxY].map((y) => distance(pose.toCanvas({ x, y }), from)),
        );
        expect(Math.min(...off)).toBeLessThan(0.1);
      }
    // a text is moved to where it can be seen
    expect(clearOfEdge(one, "floor", { x: 9, y: 240 }).y).toBe(275);
    expect(clearOfEdge(two, "floor", { x: 9, y: 230 }).y).toBe(210);
    expect(clearOfEdge(one, "floor", { x: 9, y: 300 }).y).toBe(300);
    expect(clearOfEdge(two, "right", { x: 9, y: 240 }).y).toBe(240);
    const far = { ...one, distance: 8000 };
    expect(clearOfEdge(far, "floor", { x: 9, y: 300 }).y).toBe(300);
    // on the page and on a wall a shape starts and ends where it always did
    for (const plane of ["page", "right"] as const) {
      const a = { x: 200, y: 240 };
      const { shape, ...at } = shapeOnPlane(
        two,
        "rect",
        plane,
        a,
        { x: 300, y: 300 },
        false,
        8,
      );
      expect(shape).toMatchObject({ kind: "rect" });
      const { x, y } = shape as Extract<Shape, { kind: "rect" }>;
      const pose = poseOf(two, { ...at, plane, rotation: 0 });
      expectClose(pose.toCanvas({ x, y }), a);
    }
  });

  it("lets things on a floor rise straight up, and hang from a ceiling", () => {
    for (const [by, y] of [
      [one, 500],
      [two, 500],
      [one, 60],
      [two, 60],
    ] as const) {
      const o = load({ plane: "floor", y }, by).objects[0];
      const pose = poseOf(by, o);
      const handle = depthHandle(shapeBounds(rect), pose, 50, 1)!;
      const { line, back, at, to } = handle;
      const up = y > 240 ? -1 : 1;
      expect(line.dir.x).toBeCloseTo(0, 9);
      expect(line.dir.y).toBeCloseTo(up, 9);
      expect(to).toBeNull();
      expect((at.y - back.y) * up).toBeCloseTo(24, 6);
      expect(depthAt(line, offsetTo(line, back))).toBeCloseTo(50, 6);
      expect(furthestOffset(line)).toBe(Infinity);
      // from the corner nearest to the horizon
      const corners = [0, 100].flatMap((x) =>
        [0, 50].map((v) => pose.toCanvas({ x, y: v }).y * up),
      );
      expect(line.from.y * up).toBeCloseTo(Math.max(...corners), 6);
    }
  });

  it("paints a grid of steps in the right order", () => {
    // Going by depth alone, some faces that don't overlap close a ring here.
    // What is seen at each spot was worked out by following the view line.
    type Params = Record<string, number | boolean>;
    const grid = (extruded: Params, step: Params, between: number) => [
      mod("extrude", extruded),
      mod("array", { count: 3, relativeY: 0, ...step }),
      mod("array", { count: 2, relativeX: 0, relativeY: between }),
    ];
    const camera = { ...one, x: 400, distance: 600 };
    const box = { kind: "rect", x: -50, y: -30, width: 100, height: 60 };
    for (const { by, spot, seen, ...at } of [
      {
        by: two,
        x: 277.6,
        y: 374.2,
        rotation: 281.2,
        modifiers: grid(
          { depth: 63.6 },
          { relativeX: 1.279, offsetDepth: 35.75 },
          1.615,
        ),
        spot: { x: 252.7, y: 313 },
        seen: "flat",
      },
      {
        by: camera,
        x: 42.9,
        y: 521.8,
        rotation: 224.1,
        scale: 0.607,
        modifiers: grid(
          { depth: 269.9, open: true },
          { relativeX: 1.859, offsetDepth: 138.8 },
          1.603,
        ),
        spot: { x: 41.9, y: 325.3 },
        seen: "wall",
      },
    ]) {
      const o = load({ ...at, plane: "floor", shape: box }, by).objects[0];
      const covers = ([{ start, segments }]: Piece) => {
        const corners = [start, ...segments.map((s) => s.to)];
        return corners.reduce((is, a, i) => {
          const b = corners[(i + 1) % corners.length];
          if (a.y > spot.y === b.y > spot.y) return is;
          const x = a.x + ((spot.y - a.y) / (b.y - a.y)) * (b.x - a.x);
          return x > spot.x ? !is : is;
        }, false);
      };
      const here = onCanvas(o, by).filter(covers);
      expect(here.length).toBeGreaterThan(1);
      expect(here[here.length - 1][0].side ? "wall" : "flat").toBe(seen);
    }
  });

  it("shows the inside of an open box on the floor", () => {
    const box = (depth: number, open: boolean) =>
      onCanvas(
        load({ plane: "floor", modifiers: [mod("extrude", { depth, open })] })
          .objects[0],
      );
    const isSide = ([s]: Piece) => s.side !== undefined;
    // the viewer's eyes are 160 above the floor
    const count = (pieces: Geometry) => [
      pieces.filter(isSide).length,
      pieces.filter((p) => !isSide(p)).length,
    ];
    expect(count(box(80, false))).toEqual([2, 1]); // its top
    expect(count(box(80, true))).toEqual([4, 1]); // its bottom
    expect(count(box(300, false))).toEqual([2, 0]); // higher than the eyes
    expect(count(box(300, true))).toEqual([4, 1]);
    // the bottom is where it stands
    const bottom = box(80, true).find((p) => !isSide(p))!;
    const flat = onCanvas(load({ plane: "floor" }).objects[0])[0];
    expect(pathData(bottom)).toBe(pathData(flat));
    // all sides are darker than the top, but not the same
    const lights = box(80, false)
      .filter(isSide)
      .map(([s]) => s.side!.light);
    expect(Math.max(...lights)).toBeLessThan(0.5);
    expect(Math.abs(lights[0] - lights[1])).toBeGreaterThan(0.3);
  });

  it("turns a drawing into a floor plan without changing its looks", () => {
    const shape = {
      kind: "spline",
      points: [
        { x: -90, y: 40, corner: true },
        { x: 60, y: 50, corner: true },
        { x: 110, y: -20, corner: true },
        { x: -20, y: -45, corner: true },
      ],
      closed: true,
      smoothness: 1,
    };
    const planes = (o: SceneObject, by: Perspective) =>
      depthHandles(o, by).map((h) => h.plane);
    for (const by of [one, two]) {
      const o = load({ shape, plane: "page" }, by).objects[0];
      expect(planes(o, by).at(-1)).toBe("floor");
      const before = onCanvas(o, by);
      moveToPlane(o, "floor", by);
      const after = onCanvas(o, by);
      before[0][0].segments.forEach(({ to }, i) =>
        expectClose(after[0][0].segments[i].to, to),
      );
      expect(planes(o, by)).toEqual(["floor"]);
      // one that crosses the horizon can't lie on a floor
      const across = load({ shape, plane: "page", y: 250 }, by).objects[0];
      expect(planes(across, by)).not.toContain("floor");
      // straight below a vanishing point both ways are up: not on one corner
      const line = polyline(
        [
          { x: -60, y: -40 },
          { x: 60, y: 40 },
        ],
        false,
      );
      const below = {
        shape: { kind: "path", pieces: [[line]] },
        x: by === one ? 410 : -140,
        y: 520,
        plane: "page",
      };
      const steep = load(below, by).objects[0];
      const places = placeDepthHandles(depthHandles(steep, by), steep, by, 1);
      expect(places.length).toBe(by === one ? 2 : 3);
      places.forEach((p, i) =>
        places
          .slice(i + 1)
          .forEach((q) => expect(distance(p!.at, q!.at)).toBeGreaterThan(20)),
      );
      // other shapes are put on it where they are drawn
      const box = load({ plane: "page" }, by).objects[0];
      expect(planes(box, by)).not.toContain("floor");
    }
    // the wall sides stay what they are for when there are two points again
    const kept = load({ plane: "left" }, one).objects[0];
    expect(kept.plane).toBe("left");
    expect(planes(kept, one)).toEqual(["page"]);
    moveToPlane(kept, "page", one);
    expect(kept.plane).toBe("left");
  });

  it("does on side walls what it does on floors, turned a quarter", () => {
    // the same with x and y swapped: a left wall is then a ceiling, and a right
    // wall a floor
    const turn = <T extends Vec>(p: T): T => ({ ...p, x: p.y, y: p.x });
    const turned: Perspective = { ...one, x: one.y, y: one.x };
    const close = (a: Position, b: Position, about: string) => {
      const off = Math.hypot(a.x - b.x, a.y - b.y, a.scale - b.scale);
      expect(off, about).toBeLessThan(1e-4);
    };
    const rnd = random(5);
    const spot = () => ({ x: rnd() * 900 - 50, y: rnd() * 700 - 50 });
    for (let i = 0; i < 300; i++) {
      const about = `round ${i}`;
      const wall = place({ ...spot(), plane: "side", scale: 0.3 + rnd() });
      const floor = place({ ...turn(wall), plane: "floor" });
      const [from, to] = [spot(), spot()];
      close(
        turn(moveTo(one, wall, to)),
        moveTo(turned, floor, turn(to)),
        about,
      );
      for (const straight of [false, true])
        close(
          turn(drag(one, wall, wall, to, straight)),
          drag(turned, floor, floor, turn(to), straight),
          about,
        );
      const step = { x: rnd() * 20 - 10, y: rnd() * 20 - 10 };
      close(
        turn(nudge(one, wall, step)),
        nudge(turned, floor, turn(step)),
        about,
      );
      expect(canMoveTo(one, wall, to)).toBe(canMoveTo(turned, floor, turn(to)));
      expect(turn(clearOfEdge(one, "side", from))).toEqual(
        clearOfEdge(turned, "floor", turn(from)),
      );
      for (const constrain of [false, true]) {
        const draw = (by: Perspective, plane: Plane, a: Vec, b: Vec) =>
          shapeOnPlane(by, "rect", plane, a, b, constrain, 8);
        const drawn = draw(one, "side", from, to);
        const other = draw(turned, "floor", turn(from), turn(to));
        close(turn(drawn), other, about);
        const box = drawn.shape as Extract<Shape, { kind: "rect" }>;
        expect(other.shape).toMatchObject({
          width: box.height,
          height: box.width,
        });
        // all of it can be saved
        const saved = load({ ...drawn, plane: "side" }, one).objects[0];
        expect(saved).toMatchObject({ ...drawn, plane: "side" });
      }
    }
    // measured from the line through the vanishing point, or from the horizon
    const p = { x: 400, y: 200 };
    expect(offEdge(one, "side", p)).toBe(50);
    expect(offEdge(one, "floor", p)).toBe(-40);
    expect(offEdge(one, "page", p)).toBeNull();
    // with two points a side wall is the left one
    expect(offEdge(two, "side", p)).toBe(600);
    expect(offEdge(two, "right", p)).toBe(-600);
    // the further it is dragged out, the further from that line it starts
    const start = { x: 350, y: 400 };
    const wide = shapeOnPlane(
      one,
      "rect",
      "side",
      start,
      { x: 2350, y: 500 },
      false,
      8,
    );
    const { x, y } = wide.shape as Extract<Shape, { kind: "rect" }>;
    const pose = poseOf(one, { ...wide, plane: "side", rotation: 0 });
    expect(pose.toCanvas({ x, y }).x).toBeCloseTo(354, 6);
  });

  it("lets things on a side wall stand out into the room", () => {
    for (const [x, out] of [
      [80, 1],
      [650, -1],
    ]) {
      const shape = { kind: "rect", x: -40, y: -30, width: 80, height: 60 };
      const at = { plane: "side", x, y: 400, shape };
      const o = load(at, one).objects[0];
      const [info] = depthHandles(o, one);
      expect(info).toMatchObject({ plane: "side", modifierId: null });
      expect(info.title).toContain(out > 0 ? "pull right" : "pull left");
      const pose = poseOf(one, o);
      const { line, to } = depthHandle(info.box, pose, 50, 1)!;
      expectClose(line.dir, { x: out, y: 0 }, 9);
      expect(to).toBeNull();
      expect(furthestOffset(line)).toBe(Infinity);

      // below eye level: its front, its top and the end that faces the viewer
      const modifiers = [mod("extrude", { depth: 50 })];
      const box = load({ ...at, modifiers }, one).objects[0];
      const pieces = onCanvas(box, one);
      const sides = pieces.filter(([s]) => s.side);
      expect(pieces).toHaveLength(3);
      expect(sides).toHaveLength(2);
      // the wall is seen up to where it stands out
      const seen = bounds(pieces);
      const flat = bounds(onCanvas(o, one));
      expect(out > 0 ? seen.minX : seen.maxX).toBeCloseTo(
        out > 0 ? flat.minX : flat.maxX,
        6,
      );
      expect(out > 0 ? seen.maxX : -seen.minX).toBeGreaterThan(
        out > 0 ? flat.maxX : -flat.minX,
      );
      // its top is brighter than the end, on both walls the same
      const [end, top] = sides.map(([p]) => p.side!.light).sort();
      expect(end).toBeCloseTo(0.3, 6);
      expect(top).toBeCloseTo(0.7, 6);
    }
  });

  it("keeps a side wall when there are two points", () => {
    expect(planesIn(one)).toEqual(["page", "side", "floor"]);
    expect(planeIn(one, "side")).toBe("side");
    expect(planeIn(two, "side")).toBe("left");
    const modifiers = [mod("extrude", { depth: 40 })];
    const at = { plane: "side", x: 200, modifiers };
    const [side] = load(at, two).objects;
    const [left] = load({ ...at, plane: "left" }, two).objects;
    expect(side.plane).toBe("side"); // for when there is one again
    expect(drawnGeometry(side, two)).toEqual(drawnGeometry(left, two));
    expect(depthHandles(side, two)[0].plane).toBe("left");
    // so they are on one wall together
    expect(groupFrame(two, [side, left]).spot.plane).not.toBe("page");
    // right at the vanishing point depth still comes towards the viewer
    const level = place({ plane: "side", x: one.x });
    expect(sceneFor(one, level).distance).toBeLessThan(0);
    // the sides of two points still face the viewer when there is one
    for (const plane of ["left", "right"] as const)
      expect(planeIn(one, plane)).toBe("page");
  });

  it("turns a drawing into a wall without changing its looks", () => {
    // a panel on the left wall, drawn along the guides
    const shape = {
      kind: "spline",
      points: [
        { x: -50, y: -80, corner: true },
        { x: 50, y: -40, corner: true },
        { x: 50, y: 60, corner: true },
        { x: -50, y: 110, corner: true },
      ],
      closed: true,
      smoothness: 1,
    };
    const planes = (o: SceneObject) => depthHandles(o, one).map((h) => h.plane);
    const drawn = (x: number, y = 240) =>
      load({ shape, plane: "page", x, y }, one).objects[0];
    for (const x of [150, 520]) {
      const o = drawn(x);
      expect(planes(o)).toEqual(["page", "side"]);
      const before = onCanvas(o, one);
      moveToPlane(o, "side", one);
      const after = onCanvas(o, one);
      expect(o.x).toBe(x);
      before[0][0].segments.forEach(({ to }, i) =>
        expectClose(after[0][0].segments[i].to, to),
      );
      expect(planes(o)).toEqual(["side"]);
    }
    // below the horizon it can also lie on the floor, each with its own handle
    const low = drawn(150, 480);
    expect(planes(low)).toEqual(["page", "side", "floor"]);
    const places = placeDepthHandles(depthHandles(low, one), low, one, 1);
    places.forEach((p, i) =>
      places
        .slice(i + 1)
        .forEach((q) => expect(distance(p!.at, q!.at)).toBeGreaterThan(20)),
    );
    // one that crosses the line through the vanishing point is on neither wall
    expect(planes(drawn(330))).toEqual(["page"]);
  });

  it("puts a shape that is turned to a plane where it can be seen", () => {
    const at = { x: 352, y: 238, plane: "page" };
    const turned = (plane: Plane, more: object = {}) => {
      const o = load({ ...at, ...more }, one).objects[0];
      moveToPlane(o, plane, one);
      return o;
    };
    expect(turned("side")).toMatchObject({ x: 385, y: 238, plane: "side" });
    expect(turned("floor")).toMatchObject({ x: 352, y: 205, plane: "floor" });
    expect(turned("side", { x: 90 })).toMatchObject({ x: 90, y: 238 });
    expect(turned("floor", { y: 500 })).toMatchObject({ x: 352, y: 500 });
    expect(turned("page")).toMatchObject(at);
    // what can be seen stays, also when it is so far away that it is small
    for (const [by, plane, spot] of [
      [one, "floor", { x: 260, y: 255 }],
      [one, "side", { x: 363, y: 300 }],
      [one, "floor", { x: 380, y: 243, scale: 0.05 }],
      [one, "side", { x: 347, y: 250, scale: 0.05 }],
      [two, "floor", { x: 940, y: 244, scale: 0.075 }],
      [one, "floor", { x: 260, y: 255, scale: 5 }],
    ] as const) {
      const o = load({ ...spot, plane }, by).objects[0];
      const before = { ...o };
      moveToPlane(o, by === one ? "page" : "right", by);
      moveToPlane(o, plane, by);
      expect(o).toEqual(before);
    }
  });

  it("snaps to vertical and both vanishing points, not to horizontal", () => {
    const from = [{ x: 300, y: 500 }];
    const snapped = (x: number, y: number) =>
      snapToPerspective(two, { x, y }, { from, tolerance: 8 })?.point;
    expect(snapped(303, 300)).toEqual({ x: 300, y: 300 });
    for (const end of [ends.left, ends.right]) {
      const near = lerp(from[0], end, 0.3);
      const p = snapped(near.x + 1, near.y + 4)!;
      expect(Math.abs(cross(sub(end, from[0]), sub(p, from[0])))).toBeLessThan(
        1e-6,
      );
    }
    expect(snapped(500, 501)).toBeUndefined();
  });

  it("loads the vanishing points in order, however they were saved", () => {
    const { perspective } = load({}, { left: 700, right: 10, points: 3 });
    expect(perspective.points).toBe(1);
    expect(perspective.right).toBeGreaterThan(perspective.left);
  });

  describe("several objects together", () => {
    const load = (objects: object[], perspective: Perspective) =>
      parseDoc({
        perspective,
        objects: objects.map((o) => ({ shape: rect, ...place(), ...o })),
      })!.objects;
    /**
     * Where an object is, and how big, in plain 3D when it is on the same wall
     * or floor as `lead`. The viewer can't tell it from something else further
     * off or closer by, so this follows its view line to there.
     */
    const inRoom = (o: Placement, lead: Placement, p: Perspective) => {
      const { spot, n } = camera(lead, p);
      const own = camera(o, p).spot;
      const dot = (a: number[], b: readonly number[]) =>
        a.reduce((sum, v, i) => sum + v * b[i], 0);
      const far = dot(spot, n) / dot(own, n);
      return { at: own.map((v) => v * far), size: o.scale * far };
    };
    /** Three objects on one wall, floor or ceiling, at different distances. */
    const rows = [
      [two, "right", [300, 200], [500, 330], [650, 210]],
      [two, "left", [500, 200], [300, 330], [150, 210]],
      [two, "floor", [300, 500], [460, 400], [360, 330]],
      [one, "floor", [300, 500], [460, 400], [360, 330]],
      [one, "floor", [300, 40], [460, 100], [360, 150]],
      [one, "side", [60, 300], [150, 120], [240, 260]],
      [one, "side", [690, 300], [560, 400], [450, 180]],
    ] as const;
    const row = ([perspective, plane, ...spots]: (typeof rows)[number]) =>
      load(
        spots.map(([x, y], i) => ({
          x,
          y,
          plane,
          scale: 1 - i / 4,
          rotation: 20 * i,
        })),
        perspective,
      );
    const placed = (
      objects: SceneObject[],
      places: Map<SceneObject, Partial<Placement>>,
    ) => objects.map((o) => ({ ...o, ...places.get(o) }));

    it("keep their places on the page", () => {
      const objects = load([{ x: 100 }, { x: 250, y: 80, scale: 0.5 }], one);
      const [a, b] = placed(
        objects,
        moveTogether(one, objects, objects[1], { x: 260, y: 60, scale: 0.5 }),
      );
      expect(a).toMatchObject({ x: 110, y: objects[0].y - 20, scale: 1 });
      expect(b).toMatchObject({ x: 260, y: 60, scale: 0.5 });
    });

    it("keep their places and sizes on a wall, floor or ceiling", () => {
      for (const given of rows) {
        const [p] = given;
        const before = row(given);
        for (const lead of before) {
          const to = drag(p, lead, lead, { x: lead.x + 25, y: lead.y + 15 });
          const after = placed(before, moveTogether(p, before, lead, to));
          expect(after[before.indexOf(lead)]).toMatchObject(to);
          const steps = before.map((o, i) => {
            const from = inRoom(o, lead, p);
            const { at, size } = inRoom(after[i], lead, p);
            expect(size).toBeCloseTo(from.size, 6);
            return at.map((v, axis) => v - from.at[axis]);
          });
          for (const step of steps)
            step.forEach((v, axis) => expect(v).toBeCloseTo(steps[0][axis], 5));
          expect(Math.hypot(...steps[0])).toBeGreaterThan(20);
        }
      }
    });

    it("scale around a corner of the box that lies with them", () => {
      for (const given of rows) {
        const [p, plane] = given;
        const before = row(given);
        const [lead] = before;
        const frame = groupFrame(p, before);
        expect(frame.spot.plane).toBe(plane);
        const { toCanvas, toLocal } = poseOf(p, frame.spot);
        // exactly around them, turned as they are
        const around = bounds([
          [
            polyline(
              before.flatMap((o) =>
                cornersOf(shapeBounds(o.shape)).map((q) =>
                  toLocal(poseOf(p, o).toCanvas(q)),
                ),
              ),
              true,
            ),
          ],
        ]);
        cornersOf(around).forEach((q, i) =>
          expectClose(q, cornersOf(frame.box)[i], 5),
        );
        const corners = cornersOf(frame.box);
        for (const [i, anchor] of corners.entries()) {
          const after = placed(
            before,
            scaleTogether(p, before, frame, anchor, 0.6),
          );
          const fixed = { ...frame.spot, ...toCanvas(anchor) };
          const { at: centre } = inRoom(fixed, lead, p);
          before.forEach((o, j) => {
            const from = inRoom(o, lead, p);
            const { at, size } = inRoom(after[j], lead, p);
            expect(size).toBeCloseTo(from.size * 0.6, 6);
            at.forEach((v, axis) =>
              expect(v - centre[axis]).toBeCloseTo(
                (from.at[axis] - centre[axis]) * 0.6,
                5,
              ),
            );
          });
          // the box is around what is seen, so the same corner is still there
          const next = groupFrame(p, after);
          const now = cornersOf(next.box).map(poseOf(p, next.spot).toCanvas);
          expectClose(now[i], toCanvas(anchor), 5);
        }
      }
    });

    it("scale like a picture on the page, modifiers and outlines too", () => {
      const array = {
        type: "array",
        params: { count: 3, relativeX: 0, offsetX: 90 },
      };
      const before = load(
        [
          { x: 100, y: 100, rotation: 30, modifiers: [array] },
          { x: 400, y: 250, scale: 0.5 },
        ],
        one,
      );
      const frame = groupFrame(one, before);
      const [anchor, , corner] = cornersOf(frame.box);
      const grow = growth(anchor, corner, lerp(anchor, corner, 1.5));
      expect(grow).toBeCloseTo(1.5, 9);
      const after = placed(
        before,
        scaleTogether(one, before, frame, anchor, grow),
      );
      const bigger = (p: Vec) => lerp(anchor, p, 1.5);
      before.forEach((o, i) => {
        const from = cornersOf(seenBox(one)(o)).map(bigger);
        cornersOf(seenBox(one)(after[i])).forEach((p, j) =>
          expectClose(p, from[j]),
        );
        expect(drawnGeometry(after[i], one)[0][0].strokeScale).toBeCloseTo(
          o.scale * 1.5,
          9,
        );
      });
    });

    it("on different planes each stay on their own", () => {
      const [floor, deeper] = row(rows[2]);
      const [wall] = row(rows[0]);
      const [page] = load([{ x: 600, y: 100, plane: "page" }], two);
      const all = [floor, deeper, wall, page];
      const isStillOnPlane = (o: SceneObject, after: Placement, grow = 1) => {
        const { scale } = moveTo(two, o, after);
        expect(after.scale).toBeCloseTo(scale * grow, 5);
      };
      const moved = placed(
        all,
        moveTogether(two, all, page, { x: 570, y: 130, scale: 1 }),
      );
      expect(moved[3]).toMatchObject({ x: 570, y: 130, scale: 1 });
      // the nearest one on each plane goes as far on the canvas
      expectClose(moved[0], { x: floor.x - 30, y: floor.y + 30 }, 5);
      expectClose(moved[2], { x: wall.x - 30, y: wall.y + 30 }, 5);
      all.forEach((o, i) => isStillOnPlane(o, moved[i]));

      const frame = groupFrame(two, all);
      expect(frame.spot.plane).toBe("page");
      const [anchor] = cornersOf(frame.box);
      const scaled = placed(all, scaleTogether(two, all, frame, anchor, 0.7));
      for (const i of [0, 2, 3]) {
        expectClose(scaled[i], lerp(anchor, all[i], 0.7), 5);
        expect(scaled[i].scale).toBeCloseTo(all[i].scale * 0.7, 6);
      }
      // the other one on the floor keeps its distance to the first
      const gap = (a: Placement, b: Placement) => {
        const from = inRoom(b, a, two);
        const { spot } = camera(a);
        const length = Math.hypot(...from.at.map((v, i) => v - spot[i]));
        return [length / a.scale, from.size / a.scale];
      };
      const [length, size] = gap(scaled[0], scaled[1]);
      expect(length).toBeCloseTo(gap(floor, deeper)[0], 4);
      expect(size).toBeCloseTo(gap(floor, deeper)[1], 6);
    });

    it("are led by the nearest, in whatever order they are", () => {
      const far = { x: 360, y: 260, plane: "floor" };
      const near = { x: 300, y: 500, plane: "floor" };
      const page = { x: 600, y: 100, plane: "page" };
      for (const order of [
        [far, near],
        [near, far],
      ]) {
        const floor = load(order, one);
        const front = floor[order.indexOf(near)];
        expect(leaderOf(one, floor)).toBe(front);
        const all = [...floor, ...load([page], one)];
        // one that faces the viewer goes straight up when asked to
        expect(leaderOf(one, all)).toBe(all[2]);
        expect(leaderOf(one, [...all].reverse())).toBe(all[2]);
        const to = { ...all[2], x: 620, y: 110 };
        const places = moveTogether(one, all, all[2], to);
        expect(places.get(all[2])).toBe(to);
        expectClose(places.get(front)!, { x: 320, y: 510 }, 5);
      }
    });

    it("go straight up and down when some of them are on a wall", () => {
      const all = load(
        [
          { x: 300, y: 300, plane: "floor" },
          { x: 500, y: 450, plane: "right" },
        ],
        two,
      );
      const lead = leaderOf(two, all);
      expect(lead).toBe(all[1]);
      const to = nudge(two, lead, { x: 0, y: -10 });
      const after = placed(all, moveTogether(two, all, lead, to));
      expectClose(after[0], { x: 300, y: 290 }, 5);
      expectClose(after[1], { x: 500, y: 440 }, 5);
      // side walls too, although the floor is closer
      const [floor] = load([{ x: 300, y: 560, plane: "floor" }], one);
      for (const x of [150, 500]) {
        const [wall] = load([{ x, y: 450, plane: "side" }], one);
        expect(leaderOf(one, [floor, wall])).toBe(wall);
      }
    });

    it("stay below the horizon when it is close and they are big", () => {
      const all = load(
        [
          { x: 300, y: 245, plane: "floor", scale: 8 },
          { x: 400, y: 243, plane: "floor", scale: 5 },
        ],
        one,
      );
      const frame = groupFrame(one, all);
      const [anchor] = cornersOf(frame.box);
      const after = placed(all, scaleTogether(one, all, frame, anchor, 0.5));
      after.forEach((o, i) => {
        expectClose(o, lerp(anchor, all[i], 0.5), 5);
        expect(o.scale).toBeCloseTo(all[i].scale / 2, 9);
      });
    });

    it("have a box also around an empty text", () => {
      const [text] = load([{ x: 70, y: 90, shape: newText() }], one);
      if (text.shape.kind === "text") text.shape.text = "";
      const box = { minX: 70, minY: 90, maxX: 70, maxY: 90 };
      expect(seenBox(one)(text)).toEqual(box);
      const wall = { ...text, plane: "right" as const };
      const frame = groupFrame(two, [wall]);
      expect(frame.spot.plane).toBe("right");
      expect(frame.box).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
    });

    it("can leave the limits of their scale again", () => {
      // as big as rounding can make it when it is dragged to the limit
      const [a, b] = load([{ x: 100 }, { x: 300 }], one);
      const all = [{ ...a, scale: 100.00000000000001 }, b];
      const to = { x: 310, y: 90, scale: 1 };
      const [first] = placed(all, moveTogether(one, all, b, to));
      expect(first.x).toBeCloseTo(110, 9);
      // and growing stops at the limit
      const frame = groupFrame(one, all);
      const grown = scaleTogether(one, all, frame, { x: 0, y: 0 }, 2);
      expect(grown.get(b)!.scale).toBeCloseTo(1, 4);
      const tiny = [{ ...a, scale: 0.0015 }, b];
      const shrunk = scaleTogether(one, tiny, frame, { x: 0, y: 0 }, 0.1);
      expect(shrunk.get(tiny[0])!.scale).toBeCloseTo(0.001, 6);
      expect(shrunk.get(b)!.scale).toBeCloseTo(2 / 3, 4);
    });

    it("goes into the distance on both sides of a room alike", () => {
      const [floor] = row(rows[3]);
      const [ceiling] = row(rows[4]);
      const [left] = row(rows[5]);
      const [right] = row(rows[6]);
      const all = [ceiling, left, floor, right];
      const further = (o: Vec, by: Vec) => ({ x: o.x + by.x, y: o.y + by.y });

      const back = drag(one, floor, floor, { x: 320, y: 440 });
      const onFloor = placed(all, moveTogether(one, all, floor, back));
      expect(onFloor[2]).toMatchObject(back);
      expectClose(onFloor[0], further(ceiling, { x: 20, y: 60 }), 5);
      expect(onFloor[0].scale).toBeLessThan(ceiling.scale);
      // the walls just go where the pointer does
      expectClose(onFloor[1], further(left, { x: 20, y: -60 }), 5);
      expectClose(onFloor[3], further(right, { x: 20, y: -60 }), 5);

      const along = drag(one, left, left, { x: 100, y: 310 });
      const onWall = placed(all, moveTogether(one, all, left, along));
      expect(onWall[1]).toMatchObject(along);
      expectClose(onWall[3], further(right, { x: -40, y: 10 }), 5);
      expect(onWall[3].scale).toBeLessThan(right.scale);
      expectClose(onWall[0], further(ceiling, { x: 40, y: 10 }), 5);
      expectClose(onWall[2], further(floor, { x: 40, y: 10 }), 5);
    });

    it("get a box on the canvas when it would reach the viewer", () => {
      // the floor's directions are at 45° there, so the box has a corner far in
      // front of both
      const wide = load(
        [
          { x: -100, y: 560, plane: "floor" },
          { x: 900, y: 560, plane: "floor" },
        ],
        two,
      );
      const { spot, box } = groupFrame(two, wide);
      expect(spot.plane).toBe("page");
      expect(box.minX).toBeCloseTo(seenBox(two)(wide[0]).minX, 9);
      expect(box.maxX).toBeCloseTo(seenBox(two)(wide[1]).maxX, 9);
    });

    it("stop together where one of them can't go on", () => {
      const [near, , far] = row(rows[3]);
      const objects = [near, far];
      // the far one goes so far forward that the near one passes the viewer
      const to = drag(one, far, far, { x: far.x, y: 590 });
      const after = placed(objects, moveTogether(one, objects, far, to));
      expect(after[1].y).toBeGreaterThan(far.y + 10);
      expect(after[1].y).toBeLessThan(580);
      expect(after[0].scale).toBeGreaterThan(50);
      expect(after[0].scale).toBeLessThanOrEqual(100);
      const [a, b] = [objects, after].map(([n, f]) => inRoom(n, f, one));
      expect(b.size).toBeCloseTo((a.size * after[1].scale) / far.scale, 4);

      // on a floor, scaling the canvas up can't take them over the horizon
      const [page] = load([{ x: 600, y: 60 }], one);
      const all = [near, far, page];
      const frame = groupFrame(one, all);
      const [anchor] = cornersOf(frame.box);
      const shrunk = placed(all, scaleTogether(one, all, frame, anchor, 0.01));
      const k = shrunk[2].scale / page.scale;
      expect(k).toBeGreaterThan(0.1);
      expect(shrunk[0].scale / near.scale).toBeCloseTo(k, 6);
      expect(shrunk[0].y).toBeCloseTo(lerp(anchor, near, k).y, 5);
      expect(shrunk[0].y).toBeGreaterThan(one.y);
      expect(shrunk[1].y).toBeGreaterThan(one.y);

      // nor can following something else
      const up = { ...page, y: page.y - 400 };
      const [a2, , c2] = placed(all, moveTogether(one, all, page, up));
      expect(a2.y).toBeGreaterThan(one.y);
      expect(a2.y).toBeLessThan(near.y - 200);
      expect(c2.y - page.y).toBeCloseTo(a2.y - near.y, 5);
    });

    it("never get lost, whatever is done to them", () => {
      const next = random(11);
      const pick = <T>(list: readonly T[]) =>
        list[Math.floor(next() * list.length)];
      for (let round = 0; round < 60; round++) {
        const p = pick([one, two]);
        let objects = load(
          Array.from({ length: 4 }, () => ({
            // not on the horizon, where a floor is neither above nor below, nor
            // right at the vanishing point, where a wall is on neither side
            x: next() < 0.4 ? next() * 340 : 360 + next() * 440,
            y: next() < 0.4 ? next() * 230 : 250 + next() * 350,
            plane: pick(["page", "left", "right", "side", "floor"]),
            scale: 0.2 + next(),
            rotation: next() * 360,
          })),
          p,
        );
        const sideOf = (o: SceneObject) =>
          [Math.sign(o.x - p.x), Math.sign(o.y - p.y)] as const;
        const sides = objects.map(sideOf);
        for (let i = 0; i < 15; i++) {
          const lead = pick(objects);
          const frame = groupFrame(p, objects);
          const to = { x: next() * 1200 - 200, y: next() * 900 - 150 };
          const places =
            next() < 0.5
              ? moveTogether(p, objects, lead, drag(p, lead, lead, to))
              : scaleTogether(
                  p,
                  objects,
                  frame,
                  pick(cornersOf(frame.box)),
                  0.01 + next() * 3,
                );
          objects = placed(objects, places);
          objects.forEach((o, j) => {
            expect(Number.isFinite(o.x + o.y)).toBe(true);
            expect(o.scale).toBeGreaterThan(0.000999);
            expect(o.scale).toBeLessThan(100.001);
            if (o.plane === "floor") expect(sideOf(o)[1]).toBe(sides[j][1]);
            if (o.plane === "side" && p === one)
              expect(sideOf(o)[0]).toBe(sides[j][0]);
          });
        }
      }
    });
  });
});

describe("drawing point by point on walls and floors", () => {
  const one: Perspective = {
    enabled: true,
    points: 1,
    x: 400,
    y: 240,
    distance: 800,
    left: -200,
    right: 1000,
  };
  const two: Perspective = { ...one, points: 2 };
  const surfaces: [Perspective, Plane][] = [
    [one, "page"],
    [one, "floor"],
    [one, "side"],
    [two, "left"],
    [two, "right"],
    [two, "floor"],
    [two, "page"],
  ];
  const seenPoints = (by: Perspective, o: ReturnType<typeof drawnPath>) => {
    const { toCanvas } = poseOf(by, o);
    return o.shape.kind === "spline" ? o.shape.points.map(toCanvas) : [];
  };
  const thickness = (
    by: Perspective,
    o: Placement & { shape: Shape },
  ): number =>
    drawnGeometry({ ...o, modifiers: [] }, by)[0][0].strokeScale ?? 1;

  it("keeps every point where it was drawn", () => {
    let seed = 7;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    for (let round = 0; round < 700; round++) {
      const [by, plane] = surfaces[round % surfaces.length];
      const drawn: Vec[] = [];
      const count = 2 + Math.floor(rnd(0, 7));
      while (drawn.length < count) {
        const wide = round % 5 === 0 ? 4000 : 550;
        const next = { x: 400 + rnd(-wide, wide), y: rnd(-200, 800) };
        // the second one decides on which side the first one is
        if (drawn.length === 1)
          drawn[0] = startOn(by, plane, drawn[0], next, 8);
        drawn.push(afterOthers(by, plane, drawn, next));
      }
      const closed = round % 3 === 0 && count > 2;
      const o = drawnPath(by, plane, drawn, round % 2 === 0, closed);
      const label = `round ${round}, ${by.points} ${plane}`;
      expect(o.plane, label).toBe(plane);
      // only in a wide document some points are further than can be saved
      expect(o.scale, label).toBeGreaterThanOrEqual(1);
      expect(o.scale, label).toBeLessThan(round % 5 ? 1.0001 : 4);
      seenPoints(by, o).forEach((p, i) => {
        expect(distance(p, drawn[i]), label).toBeLessThan(1e-4);
      });
      if (round % 5) expect(thickness(by, o), label).toBeCloseTo(1, 3);
      // all of it can be saved, and is drawn: nothing is cut off
      const doc = parseDoc({ perspective: by, objects: [o] })!;
      expect(doc.objects[0]).toMatchObject(o);
      const { toLocal, toCanvas } = poseOf(by, o, pointReach(by, o));
      for (const p of drawn) {
        // it can be dragged from there, except from closer to the horizon than
        // it could be drawn with the points that came later
        const seen = ontoPlane(by, o, p, pointReach(by, o));
        const label = `round ${round}, ${p.x} ${p.y}`;
        expect(distance(toCanvas(toLocal(p)), seen), label).toBeLessThan(1e-3);
      }
    }
  });

  it("is as before on the page", () => {
    const points = [
      { x: 100, y: 500 },
      { x: 300, y: 500 },
      { x: 300, y: 100 },
    ];
    expect(drawnPath(one, "page", points, false, false)).toEqual({
      x: 200,
      y: 300,
      scale: 1,
      rotation: 0,
      plane: "page",
      shape: {
        kind: "spline",
        points: [
          { x: -100, y: 200, corner: true },
          { x: 100, y: 200, corner: true },
          { x: 100, y: -200, corner: true },
        ],
        closed: false,
        smoothness: 1,
      },
    });
  });

  it("is what a drawing on the page becomes when it is moved there", () => {
    const points = [
      { x: 100, y: 540 },
      { x: 390, y: 241 },
      { x: 330, y: 280 },
    ];
    for (const [by, plane] of surfaces) {
      for (const closed of [false, true]) {
        const there = drawnPath(by, plane, points, false, closed);
        const moved = drawnPath(by, "page", points, false, closed);
        moveToPlane(moved, plane, by);
        const expected = (there.shape as SplineShape).points;
        expect(moved).toMatchObject({ x: there.x, y: there.y, scale: 1 });
        (moved.shape as SplineShape).points.forEach((p, i) => {
          expect(distance(p, expected[i])).toBeLessThan(
            1e-6 * Math.hypot(p.x, p.y),
          );
        });
        // and it can go back to the page as it was
        moveToPlane(there, "page", by);
        seenPoints(by, there).forEach((p, i) => {
          expect(distance(p, points[i])).toBeLessThan(1e-6);
        });
        if (!closed) expect(thickness(by, there)).toBeCloseTo(1, 6);
        // and be put there again
        moveToPlane(there, plane, by);
        seenPoints(by, there).forEach((p, i) => {
          expect(distance(p, points[i])).toBeLessThan(1e-3);
        });
      }
    }
  });

  it("starts beside the vanishing point of a wall, not in it", () => {
    for (const [plane, x] of [
      ["left", -200],
      ["right", 1000],
    ] as const) {
      const end = { x: 400, y: 400 };
      const inward = x < 400 ? 1 : -1;
      for (const off of [0, 0.5, -0.5, 3, -7]) {
        const from = { x: x + off, y: 240 };
        const start = startOn(two, plane, from, end, 8);
        const isInside = off * inward > 1;
        expect(start.x).toBeCloseTo(isInside ? x + off : x + inward * 1.2, 6);
        const o = shapeOnPlane(two, "line", plane, from, end, false, 8);
        const pose = poseOf(two, { ...o, plane, rotation: 0 });
        if (o.shape.kind !== "path") throw new Error();
        const [[{ start: a, segments }]] = o.shape.pieces;
        expect(distance(pose.toCanvas(a), start)).toBeLessThan(1e-3);
        expect(distance(pose.toCanvas(segments[0].to), end)).toBeLessThan(1e-3);
        const path = drawnPath(two, plane, [start, end], false, false);
        expect(path.plane).toBe(plane);
      }
      // a text that is put there can be seen, on the wall and not past its end
      const at = clearOfEdge(two, plane, { x, y: 240 });
      expect(at.x).toBe(x + inward * 30);
    }
  });

  it("draws lines and paths as thick as on the page", () => {
    const from = { x: 100, y: 540 }; // 300 below the horizon
    const to = { x: 350, y: 290 }; // 50 below it, so 6 times as far off
    const side = { x: 600, y: 540 };
    const shape = drawnPath(one, "floor", [from, to, side], false, true);
    const { scaleAt, toLocal } = poseOf(one, shape);
    const sizes = [from, to, side].map((p) => scaleAt(toLocal(p)));
    // the middle of the drawing is 175 below the horizon
    expect(sizes[0]).toBeCloseTo(300 / 175);
    expect(sizes[1]).toBeCloseTo(50 / 175);
    expect(thickness(one, shape)).toBeCloseTo(1, 6);
    // closed or not
    const spline = shape.shape as SplineShape;
    const opened = { ...shape, shape: { ...spline, closed: false } };
    expect(thickness(one, opened)).toBeCloseTo(1, 6);
    const line = shapeOnPlane(one, "line", "floor", from, to, false, 8);
    expect(line.shape.kind).toBe("path");
    const placed = { ...line, plane: "floor" as const, rotation: 0 };
    expect(thickness(one, placed)).toBeCloseTo(1, 6);
    const pose = poseOf(one, placed);
    if (line.shape.kind !== "path") throw new Error();
    const [[{ start, segments }]] = line.shape.pieces;
    expect(distance(pose.toCanvas(start), from)).toBeLessThan(1e-6);
    expect(distance(pose.toCanvas(segments[0].to), to)).toBeLessThan(1e-6);
    // across the horizon it ends below the pointer
    const over = shapeOnPlane(
      one,
      "line",
      "floor",
      from,
      { x: 500, y: 9 },
      false,
      8,
    );
    if (over.shape.kind !== "path") throw new Error();
    const last = over.shape.pieces[0][0].segments[0].to;
    const ends = poseOf(one, { ...placed, ...over }).toCanvas(last);
    expect(distance(ends, { x: 500, y: 241 })).toBeLessThan(1e-3);
    // all the way to the vanishing point it is still as thick
    const end = afterOthers(one, "floor", [from], { x: 400, y: 200 }, from);
    const long = shapeOnPlane(one, "line", "floor", from, end, false, 8);
    expect(thickness(one, { ...placed, ...long })).toBeCloseTo(1, 6);
    // one end that is pulled towards the viewer, 9 times as near, hardly counts
    const curve = drawnPath(
      one,
      "floor",
      [to, { x: 380, y: 262 }],
      true,
      false,
    );
    const pulled = structuredClone(curve);
    const nearer = poseOf(one, curve).toLocal({ x: 90, y: 560 });
    Object.assign((pulled.shape as SplineShape).points[0], nearer);
    expect(thickness(one, pulled)).toBeGreaterThanOrEqual(1);
    expect(thickness(one, pulled)).toBeLessThan(1.2);
    // the walls that are pulled up from it are outlined as thick
    const modifiers = [
      {
        id: "m",
        type: "extrude",
        name: "Extrude",
        enabled: true,
        expanded: true,
        params: { depth: 50 },
      },
    ];
    const walls = drawnGeometry({ ...placed, ...long, modifiers }, one);
    expect(walls.length).toBeGreaterThan(0);
    for (const [sub] of walls) expect(sub.strokeScale).toBeCloseTo(1, 6);
    // and copies that are further away are thinner
    const copies = drawnGeometry(
      {
        ...drawnPath(one, "floor", [from, side], false, false),
        modifiers: [
          {
            id: "a",
            type: "array",
            name: "Array",
            enabled: true,
            expanded: true,
            params: {
              ...getModifier("array")!.defaults(bounds([])),
              relativeX: 0,
              offsetY: -800,
            },
          },
        ],
      },
      one,
    ).map(([sub]) => sub.strokeScale!);
    expect(copies[0]).toBeCloseTo(1, 6);
    expect(copies[1]).toBeCloseTo(1 / 2, 6);
    expect(copies[2]).toBeCloseTo(1 / 3, 6);
  });

  it("outlines a shape as thick as halfway into it", () => {
    const from = { x: 100, y: 540 }; // 300 below the horizon
    const sizeOf = (shape: Shape, o: Placement) =>
      thickness(one, { ...o, shape });
    for (const tool of ["rect", "ellipse", "polygon"] as const) {
      for (const y of [500, 290, 250, 241]) {
        const to = { x: 350, y };
        const o = shapeOnPlane(one, tool, "floor", from, to, false, 8, true);
        const placed = { ...o, plane: "floor" as const, rotation: 0 };
        const far =
          (bounds(drawnGeometry({ ...placed, modifiers: [] }, one)).minY +
            placed.y -
            240) /
          300;
        const near =
          (bounds(drawnGeometry({ ...placed, modifiers: [] }, one)).maxY +
            placed.y -
            240) /
          300;
        // the nearest part has the size it has on the page
        const halfway = (near + far) / 2;
        expect(sizeOf(o.shape, placed), `${tool} ${y}`).toBeCloseTo(halfway, 1);
      }
    }
    const o = shapeOnPlane(
      one,
      "rect",
      "floor",
      from,
      { x: 350, y: 260 },
      false,
      8,
      true,
    );
    const placed = { ...o, plane: "floor" as const, rotation: 0 };
    const box = o.shape as Extract<Shape, { kind: "rect" }>;
    expect(sizeOf(box, placed)).toBeCloseTo((1 + 20 / 300) / 2, 6);
    // it is the same after Apply
    const path: Shape = { kind: "path", pieces: shapeToGeometry(box) };
    expect(sizeOf(path, placed)).toBeCloseTo(sizeOf(box, placed), 9);
    // one end that comes very close doesn't make it thicker than on the page
    const { toLocal } = poseOf(one, placed);
    const closer = toLocal({ x: 100, y: 1500 }).y - box.y;
    const long = { ...box, height: closer };
    expect(sizeOf(long, placed)).toBe(1);
    // unless most of it is that near
    const near = { ...box, x: -50, y: -1, width: 100, height: 2 };
    const close = { ...placed, x: 400, y: 1140, scale: 3 };
    expect(sizeOf(near, close)).toBeCloseTo(3, 1);
    // and it is as thick as it says when it faces the viewer
    const flat = { ...placed, plane: "page" as const, scale: 1 };
    expect(sizeOf(long, flat)).toBe(1);
    expect(sizeOf(long, { ...flat, scale: 0.5 })).toBe(0.5);
    // copies that are nearer are thicker, others thinner
    const copies = [-800, 300].map(
      (offsetY) =>
        drawnGeometry(
          {
            ...placed,
            x: 400,
            y: 540,
            scale: 1,
            shape: { ...box, x: -50, y: -1, width: 100, height: 2 },
            modifiers: [
              {
                id: "a",
                type: "array",
                name: "Array",
                enabled: true,
                expanded: true,
                params: {
                  ...getModifier("array")!.defaults(bounds([])),
                  relativeX: 0,
                  offsetY,
                  count: 2,
                },
              },
            ],
          },
          one,
        )[1][0].strokeScale!,
    );
    expect(copies[0]).toBeCloseTo(1 / 2, 2);
    expect(copies[1]).toBeCloseTo(8 / 5, 2);
  });

  it("keeps the outlines of what passes the viewer", () => {
    const item = (type: string, params: object) => ({
      id: type,
      type,
      name: type,
      enabled: true,
      expanded: true,
      params: { ...getModifier(type)!.defaults(bounds([])), ...params },
    });
    const scales = (o: Placement & { shape: Shape }, modifiers: object[]) =>
      drawnGeometry({ ...o, modifiers } as SceneObject, one).map(
        ([sub]) => sub.strokeScale!,
      );
    const from = { x: 300, y: 590 };
    for (const tool of ["rect", "line"] as const) {
      // a road that is slid towards the viewer, until its origin is behind them
      const to = { x: 500, y: 270 };
      const o = shapeOnPlane(one, tool, "floor", from, to, false, 8, true);
      const road = { ...o, plane: "floor" as const, rotation: 0 };
      let last = thickness(one, road);
      for (const y of [280, 300, 340, 360, 380, 400]) {
        const moved = { ...road, ...drag(one, road, to, { x: 500, y }) };
        const now = thickness(one, moved);
        expect(now, `${tool} ${y}`).toBeGreaterThanOrEqual(last - 1e-9);
        expect(now, `${tool} ${y}`).toBeLessThanOrEqual(1.0001);
        last = now;
      }
      const scale = drag(one, road, to, { x: 500, y: 400 }).scale;
      expect(scale).toBeGreaterThan(20);
      // copies behind a tile that does don't get thinner, but thicker
      const end = { x: 500, y: 350 };
      const t = shapeOnPlane(one, tool, "floor", from, end, false, 8, true);
      const tile = { ...t, plane: "floor" as const, rotation: 0 };
      const row = [item("array", { count: 4, relativeX: 0, relativeY: -1.1 })];
      const before = scales(tile, row);
      const nearer = { ...tile, ...drag(one, tile, end, { x: 500, y: 390 }) };
      const after = scales(nearer, row);
      expect(after.length).toBe(before.length);
      for (let i = 1; i < 4; i++) expect(after[i]).toBeGreaterThan(before[i]);
      // a copy that is partly behind the viewer isn't very thick
      const twice = [
        item("array", { count: 2, relativeX: 0, relativeY: 1.02 }),
      ];
      for (const scale of scales(tile, twice)) expect(scale).toBeLessThan(3);
    }
  });

  it("stays below the horizon, and on its own side of the room", () => {
    const from = { x: 100, y: 540 };
    const over = { x: 500, y: 100 };
    const close = afterOthers(one, "floor", [from], over);
    expect(close.x).toBe(500);
    expect(close.y).toBeCloseTo(241);
    // on the way there it stays on the line
    const ahead = afterOthers(one, "floor", [from], over, from);
    expect(ahead.y).toBeCloseTo(241);
    expect(cross(sub(ahead, from), sub(over, from))).toBeCloseTo(0, 6);
    // a point at the horizon can still go sideways along it
    const along = afterOthers(one, "floor", [from, close], over, close);
    expect(distance(along, close)).toBeLessThan(1e-6);
    const right = { x: 700, y: 90 };
    const sideways = afterOthers(one, "floor", [from, close], right, close);
    expect(sideways.x).toBeCloseTo(700);
    expect(sideways.y).toBeCloseTo(241);
    // what is on it stays exactly where it is
    const p = { x: 512.3, y: 241.7 };
    expect(afterOthers(one, "floor", [from], p)).toBe(p);
    expect(afterOthers(one, "page", [from], over)).toBe(over);
    // the other kinds
    const ceiling = afterOthers(one, "floor", [{ x: 100, y: 40 }], from);
    expect(ceiling.y).toBeCloseTo(239);
    // from very near it is a bit further below, or it would be endlessly far
    const near = afterOthers(one, "floor", [{ x: 100, y: 1740 }], over);
    expect(near.y).toBeCloseTo(243);
    // whichever of the points is the near one
    const both = [
      { x: 100, y: 250 },
      { x: 100, y: 1740 },
    ];
    expect(afterOthers(one, "floor", both, over).y).toBeCloseTo(243);
    const first = afterOthers(one, "floor", [{ x: 100, y: 241 }], over);
    expect(first.y).toBeCloseTo(241);
    const wall = afterOthers(one, "side", [{ x: 700, y: 40 }], from);
    expect(wall.x).toBeCloseTo(401);
    expect(wall.y).toBe(540);
    const left = afterOthers(two, "left", [{ x: 400, y: 40 }], {
      x: -900,
      y: 9,
    });
    expect(left.x).toBeCloseTo(-200 + 600 / 500);
    const wide = afterOthers(two, "right", [{ x: 800, y: 40 }], {
      x: 1900,
      y: 9,
    });
    expect(wide.x).toBeCloseTo(999);
  });

  it("starts on the side of the horizon that the next point is on", () => {
    const at = (y: number) => ({ x: 300, y });
    const start = (a: number, b: number, tolerance = 8) =>
      startOn(one, "floor", at(a), at(b), tolerance).y;
    expect(start(237, 400)).toBe(241);
    expect(start(243, 100)).toBe(239);
    expect(start(243, 400)).toBe(243);
    expect(start(240, 1240)).toBe(242);
    // too far off to be meant for the other side
    expect(start(200, 400)).toBe(200);
    expect(startOn(one, "page", at(240), at(9), 8)).toEqual(at(240));
  });

  it("stays on the page when the points are on both sides", () => {
    const points = [
      { x: 100, y: 500 },
      { x: 600, y: 480 },
    ];
    expect(drawnPath(one, "floor", points, false, false).plane).toBe("floor");
    const flat = drawnPath(one, "side", points, false, false);
    expect(flat).toMatchObject({ plane: "page", x: 350, y: 490, scale: 1 });
    // facing the viewer there are no left and right walls
    const front = drawnPath(one, "left", points, false, false);
    expect(front).toMatchObject({ x: 350, y: 490, scale: 1 });
  });

  it("only has the directions of the plane as guides", () => {
    const from = [{ x: 100, y: 540 }];
    const guides = (by: Perspective, plane: Plane | undefined, p: Vec) =>
      snapToPerspective(by, p, { from, tolerance: 8, plane })?.point;
    const up = { x: 103, y: 300 };
    const level = { x: 300, y: 543 };
    const onWay = (end: Vec) => lerp(from[0], end, 0.5);
    const [vanishing, left, right] = [
      { x: 400, y: 240 },
      { x: -200, y: 240 },
      { x: 1000, y: 240 },
    ];
    const cases: [Perspective, Plane | undefined, Vec[], Vec[]][] = [
      [one, undefined, [up, level, onWay(vanishing)], []],
      [one, "page", [up, level, onWay(vanishing)], []],
      [one, "floor", [level, onWay(vanishing)], [up]],
      [one, "side", [up, onWay(vanishing)], [level]],
      [two, "page", [up, onWay(left), onWay(right)], [level]],
      [two, "left", [up, onWay(left)], [level, onWay(right)]],
      [two, "right", [up, onWay(right)], [level, onWay(left)]],
      [two, "floor", [onWay(left), onWay(right)], [up, level]],
    ];
    for (const [by, plane, on, off] of cases) {
      const label = `${by.points} ${plane}`;
      for (const p of on) expect(guides(by, plane, p), label).toBeDefined();
      for (const p of off) expect(guides(by, plane, p), label).toBeUndefined();
    }
  });
});

describe("the selection", () => {
  const store = useStore.getState;
  const names = () =>
    store().selectedIds.map(
      (id) => store().doc.objects.find((o) => o.id === id)?.name,
    );
  const idOf = (name: string) =>
    store().doc.objects.find((o) => o.name === name)!.id;
  const load = () =>
    store().loadDocument(
      parseDoc({
        objects: ["a", "b", "c"].map((name, i) => ({
          name,
          shape: rect,
          x: 100 * i,
          y: 50,
        })),
      })!,
    );

  it("holds one or more objects that exist", () => {
    load();
    expect(store().selectedIds).toEqual([]);
    store().select([idOf("b")]);
    expect(onlySelected(store())?.name).toBe("b");
    store().selectPoint(0);
    // the same object again keeps its point, others don't
    store().select([idOf("b")]);
    expect(store().selectedPoint).toBe(0);
    store().select([idOf("b"), idOf("a"), "gone"]);
    expect(names()).toEqual(["b", "a"]);
    expect(store().selectedPoint).toBe(null);
    expect(onlySelected(store())).toBe(undefined);
    store().selectPoint(1);
    load();
    expect(store().selectedIds).toEqual([]);
    expect(store().selectedPoint).toBe(null);
  });

  it("is deleted, brought back and duplicated as one", () => {
    load();
    store().select([idOf("b"), idOf("a")]);
    store().removeObjects(store().selectedIds);
    expect(store().doc.objects.map((o) => o.name)).toEqual(["c"]);
    expect(store().selectedIds).toEqual([]);
    store().undo();
    store().select([idOf("b"), idOf("a")]);
    store().duplicateObjects(store().selectedIds);
    // in front of the originals and in the same order
    expect(store().doc.objects.map(({ name, x, y }) => [name, x, y])).toEqual([
      ["a", 0, 50],
      ["b", 100, 50],
      ["a copy", 20, 70],
      ["b copy", 120, 70],
      ["c", 200, 50],
    ]);
    expect(names()).toEqual(["a copy", "b copy"]);
    store().undo();
    expect(store().doc.objects).toHaveLength(3);
    expect(store().selectedIds).toEqual([]);
  });

  it("moves without the hidden ones, in one step to undo", () => {
    load();
    store().updateObject(idOf("b"), (o) => void (o.visible = false));
    const before = store().doc;
    store().select(before.objects.map((o) => o.id));
    for (const by of [5, 10])
      store().placeSelected(
        (perspective, objects) =>
          moveTogether(perspective, objects, objects[0], {
            x: by,
            y: 50,
            scale: 1,
          }),
        "drag:test",
      );
    expect(store().doc.objects.map((o) => o.x)).toEqual([10, 100, 210]);
    store().undo();
    expect(store().doc).toBe(before);
    // nor does it hold up the copies
    store().select(before.objects.map((o) => o.id));
    store().change((doc) => {
      Object.assign(doc.objects[1], {
        plane: "floor",
        y: doc.perspective.y - 9,
      });
    });
    store().duplicateObjects(store().selectedIds);
    expect(
      store()
        .doc.objects.slice(3)
        .map((o) => o.x),
    ).toEqual([20, expect.any(Number), 220]);
    // a hidden one on its own can still be moved with the arrow keys
    const { objects } = before;
    expect(toMove(objects, [idOf("b")])).toEqual([objects[1]]);
  });
});

describe("the view", () => {
  const store = useStore.getState;
  const seen = () => {
    const { view, viewport } = store();
    return {
      zoom: view.zoom,
      middle: {
        x: view.x + viewport.width / 2 / view.zoom,
        y: view.y + viewport.height / 2 / view.zoom,
      },
    };
  };

  beforeEach(() => {
    store().loadDocument({ ...emptyDoc(), width: 800, height: 600 });
    store().setViewport(896, 696);
    store().fitView();
  });

  it("goes on showing the whole artboard when the canvas changes size", () => {
    expect(seen()).toEqual({ zoom: 1, middle: { x: 400, y: 300 } });
    store().setViewport(432, 800);
    // there is less room around it on a small canvas
    expect(seen()).toEqual({ zoom: 0.5, middle: { x: 400, y: 300 } });
    store().setViewport(896, 696);
    expect(seen()).toEqual({ zoom: 1, middle: { x: 400, y: 300 } });
  });

  it("keeps the vanishing points in sight as well, if they were", () => {
    store().change((d) => {
      d.perspective = { ...d.perspective, points: 2, left: -400, right: 1200 };
    });
    store().fitView(true);
    store().setViewport(448, 696);
    expect(seen().zoom).toBeCloseTo((448 - 32) / 1600, 9);
    expect(seen().middle.x).toBeCloseTo(400, 9);
  });

  it("otherwise keeps what is in the middle there, as large as it was", () => {
    store().setView({ x: 100, y: 50, zoom: 2 });
    const { middle } = seen();
    store().setViewport(390, 300);
    expect(seen().zoom).toBe(2);
    expect(seen().middle.x).toBeCloseTo(middle.x, 9);
    expect(seen().middle.y).toBeCloseTo(middle.y, 9);
  });

  it("keeps what is selected in sight when the panel takes its place", () => {
    store().loadDocument(
      parseDoc({ objects: [{ shape: rect, x: 380, y: 560 }] })!,
    );
    store().setView({ x: 0, y: 0, zoom: 1 });
    store().setViewport(800, 700);
    store().setView({ x: 0, y: 0, zoom: 1 });
    const shrink = () => {
      store().setViewport(800, 300);
      return store().view;
    };
    // with nothing selected the middle stays there
    expect(shrink()).toEqual({ x: 0, y: 200, zoom: 1 });
    store().setViewport(800, 700);
    store().setView({ x: 0, y: 0, zoom: 1 });
    store().select([store().doc.objects[0].id]);
    const [o] = store().doc.objects;
    const box = seenBox(store().doc.perspective)(o);
    expect(box.maxY).toBeLessThan(700);
    expect(shrink()).toEqual({ x: 0, y: box.maxY + 16 - 300, zoom: 1 });
    // of something that sticks out only the part that was seen stays there
    store().setViewport(800, 700);
    store().setView({ x: 385, y: 0, zoom: 1 });
    expect(shrink()).toEqual({ x: 369, y: box.maxY + 16 - 300, zoom: 1 });
    // what was out of sight is not looked for
    store().setViewport(800, 700);
    store().setView({ x: 0, y: -2000, zoom: 1 });
    expect(shrink()).toEqual({ x: 0, y: -1800, zoom: 1 });
  });

  it("stops adding to the selection with another tool", () => {
    store().setPicksMore(true);
    store().setTool("rect");
    expect(store().picksMore).toBe(false);
  });
});

describe("number fields", () => {
  it("work out what is typed", () => {
    const values: [string, number][] = [
      ["12", 12],
      [" -3.5 ", -3.5],
      ["1,5", 1.5],
      [".5", 0.5],
      ["1e3", 1000],
      ["100+20*2", 140],
      ["(100 + 20) / 3", 40],
      ["10-4-3", 3],
      ["24/4/2", 3],
      ["2^3^2", 512],
      ["2**3", 8],
      ["1.2×2", 2.4],
      ["-2^2", -4],
      ["2*-3", -6],
      ["4^-1", 0.25],
      ["2*pi", 2 * Math.PI],
      ["--2", 2],
    ];
    for (const [text, value] of values)
      expect(evaluate(text), text).toBeCloseTo(value, 12);
  });

  it("refuse what makes no sense", () => {
    for (const text of [
      ..."+ ( ) . x -".split(" "),
      "",
      "  ",
      "1/0",
      "0/0",
      "(1+2",
      "1+2)",
      "1 2",
      "1.2.3",
      "2pi",
      "1+",
      "*2",
      "()",
      "12abc",
      "alert(1)",
      "Infinity",
    ])
      expect(evaluate(text), text).toBe(null);
  });

  it("make one step to undo, or none when cancelled", () => {
    const store = useStore.getState;
    store().loadDocument(parseDoc({ objects: [{ shape: rect, x: 1 }] })!);
    const before = store().doc;
    const { id } = before.objects[0];
    const steps = store().past.length;
    const setX = (x: number) =>
      store().updateObject(id, (o) => void (o.x = x), "x");
    const x = () => store().doc.objects[0].x;
    vi.useFakeTimers();
    try {
      setX(2);
      store().startHold();
      setX(3);
      // longer than edits are put together otherwise
      vi.advanceTimersByTime(60000);
      setX(4);
      store().endHold(true);
      setX(5);
      expect(store().past).toHaveLength(steps + 3);
      store().undo();
      expect(x()).toBe(4);
      store().undo();
      expect(x()).toBe(2);

      const { doc, past, future } = store();
      store().startHold();
      setX(6);
      setX(7);
      store().endHold(false);
      expect(store()).toMatchObject({ doc, past, future });
      store().redo();
      expect(x()).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("sides of extruded shapes", () => {
  const persp: Perspective = {
    ...defaultPerspective(800, 600),
    enabled: true,
    x: 400,
    y: 240,
    left: -200,
    right: 1000,
    distance: 700,
  };
  const RED = "#ff0000";
  const load = (o: object, perspective: object = {}) =>
    parseDoc({
      perspective: { ...persp, ...perspective },
      objects: [{ shape: rect, x: 100, y: 50, ...o }],
    })!;
  const extrude = (sides: Sides = {}, params = {}) =>
    mod("extrude", { depth: 300, sides, ...params });
  const sidesOf = (o: SceneObject) => o.modifiers[0].params.sides as Sides;
  const drawn = (o: object, perspective: object = {}) => {
    const doc = load(o, perspective);
    return drawnGeometry(doc.objects[0], doc.perspective);
  };
  const spline = (corners: string, closed = false) => ({
    kind: "spline",
    // around a circle; "c" is a corner, "s" a smooth point
    points: [...corners].map((c, i) => ({
      x: Math.cos((i / corners.length) * Math.PI * 2) * 60,
      y: Math.sin((i / corners.length) * Math.PI * 2) * 60,
      corner: c === "c",
    })),
    closed,
    smoothness: 1,
  });

  it("hides and colours single sides", () => {
    // below and to the right of the box: its bottom, right side and front show
    const fills = (sides: Sides, params = {}) =>
      drawn({ modifiers: [extrude(sides, params)] }).map(
        ([s]) => s.side?.fill ?? (s.side ? "side" : "flat"),
      );
    expect(fills({})).toEqual(["side", "side", "flat"]);
    expect(fills({ 1: { fill: RED } }).sort()).toEqual([RED, "flat", "side"]);
    // through the hole the two inner sides and the back can be seen
    expect(fills({ 1: { hidden: true } })).toHaveLength(5);
    // a back that nobody sees makes no hole
    expect(fills({ back: { hidden: true } })).toHaveLength(3);
    // and neither does a side that the shape doesn't have
    expect(fills({ 7: { hidden: true } })).toHaveLength(3);
    // an open one: four sides and the back
    const open = { open: true };
    expect(fills({}, open)).toHaveLength(5);
    expect(fills({ 3: { hidden: true } }, open)).toHaveLength(4);
    expect(fills({ back: { hidden: true } }, open)).not.toContain("flat");
    expect(fills({ back: { fill: RED } }, open)).toContain(RED);
  });

  it("paints a side in its own colour, with the same shading", () => {
    const modifiers = [extrude({ 1: { fill: RED }, back: { fill: RED } })];
    const paints = (fill: string | null, params = {}) => {
      modifiers[0].params = { ...modifiers[0].params, ...params };
      const doc = load({ modifiers, style: { fill, stroke: "#000000" } });
      return exportSvg(doc).match(/<path [^>]*>/g)!;
    };
    const [side] = drawn({ modifiers })
      .map(([s]) => s.side)
      .filter((s) => s?.fill);
    const red = `fill="${shadeColor(RED, side!)}"`;
    expect(red).not.toContain(RED);
    expect(paints("#38bdf8").filter((p) => p.includes(red))).toHaveLength(1);
    // also when the shape has no fill, and the back without any shading
    const open = paints(null, { open: true });
    expect(open.filter((p) => p.includes(red))).toHaveLength(1);
    expect(open.filter((p) => p.includes(RED))).toHaveLength(1);
    expect(open.filter((p) => p.includes("fill="))).toHaveLength(2);
  });

  it("leaves no lines where a side of an open line is missing", () => {
    const widths = (sides: Sides, params = {}, fill: string | null = null) => {
      const modifiers = [extrude(sides, params)];
      const o = load({ shape: spline("cccc"), modifiers }).objects[0];
      const style = { fill, stroke: "#000000", strokeWidth: 2 };
      return drawnGeometry(o, persp).map(
        (piece) => piecePaint(piece, style).strokeWidth ?? 2,
      );
    };
    const lines = (all: number[]) => all.filter((width) => width > 0).length;
    // three sheets, and the line itself
    expect(lines(widths({}))).toBe(4);
    expect(lines(widths({ 1: { hidden: true } }))).toBe(2);
    expect(lines(widths({ 1: { hidden: true } }, { open: true }))).toBe(2);
    // around a fill they belong there: the front and the back, or the back
    expect(lines(widths({ 1: { hidden: true } }, {}, RED))).toBe(4);
    expect(lines(widths({ 1: { hidden: true } }, { open: true }, RED))).toBe(3);
    const back = { 1: { hidden: true }, back: { fill: RED } };
    expect(lines(widths(back, { open: true }))).toBe(3);
  });

  it("keeps the sides of a polygon that becomes a star", () => {
    const at = (inset: number) => {
      const shape = { kind: "polygon", cx: 0, cy: 0, rx: 50, ry: 50, sides: 5 };
      const [[sub]] = shapeToGeometry({ ...shape, inset } as Shape);
      // where each edge ends, and with it the corner that comes after
      const ends = [...sub.segments.map((s) => s.to), sub.start];
      return new Map(sub.edges!.map((edge, i) => [edge, ends[i]]));
    };
    const [star, plain] = [at(0.3), at(0)];
    expect(star.size).toBe(10);
    expect(plain.size).toBe(5);
    for (const [edge, end] of plain)
      expect(distance(star.get(edge)!, end)).toBeLessThan(1e-9);
  });

  it("shows what is behind a missing side", () => {
    // each side has its own colour, and what is seen at a spot is worked out by
    // following the view line there
    let seed = 7;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    const keys = ["0", "1", "2", "3", "back"];
    const colours = keys.map((_, i) => `#00000${i + 1}`);
    let compared = 0;
    let holes = 0;
    for (let round = 0; round < 400; round++) {
      const points = rnd(0, 1) < 0.5 ? 1 : 2;
      const [plane] = (
        points === 1 ? ["page", "floor", "side"] : ["left", "right", "floor"]
      ).slice(Math.floor(rnd(0, 3)));
      const [w, h, depth] = [rnd(40, 200), rnd(40, 200), rnd(20, 400)];
      const open = rnd(0, 1) < 0.4;
      const hidden = keys.map(() => rnd(0, 1) < 0.35);
      const sides = Object.fromEntries(
        keys.map((key, i) => [key, { fill: colours[i], hidden: hidden[i] }]),
      );
      const doc = load(
        {
          x: rnd(50, 750),
          y: rnd(20, 580),
          rotation: rnd(0, 360),
          scale: rnd(0.4, 1.2),
          plane,
          shape: { ...rect, x: -w / 2, y: -h / 2, width: w, height: h },
          modifiers: [extrude(sides, { depth, open })],
        },
        { points },
      );
      const [o] = doc.objects;
      const at = sceneFor(doc.perspective, o);
      const eye = [at.vanishing.x, at.vanishing.y, -at.distance];
      const box = [
        [-w / 2, w / 2],
        [-h / 2, h / 2],
        [0, depth],
      ];
      // which end is the front depends on where the viewer is
      const isFrontNear = at.distance > 0;
      const faces: { axis: number; value: number; seen: string | null }[] = [
        { axis: 1, value: -h / 2, seen: hidden[0] ? null : colours[0] },
        { axis: 0, value: w / 2, seen: hidden[1] ? null : colours[1] },
        { axis: 1, value: h / 2, seen: hidden[2] ? null : colours[2] },
        { axis: 0, value: -w / 2, seen: hidden[3] ? null : colours[3] },
        {
          axis: 2,
          value: isFrontNear ? depth : 0,
          seen: hidden[4] ? null : colours[4],
        },
        {
          axis: 2,
          value: isFrontNear ? 0 : depth,
          seen: open ? null : "front",
        },
      ];
      const expected = (q: Vec) => {
        const p = at.view
          ? lift(invertProjective(at.view.flat), q)
          : { ...q, w: 1 };
        const dir = [p.x - eye[0] * p.w, p.y - eye[1] * p.w, at.distance * p.w];
        let nearest = Infinity;
        let seen = "nothing";
        for (const face of faces) {
          const t = (face.value - eye[face.axis]) / dir[face.axis];
          const isOn = box.every(
            ([lo, hi], axis) =>
              axis === face.axis ||
              (eye[axis] + dir[axis] * t >= lo &&
                eye[axis] + dir[axis] * t <= hi),
          );
          if (!face.seen || t <= 0 || !isOn || t >= nearest) continue;
          nearest = t;
          seen = face.seen;
        }
        return seen;
      };
      const pieces = drawnGeometry(o, doc.perspective);
      if (pieces.length === 0) continue;
      const area = bounds(pieces);
      // next to the viewer things are cut off, and huge
      if (bboxWidth(area) > 3000 || bboxHeight(area) > 3000) continue;
      const covers = ([{ start, segments }]: Piece, q: Vec) => {
        const corners = [start, ...segments.map((s) => s.to)];
        return corners.reduce((is, a, i) => {
          const b = corners[(i + 1) % corners.length];
          if (a.y > q.y === b.y > q.y) return is;
          const x = a.x + ((q.y - a.y) / (b.y - a.y)) * (b.x - a.x);
          return x > q.x ? !is : is;
        }, false);
      };
      for (let i = 0; i < 25; i++) {
        const q = {
          x: rnd(area.minX, area.maxX),
          y: rnd(area.minY, area.maxY),
        };
        const seen = expected(q);
        const isNearEdge = [-0.3, 0.3].some(
          (d) =>
            expected({ x: q.x + d, y: q.y }) !== seen ||
            expected({ x: q.x, y: q.y + d }) !== seen,
        );
        if (isNearEdge) continue;
        const top = pieces.filter((piece) => covers(piece, q)).at(-1);
        const found = top ? (top[0].side?.fill ?? "front") : "nothing";
        expect(found, `round ${round}, ${plane}, ${points} points`).toBe(seen);
        compared++;
        if (hidden.slice(0, 4).includes(true) && seen !== "nothing") holes++;
      }
    }
    expect(compared).toBeGreaterThan(5000);
    expect(holes).toBeGreaterThan(2000);
  });

  it("keeps the edges apart through every modifier", () => {
    const shapes = [
      rect,
      { ...rect, radius: 10 },
      { kind: "polygon", cx: 0, cy: 0, rx: 50, ry: 50, sides: 5, inset: 0.3 },
      spline("ccsc", true),
      spline("cscc"),
    ] as Shape[];
    for (const shape of shapes)
      for (const def of MODIFIERS)
        for (const smooth of [true, false]) {
          const params = {
            ...def.defaults(bounds(shapeToGeometry(shape))),
            ...("smooth" in def.defaults(bounds([])) && { smooth }),
          };
          const [[sub]] = evaluateStack(shape, [mod(def.type, params)]);
          const about = `${shape.kind}, ${def.type}`;
          expect(sub.edges!.length, about).toBe(explicitSegments(sub).length);
          // all edges there were, in the same order
          const before = shapeToGeometry(shape)[0][0].edges!;
          const after = sub.edges!.filter((e) => before.includes(e));
          expect(
            after.filter((e, i) => e !== after[i - 1]),
            about,
          ).toEqual(before);
        }
  });

  it("knows a side after its corners are rounded or its outline is bent", () => {
    // a red bottom side, seen from below
    const seen = (modifiers: ModifierInstance[]) =>
      drawn({ modifiers, y: -300 }).filter(([s]) => s.side?.fill === RED);
    const red = extrude({ 2: { fill: RED } });
    const at = ([piece]: Geometry) => bounds([piece]);
    expect(seen([red])).toHaveLength(1);
    const plain = at(seen([red]));
    for (const [type, params] of [
      ["wave", { amplitude: 3, wavelength: 30 }],
      ["roughen", { amount: 2 }],
      ["roundCorners", { radius: 5 }],
    ] as const)
      for (const stack of [
        [mod(type, params), red],
        [red, mod(type, params)],
      ]) {
        const found = seen(stack);
        expect(found.length, type).toBeGreaterThan(0);
        const box = bounds(found);
        // the same strip, give or take
        for (const key of ["minX", "maxX", "minY", "maxY"] as const)
          expect(Math.abs(box[key] - plain[key]), type).toBeLessThan(8);
      }
    // the corner between the bottom and the left side is one of its own
    const [[round]] = evaluateStack(rect, [mod("roundCorners")]);
    expect(round.edges).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(shapeToGeometry({ ...rect, radius: 5 })[0][0].edges).toEqual(
      round.edges,
    );
    // text and ellipses have one side all round
    const all = extrude({ 0: { fill: RED } });
    const circle = { kind: "ellipse", cx: 0, cy: 0, rx: 40, ry: 40 };
    for (const shape of [circle, newText()])
      expect(
        drawn({ shape, modifiers: [all, mod("roundCorners")] })
          .filter(([s]) => s.side)
          .every(([s]) => s.side!.fill === RED),
        shape.kind,
      ).toBe(true);
  });

  it("changes what the copies have too, and lasts through Apply and a save", () => {
    const sides = { 2: { fill: RED }, 3: { hidden: true } };
    const row = mod("array", { count: 3, relativeX: 1.5 });
    const o = load({ modifiers: [extrude(sides, { open: true }), row] })
      .objects[0];
    const count = (o: SceneObject) => {
      const pieces = drawnGeometry(o, persp);
      return [
        pieces.length,
        pieces.filter(([s]) => s.side?.fill === RED).length,
      ];
    };
    expect(count(o)).toEqual([12, 3]);
    const pieces = evaluateStack(o.shape, o.modifiers);
    const baked = load({ shape: { kind: "path", pieces } }).objects[0];
    expect(baked.shape).toEqual({ kind: "path", pieces });
    expect(count(baked)).toEqual([12, 3]);
    // more depth on top of that, with a look for another side
    baked.modifiers = [extrude({ 0: { fill: RED } })];
    expect(count(baked)[1]).toBeGreaterThanOrEqual(3);
    expect(
      evaluateStack(baked.shape, baked.modifiers)[0][0].depth!.sides,
    ).toEqual({ ...sides, 0: { fill: RED } });
  });

  it("numbers the edges of a drawing, and keeps the numbers on a floor", () => {
    // a file from before there were any
    const plain = ({ start, segments, closed }: Subpath) => ({
      start,
      segments,
      closed,
    });
    const curved = shapeToGeometry({ ...rect, radius: 20 })[0].map(plain);
    const closing = shapeToGeometry(rect)[0].map(plain);
    const edgesOf = (o: SceneObject) =>
      shapeToGeometry(o.shape).map(([{ edges, segments }]) => {
        expect(edges!.length).toBeGreaterThanOrEqual(segments.length);
        return edges!.filter((e, i) => e !== edges![i - 1]);
      });
    // each its own, also on the next piece
    const numbers = [
      [0, 1, 2, 3, 4, 5, 6, 7],
      [9, 10, 11, 12],
    ];
    const shape = { kind: "path", pieces: [curved, closing] };
    const drawing = load({ shape, x: 300, y: 420 }).objects[0];
    expect(edgesOf(drawing)).toEqual([[...numbers[0], 8], numbers[1]]);
    // there curves are cut in two, which must not shift the numbers
    moveToPlane(drawing, "floor", persp);
    const { segments } = (drawing.shape as { pieces: Piece[] }).pieces[0][0];
    expect(segments.length).toBeGreaterThan(8);
    expect(edgesOf(drawing)).toEqual([[...numbers[0], 8], numbers[1]]);
  });

  it("only cuts a smooth side where its look changes", () => {
    const walls = (sides: Sides) =>
      drawn({
        shape: spline("ssssssss"),
        modifiers: [extrude(sides)],
      }).filter(([s]) => s.side).length;
    const whole = walls({});
    expect(whole).toBeLessThan(4);
    const all = { fill: RED };
    const everywhere = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [i, { ...all }]),
    );
    expect(walls(everywhere)).toBe(whole);
    expect(walls({ 3: all })).toBeGreaterThan(whole);
  });

  it("keeps looks that go for all of an outline when it is baked", () => {
    const looks = { 0: { fill: RED } };
    const params = { open: true };
    const circle = { kind: "ellipse", cx: 0, cy: 0, rx: 40, ry: 40 };
    // up to and including the modifier with this index
    const applied = (shape: object, modifiers: object[], index: number) => {
      const doc = load({ shape, modifiers });
      const store = useStore.getState();
      store.loadDocument(doc);
      const [{ id, modifiers: stack }] = doc.objects;
      store.applyModifier(id, stack[index].id);
      return useStore.getState().doc.objects[0];
    };
    const red = (o: SceneObject) => {
      const sides = drawnGeometry(o, persp).filter(([s]) => s.side);
      expect(sides.length).toBeGreaterThan(0);
      return sides.every(([s]) => s.side!.fill === RED);
    };
    const row = mod("array", { count: 2 });
    for (const shape of [circle, newText()])
      for (const [stack, index] of [
        [[extrude(looks, params)], 0],
        [[row, extrude(looks, params)], 0],
        [[mod("roundCorners"), extrude(looks, params)], 0],
        [[extrude(looks, params), mod("roundCorners")], 0],
      ] as const)
        expect(red(applied(shape, [...stack], index))).toBe(true);
  });

  it("only loads sides that make sense", () => {
    const sides = {
      0: { fill: RED, hidden: "yes", more: 1 },
      1: { hidden: true },
      "2.5": { fill: RED },
      back: { fill: "url(#x)" },
      __proto__: { hidden: true },
      constructor: { hidden: true },
      "-1": { hidden: true },
      "3": null,
      "4": { fill: "red" },
    };
    const at = (v: unknown) =>
      sidesOf(load({ modifiers: [extrude(v as Sides)] }).objects[0]);
    expect(at(sides)).toEqual({
      0: { fill: RED },
      1: { hidden: true },
      "2.5": { fill: RED },
    });
    for (const v of [null, "x", 3, [[1]]]) expect(at(v)).toEqual({});
    // and a file from before there were any
    expect(
      sidesOf(load({ modifiers: [{ type: "extrude" }] }).objects[0]),
    ).toEqual({});
  });

  it("takes looks away again", () => {
    const red = withLook({}, ["1", "2"], { fill: RED });
    expect(red).toEqual({ 1: { fill: RED }, 2: { fill: RED } });
    const hidden = withLook(red, ["2", "3"], { hidden: true });
    expect(hidden[2]).toEqual({ fill: RED, hidden: true });
    expect(withLook(hidden, ["2", "3"], { hidden: false })).toEqual(red);
    expect(withLook(red, ["1", "2"], { fill: undefined })).toEqual({});
    // without a change it isn't an edit, so there is nothing to undo either
    expect(withLook(hidden, ["2", "3"], { hidden: true })).toBe(hidden);
    expect(withLook(red, ["7"], { hidden: false })).toBe(red);
  });

  it("takes a smooth curve for one side", () => {
    const at = (corners: string, key: string, closed = false) =>
      smoothSide(spline(corners, closed) as Shape, key).join();
    // edge 0 runs from point 0 to point 1
    expect(at("ccssc", "0")).toBe("0");
    for (const key of ["1", "2", "3"]) expect(at("ccssc", key)).toBe("1,2,3");
    expect(at("sssss", "2")).toBe("0,1,2,3");
    expect(at("sssss", "2", true)).toBe("0,1,2,3,4");
    // on past the first point of a closed one
    expect(at("sscsc", "4", true)).toBe("0,1,4");
    expect(at("sscsc", "0", true)).toBe("0,1,4");
    expect(at("sscsc", "2", true)).toBe("2,3");
    // not an edge of it
    for (const key of ["back", "2.5", "9"]) expect(at("sssss", key)).toBe(key);
    expect(smoothSide(rect, "1")).toEqual(["1"]);
    const straight = { ...spline("sss"), smoothness: 0 } as Shape;
    expect(smoothSide(straight, "0")).toEqual(["0"]);
  });

  it("gives each side to pick, hidden ones too, and a curve in one piece", () => {
    const pick = (o: object) => {
      const { objects, perspective } = load(o);
      const [{ shape, modifiers }] = objects;
      const sideOf = (edge: number) => Number(smoothSide(shape, `${edge}`)[0]);
      return projectGeometry(
        evaluateStack(shape, modifiers),
        sceneFor(perspective, objects[0]),
        sideOf,
      ).map(([s]) => s.side);
    };
    const looks = { 3: { hidden: true }, back: { hidden: true } };
    const open = pick({ modifiers: [extrude(looks, { open: true })] });
    expect(open.map((s) => s!.key).sort()).toEqual([
      "0",
      "1",
      "2",
      "3",
      "back",
    ]);
    expect(
      open
        .filter((s) => s!.hidden)
        .map((s) => s!.key)
        .sort(),
    ).toEqual(["3", "back"]);
    // the front is not one of them
    const solid = pick({ modifiers: [extrude()] });
    expect(solid.map((s) => s?.key)).toContain(undefined);
    // rounded corners run on smoothly, but can be picked by themselves
    const shape = { ...rect, radius: 10 };
    const round = pick({ shape, modifiers: [extrude({}, { open: true })] });
    expect(new Set(round.map((s) => s!.key)).size).toBe(9);
    // half a circle and a straight end
    const curve = pick({
      shape: spline("cssscc"),
      modifiers: [extrude({ 1: { fill: RED } }, { open: true })],
    }).map((s) => s!.key);
    expect(new Set(curve)).toEqual(new Set(["0", "4", "back"]));
  });

  it("stays on the same sides when points are added and removed", () => {
    const looks = {
      0: { fill: "#000000" },
      1: { fill: "#000001" },
      "1.5": { fill: "#0000f1" },
      2: { fill: "#000002" },
      3: { hidden: true },
      3.5: { fill: "#0000f3" },
      back: { fill: RED },
    };
    /** The looks by edge, after a change to a path with four corners. */
    const after = (change: (o: SceneObject) => void, closed = true) => {
      const o = load({
        shape: spline("cccc", closed),
        modifiers: [extrude(looks), mod("extrude", {}, false)],
      }).objects[0];
      change(o);
      expect(sidesOf(o).back).toEqual({ fill: RED });
      const { back: _, ...sides } = sidesOf(o);
      return Object.entries(sides)
        .map(([k, l]) => `${k}:${l.fill?.slice(-2) ?? "hidden"}`)
        .sort()
        .join(" ");
    };
    const middle = { x: 1, y: 1 };
    expect(after((o) => addPoint(o, 1, middle))).toBe(
      "0:00 1:01 2.5:f1 2:01 3:02 4.5:f3 4:hidden",
    );
    // on the line that closes it
    expect(after((o) => addPoint(o, 3, middle))).toBe(
      "0:00 1.5:f1 1:01 2:02 3:hidden 4.5:f3 4:hidden",
    );
    // the edge before the point goes on to the next one
    expect(after((o) => dropPoint(o, 1))).toBe(
      "0.5:f1 0:00 1:02 2.5:f3 2:hidden",
    );
    expect(after((o) => dropPoint(o, 2))).toBe("0:00 1:01 2.5:f3 2:hidden");
    expect(after((o) => dropPoint(o, 0))).toBe("0.5:f1 0:01 1:02 2:hidden");
    // the corner after the first edge becomes the one after the last edge
    const first = (o: SceneObject) => {
      const { 0: _, ...sides } = looks;
      o.modifiers[0].params.sides = { ...sides, "0.5": { fill: "#0000f0" } };
      dropPoint(o, 0);
    };
    expect(after(first)).toBe("0.5:f1 0:01 1:02 2.5:f0 2:hidden");
    // the last edge of an open line goes with its end
    expect(after((o) => dropPoint(o, 3), false)).toBe(
      "0:00 1.5:f1 1:01 2.5:f3 3:hidden",
    );
    // adding and removing the same point changes nothing
    const both = (o: SceneObject) => {
      addPoint(o, 1, middle);
      dropPoint(o, 2);
    };
    expect(after(both)).toBe(after(() => {}));
    // too few points to remove one: nothing happens
    const line = load({ shape: spline("cc"), modifiers: [extrude(looks)] })
      .objects[0];
    dropPoint(line, 0);
    expect(sidesOf(line)).toEqual(looks);
  });
});

describe("corners to snap to", () => {
  const persp: Perspective = {
    ...defaultPerspective(800, 600),
    x: 400,
    y: 240,
    distance: 700,
  };
  const load = (o: object) =>
    parseDoc({
      perspective: persp,
      objects: [{ shape: rect, x: 100, y: 50, ...o }],
    })!.objects[0];
  const at = (o: object, perspective = persp) =>
    seenCorners(load(o), perspective)
      .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)
      .sort();

  it("finds corners and ends, not where an outline runs on", () => {
    expect(at({})).toEqual(["100,100", "100,50", "200,100", "200,50"]);
    expect(at({ rotation: 90 })).toEqual([
      "100,150",
      "100,50",
      "50,150",
      "50,50",
    ]);
    expect(at({ shape: { ...rect, radius: 10 } })).toEqual([]);
    expect(
      at({ shape: { kind: "ellipse", cx: 0, cy: 0, rx: 40, ry: 20 } }),
    ).toEqual([]);
    const points = [
      { x: 0, y: 0, corner: true },
      { x: 50, y: 40, corner: false },
      { x: 100, y: 0, corner: true },
      { x: 100, y: 80, corner: true },
    ];
    const curve = { kind: "spline", points, smoothness: 1 };
    const open = ["100,50", "200,130", "200,50"];
    expect(at({ shape: curve })).toEqual(open);
    expect(at({ shape: { ...curve, closed: true } })).toEqual(open);
    // a point with nothing around it and one on a straight line are no corners
    const line = polyline(
      [0, 0, 30, 60].map((x) => ({ x, y: 0 })),
      false,
    );
    expect(at({ shape: { kind: "path", pieces: [[line]] } })).toEqual([
      "100,50",
      "160,50",
    ]);
  });

  it("includes the far ends of sides, and copies", () => {
    const extruded = { modifiers: [mod("extrude", { depth: 700 })] };
    // twice as far away: halfway to the vanishing point
    const box = at(extruded);
    for (const corner of ["100,50", "200,100", "300,145", "250,170"])
      expect(box).toContain(corner);
    // hidden behind the front
    expect(box).not.toContain("250,145");
    const row = { modifiers: [mod("array", { count: 2, relativeX: 2 })] };
    expect(at(row)).toContain("400,100");
    // seen on a floor it is somewhere else, and follows the vanishing point
    const o = load({ plane: "floor", y: 400 });
    const before = seenCorners(o, persp);
    expect(seenCorners(o, persp)).toBe(before);
    const after = seenCorners(o, { ...persp, x: 300 });
    expect(after).not.toEqual(before);
    const pose = poseOf(persp, o);
    for (const [x, y] of [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ])
      expect(
        Math.min(...before.map((p) => distance(p, pose.toCanvas({ x, y })))),
      ).toBeLessThan(1e-9);
  });

  it("finds right angles that look almost straight in perspective", () => {
    let seed = 11;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    let flat = 0;
    for (let round = 0; round < 400; round++) {
      const points = round % 2 === 0 ? 1 : 2;
      const plane = (
        points === 1 ? ["page", "floor", "side"] : ["left", "right", "floor"]
      )[round % 3];
      const perspective = { ...persp, points, left: -300, right: 1100 };
      const depth = round % 4 === 0 ? 0 : rnd(10, 300);
      const doc = parseDoc({
        perspective,
        objects: [
          {
            shape: { ...rect, x: -50, y: -30, width: 100, height: 60 },
            x: rnd(50, 750),
            y: rnd(20, 580),
            scale: rnd(0.4, 1.2),
            rotation: round % 5 === 0 ? rnd(0, 360) : 0,
            plane,
            modifiers: depth ? [mod("extrude", { depth })] : [],
          },
        ],
      })!;
      const [o] = doc.objects;
      const pose = poseOf(doc.perspective, o);
      // seen from the other side the back is in front
      if (depth && pose.scene.distance <= 0) continue;
      // next to the viewer shapes are cut off
      const corners = [
        { x: -50, y: -30 },
        { x: 50, y: -30 },
        { x: 50, y: 30 },
        { x: -50, y: 30 },
      ];
      if (corners.some((p) => pose.scaleAt(p) > 5 * o.scale)) continue;
      const seen = seenCorners(o, doc.perspective);
      for (const p of corners) {
        const at = pose.toCanvas(p);
        const off = Math.min(...seen.map((q) => distance(q, at)));
        expect(off, `round ${round}, ${plane}`).toBeLessThan(1e-6);
        flat++;
      }
    }
    expect(flat).toBeGreaterThan(400);
  });

  it("finds a slight bend that was drawn, but not one in a wavy line", () => {
    const points = [0, 100, 200].map((x) => ({ x, y: x === 100 ? 5 : 0 }));
    const bend = { kind: "spline", points, smoothness: 1 };
    const drawn = points.map((p) => ({ ...p, corner: true }));
    expect(at({ shape: { ...bend, points: drawn } })).toContain("200,55");
    expect(at({ shape: bend })).not.toContain("200,55");
    const circle = { kind: "ellipse", cx: 0, cy: 0, rx: 90, ry: 90 };
    const wavy = { shape: circle, modifiers: [mod("wave", { amplitude: 3 })] };
    expect(at(wavy).length).toBeLessThan(5);
    const round = [...Array(12).keys()].map((i) => ({
      x: Math.cos((i / 6) * Math.PI) * 90,
      y: Math.sin((i / 6) * Math.PI) * 90,
    }));
    const curve = { ...bend, points: round, closed: true };
    expect(at({ ...wavy, shape: curve }).length).toBeLessThan(3);
  });

  const ORIGIN = { x: 0, y: 0 };
  /** A line that ends at `p` and starts far away from everything. */
  const lineTo = (p: Vec) => {
    const line = polyline([{ x: 5000, y: -4000 }, p], false);
    return load({ shape: { kind: "path", pieces: [[line]] }, x: 0, y: 0 });
  };

  it("moves an object until its corner meets another one", () => {
    const o = load({});
    const move = (moved: object, to: Vec, held: Vec = { x: 50, y: 25 }) =>
      moveToCorner([lineTo(to)], persp, load(moved), held, 8);
    // its bottom right corner is at 200, 100
    const near = { x: 203.4, y: 95.7 };
    const met = moveToCorner([lineTo(near)], persp, o, ORIGIN, 8)!;
    expect(met.corner).toEqual(near);
    expect(met.to.x).toBeCloseTo(103.4);
    expect(met.to.y).toBeCloseTo(45.7);
    expect(met.to.scale).toBe(1);
    expect(move({}, { x: 206, y: 94 })).toBeNull();
    // the closest of several
    const close = { x: 98, y: 101 };
    const both = [lineTo(near), lineTo(close), lineTo({ x: 95, y: 55 })];
    const best = moveToCorner(both, persp, o, ORIGIN, 8);
    expect(best?.corner).toEqual(close);

    // something round is moved by the corners of its box, a text by none
    const ellipse = { kind: "ellipse", cx: 50, cy: 25, rx: 50, ry: 25 };
    expect(move({ shape: ellipse }, near)?.to.x).toBeCloseTo(103.4);
    const text = load({ shape: newText() });
    const [corner] = cornersOf(shapeBounds(text.shape));
    const seen = add(text, corner);
    expect(moveToCorner([lineTo(seen)], persp, text, ORIGIN, 8)).toBeNull();
    expect(moveToCorner([text], persp, lineTo(seen), ORIGIN, 8)).toBeNull();

    // The far end is half as big, so the rest moves twice as far as that, which
    // is under the pointer.
    const deep = { modifiers: [mod("extrude", { depth: 700 })] };
    expect(move(deep, { x: 303, y: 143 })?.to.x).toBeCloseTo(106);
    expect(move(deep, { x: 305, y: 143 })).toBeNull();
    // hidden behind the front
    expect(move(deep, { x: 251, y: 146 })).toBeNull();
  });

  it("moves objects exactly to a corner, along their own plane", () => {
    let seed = 23;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    let [met, far] = [0, 0];
    for (let round = 0; round < 600; round++) {
      const points = round % 2 === 0 ? 1 : 2;
      const plane = (
        points === 1 ? ["page", "floor", "side"] : ["left", "right", "floor"]
      )[round % 3];
      const by = { ...persp, points, left: -300, right: 1100 } as Perspective;
      const depth = round % 4 === 0 ? 0 : rnd(10, 200);
      const o = parseDoc({
        perspective: by,
        objects: [
          {
            shape: { ...rect, x: -40, y: -30, width: 80, height: 60 },
            x: rnd(50, 750),
            y: rnd(20, 580),
            scale: rnd(0.4, 1.2),
            rotation: round % 5 === 0 ? rnd(0, 360) : 0,
            plane,
            modifiers: depth ? [mod("extrude", { depth })] : [],
          },
        ],
      })!.objects[0];
      const corners = seenCorners(o, by);
      const corner = corners[Math.floor(rnd(0, corners.length))];
      const label = `round ${round}, ${plane}`;
      const reach = 8;
      const stay = moveToCorner([lineTo(corner)], by, o, ORIGIN, reach);
      // edge-on there is no way back, so there it doesn't slide
      if (plane === "page" || !isMovedFreely(by, o))
        expect(stay, label).not.toBeNull();
      const to = add(corner, { x: rnd(-4, 4), y: rnd(-4, 4) });
      const found = moveToCorner([lineTo(to)], by, o, ORIGIN, reach);
      if (!found) continue;
      met++;
      expect(found.corner).toEqual(to);
      const next = { ...o, ...found.to };
      const off = seenCorners(next, by).map((p) => distance(p, to));
      expect(Math.min(...off), label).toBeLessThan(2e-3);
      expect(distance(next, o), label).toBeLessThanOrEqual(reach + 1e-9);
      // back on the same wall or floor it is as big as it was
      const back = moveTo(by, next, o);
      expect(back.scale, label).toBeCloseTo(o.scale, 6);
      const flat = poseOf(by, next).toCanvas;
      const front = [-40, 40].flatMap((x) => [-30, 30].map((y) => ({ x, y })));
      if (Math.min(...front.map((p) => distance(flat(p), to))) > 1) far++;
    }
    expect(met).toBeGreaterThan(400);
    expect(far).toBeGreaterThan(80);
  });

  it("leaves an object where it is when it can't get to the corner", () => {
    const move = (moved: object, to: Vec) =>
      moveToCorner([lineTo(to)], persp, load(moved), ORIGIN, 8);
    // further off it would be smaller than things can be
    const small = { plane: "floor", x: 300, y: 400, scale: MIN_SCALE };
    expect(move(small, { x: 300, y: 396 })).toBeNull();
    const nearer = move(small, { x: 300, y: 404 })!;
    expect(nearer.to.scale / MIN_SCALE).toBeCloseTo(164 / 160);
    // a floor ends at the horizon, which is at 240
    const far = { plane: "floor", x: 300, y: 243, scale: 0.5 };
    expect(move(far, { x: 300, y: 242 })?.to.y).toBeCloseTo(242);
    expect(move(far, { x: 300, y: 239 })).toBeNull();
  });

  it("moves something tall by its top, above the eyes of the viewer", () => {
    const pillar = load({
      plane: "floor",
      x: 300,
      y: 420,
      modifiers: [mod("extrude", { depth: 260 })],
    });
    const high = seenCorners(pillar, persp).filter((p) => p.y < persp.y);
    expect(high.length).toBeGreaterThan(0);
    for (const p of high) {
      const to = add(p, { x: 2, y: -1 });
      const met = moveToCorner([lineTo(to)], persp, pillar, ORIGIN, 8)!;
      expect(met.corner).toEqual(to);
      // higher up on the canvas it is closer to the viewer
      expect(met.to.y).toBeGreaterThan(420);
    }
  });

  it("finds the closest corners among thousands of them", () => {
    const row = (count: number, offset: object) =>
      load({ modifiers: [mod("array", { count, relativeX: 0, ...offset })] });
    // all copies within a few units, on top of each other
    const a = row(500, { offsetX: 0.01, offsetY: 0.02 });
    const b = { ...row(500, { offsetX: 0.02 }), x: a.x + 3.3, y: a.y + 2.2 };
    const met = moveToCorner([b], persp, a, ORIGIN, 8)!;
    const next = seenCorners({ ...a, ...met.to }, persp);
    expect(Math.min(...next.map((p) => distance(p, met.corner)))).toBeLessThan(
      1e-6,
    );
    expect(distance({ ...a, ...met.to }, a)).toBeLessThan(8);
  });

  /** A line from `a` to `b`, flat on the page. */
  const lineFrom = (a: Vec, b: Vec) =>
    load({
      shape: { kind: "path", pieces: [[polyline([a, b], false)]] },
      x: 0,
      y: 0,
    });
  const offEdge = ([a, b]: readonly [Vec, Vec], p: Vec) => {
    const along = sub(b, a);
    const t = dot(sub(p, a), along) / dot(along, along);
    return distance(lerp(a, b, Math.min(1, Math.max(0, t))), p);
  };

  it("lands points on edges, in whole units where that is possible", () => {
    // from 100, 50 to 200, 100
    const box = load({});
    const land = (p: Vec, options = {}, objects = [box]) =>
      landOnEdge(objects, persp, p, 8, options);
    expect(land({ x: 150.3, y: 96.2 })).toEqual({
      at: { x: 150, y: 100 },
      marks: [
        {
          at: { x: 150, y: 100 },
          edge: [
            { x: 200, y: 100 },
            { x: 100, y: 100 },
          ],
        },
      ],
    });
    expect(land({ x: 203.7, y: 70.8 })?.at).toEqual({ x: 200, y: 71 });
    // less far than corners
    expect(land({ x: 150, y: 94 })).toBeNull();
    expect(land({ x: 150, y: 75 })).toBeNull();
    // where it fits
    const fits = ({ y }: Vec) => y !== 100;
    expect(land({ x: 150, y: 98 }, { fits })).toBeNull();
    // along a line it stays on that
    const along = { from: { x: 0, y: 0 }, dir: { x: 0.8, y: 0.6 } };
    const p = { x: 130, y: 97.5 };
    expect(land(p)?.at).toEqual({ x: 130, y: 100 });
    expect(
      distance(land(p, { along })!.at, { x: 400 / 3, y: 100 }),
    ).toBeLessThan(1e-9);
    const level = { from: p, dir: { x: 1, y: 0 } };
    expect(land(p, { along: level })).toBeNull();
    // where two edges cross
    const slanted = lineFrom({ x: 140, y: 60 }, { x: 160, y: 140 });
    const met = land({ x: 152, y: 97 }, {}, [box, slanted])!;
    expect(distance(met.at, { x: 150, y: 100 })).toBeLessThan(1e-9);
    expect(met.marks).toHaveLength(2);
    // off the page's directions it is exact
    const on = land({ x: 145, y: 82 }, {}, [slanted])!.at;
    expect(
      offEdge(
        [
          { x: 140, y: 60 },
          { x: 160, y: 140 },
        ],
        on,
      ),
    ).toBeLessThan(1e-9);
    expect(on.x % 1).not.toBe(0);
    const hidden = load({ visible: false });
    expect(land({ x: 150, y: 98 }, {}, [hidden])).toBeNull();
    const text = load({ shape: newText(), x: 150, y: 100 });
    expect(land({ x: 150, y: 100 }, {}, [text])).toBeNull();
  });

  it("moves an object against an edge, and into the nook of two", () => {
    const wall = load({ shape: { ...rect, width: 20, height: 300 }, x: 300 });
    const floor = load({ shape: { ...rect, width: 300, height: 20 }, y: 300 });
    const move = (moved: object, objects = [wall, floor], held = ORIGIN) =>
      moveAgainst(objects, persp, load(moved), held, 8);
    // its right side to the left of the wall, at 300
    const met = move({ x: 203.4, y: 122.6 })!;
    expect(met.to).toEqual({ x: 200, y: 123, scale: 1 });
    expect(met.marks).toHaveLength(1);
    expect(met.marks[0].at.x).toBe(300);
    // both, though the corner of the wall and the one of the floor are far off
    const nook = move({ x: 197.6, y: 252.7 })!;
    expect(nook.to.x).toBeCloseTo(200);
    expect(nook.to.y).toBeCloseTo(250);
    expect(nook.marks).toHaveLength(2);
    expect(move({ x: 206, y: 120 })).toBeNull();
    // corners come first
    expect(move({ x: 203, y: 53 })!.marks[0].edge).toBeUndefined();

    // something long against something short: now it is its own edge that touches
    const long = { shape: { ...rect, width: 20, height: 300 }, x: 77, y: -80 };
    const own = move(long, [load({})])!;
    expect(own.to).toEqual({ x: 80, y: -80, scale: 1 });
    expect(own.marks[0].at.x).toBe(100);
    // round things go by their box
    const ellipse = { kind: "ellipse", cx: 50, cy: 25, rx: 50, ry: 25 };
    expect(move({ shape: ellipse, x: 203, y: 120 })?.to.x).toBe(200);
    const beside = lineTo({ x: 253, y: 118 });
    expect(move({ shape: ellipse, x: 203, y: 120 }, [beside])?.to.y).toBe(118);
    const text = { shape: newText(), x: 0, y: 0 };
    const { maxX, minX, minY } = shapeBounds(text.shape);
    expect(move({ ...text, x: 299 - maxX, y: 200 - minY })).toBeNull();
    const above = lineTo({ x: (minX + maxX) / 2, y: minY - 1 });
    expect(move(text, [above])).toBeNull();
    const [a, b] = seenEdges(load(text), persp)[0];
    expect(move(text, [lineTo(lerp(a, b, 0.5))])).toBeNull();
    // the back of a box that is hidden behind its front
    const deep = { modifiers: [mod("extrude", { depth: 700 })], x: 100, y: 50 };
    const under = lineFrom({ x: 252, y: 0 }, { x: 251, y: 160 });
    expect(move(deep, [under])).toBeNull();
    const right = lineFrom({ x: 302, y: 120 }, { x: 302, y: 160 });
    expect(move(deep, [right])?.marks[0].at.x).toBeCloseTo(302);
    // and an edge that runs from the front to the back
    const between = lineTo({ x: 250, y: 100 });
    const met2 = move(deep, [between])!;
    const across = met2.marks[0].edge!.map(({ x }) => Math.round(x / 50));
    expect(across.sort()).toEqual([4, 6]);
  });

  it("only touches with edges that are drawn", () => {
    const by = { ...persp, distance: 700 } as Perspective;
    const thing = (params: object, shape: object = {}) =>
      load({
        shape: { ...rect, width: 200, height: 150, ...shape },
        x: 100,
        y: 320,
        modifiers: [mod("extrude", { depth: 700, ...params })],
      });
    const hide = (...keys: string[]) => ({
      sides: Object.fromEntries(keys.map((key) => [key, { hidden: true }])),
    });
    const notch = [
      [0, 0],
      [200, 0],
      [200, 50],
      [60, 50],
      [60, 100],
      [200, 100],
      [200, 150],
      [0, 150],
    ].map(([x, y]) => ({ x, y }));
    const c = { kind: "path", pieces: [[polyline(notch, true)]] };
    let [touched, spots] = [0, 0];
    for (const o of [
      thing({ openFront: true, ...hide("0") }),
      thing(hide("0", "1")),
      thing(hide("1", "2")),
      thing({ depth: 300 }, c),
      thing({ depth: 30 }, c),
    ]) {
      const drawn = seenEdges(o, by);
      for (let x = 60; x <= 420; x += 9)
        for (let y = 240; y <= 490; y += 7) {
          const met = moveAgainst([lineTo({ x, y })], by, o, ORIGIN, 8);
          spots++;
          for (const { at, edge } of met?.marks ?? []) {
            if (!edge) continue;
            touched++;
            const next = seenEdges({ ...o, ...met!.to }, by);
            const isMine = next.some((it) => offEdge(it, at) < 2e-3);
            const isOther = drawn.length > 0 && offEdge(edge, at) < 2e-3;
            expect(isMine && isOther, `${x}, ${y}`).toBe(true);
          }
        }
    }
    expect(spots).toBeGreaterThan(1000);
    expect(touched).toBeGreaterThan(100);
  });

  it("catches with an edge that goes on past the viewer", () => {
    const o = load({
      shape: { ...rect, width: 300, height: 5000 },
      plane: "floor",
      scale: 0.3,
      x: 300,
      y: 300,
    });
    const long = seenEdges(o, persp)
      .slice()
      .sort((a, b) => distance(...b) - distance(...a))[0];
    const p = add(lerp(...long, 0.3), { x: 3, y: 0 });
    const met = moveAgainst([lineTo(p)], persp, o, ORIGIN, 8)!;
    expect(met.marks[0].edge).toBeDefined();
    const next = seenEdges({ ...o, ...met.to }, persp);
    expect(next.some((it) => offEdge(it, p) < 2e-3)).toBe(true);
  });

  it("only lights edges that the point is on", () => {
    const rounded = load({
      shape: { ...rect, width: 200, height: 100, radius: 40 },
      x: 0,
      y: 0,
    });
    const upright = lineFrom({ x: 165, y: -60 }, { x: 165, y: 60 });
    const objects = [rounded, upright];
    const landed = landOnEdge(objects, persp, { x: 160.5, y: -1 }, 16)!;
    expect(
      landed.marks.every(({ at, edge }) => offEdge(edge!, at) < 2e-3),
    ).toBe(true);
    // along a wave it doesn't jump from joint to joint
    const waved = load({ modifiers: [mod("wave", {})] });
    const wave = seenEdges(waved, persp);
    for (const [a, b] of wave) {
      const p = add(lerp(a, b, 0.5), { x: 0.2, y: 0.2 });
      const on = landOnEdge([waved], persp, p, 8);
      if (!on) continue;
      expect(on.marks).toHaveLength(1);
      expect(distance(on.at, p)).toBeLessThan(1.5);
    }
  });

  it("doesn't slide along an edge by itself", () => {
    for (let turn = 1; turn < 180; turn += 7) {
      const dir = {
        x: Math.cos(toRadians(turn)),
        y: Math.sin(toRadians(turn)),
      };
      const wall = lineFrom(scale(dir, -900), scale(dir, 900));
      const out = { x: -dir.y, y: dir.x };
      // two of its corners reach the edge at the same time
      const at = add(scale(dir, 3 * turn), scale(out, 3.3));
      const box = load({ ...at, rotation: turn });
      const { to, marks } = moveAgainst([wall], persp, box, ORIGIN, 8)!;
      expect(marks).toHaveLength(1);
      expect(dot(sub(to, box), dir)).toBeCloseTo(0, 4);
      expect(dot(sub(to, box), out)).toBeCloseTo(-3.3, 4);
      // one line, worked out from other points on it
      const on = (k: number) => ({ ...add(scale(dir, k), out), w: 1 });
      const [first, second] = [0, 100].map((x) => ({
        p: { x, y: 0 },
        depth: 0,
        line: lineThrough(on(x - 61.7), on(x * 3.1 + 7.9)),
      }));
      expect(slideOnto(persp, box, [first, second])).toBeNull();
      // the same edge twice, or almost, isn't a crossing
      const twin = lineFrom(
        add(scale(dir, -900), scale(out, 1e-7)),
        add(scale(dir, 900), scale(out, -1e-7)),
      );
      const p = add(scale(dir, turn), scale(out, 2));
      const landed = landOnEdge([wall, twin], persp, p, 8)!;
      expect(landed.marks).toHaveLength(1);
      expect(distance(landed.at, scale(dir, turn))).toBeLessThan(1);
    }
  });

  it("touches with its own edges, also in perspective", () => {
    let [stays, twice] = [0, 0];
    for (let round = 0; round < 60; round++) {
      const plane = (["floor", "side", "floor"] as const)[round % 3];
      const o = load({
        shape: { ...rect, x: -60, y: -80, width: 120, height: 160 },
        plane,
        x: 120 + round,
        y: plane === "floor" ? 480 - round : 330,
        modifiers: round % 2 ? [mod("extrude", { depth: 150 })] : [],
      });
      const edges = seenEdges(o, persp).filter(([a, b]) => distance(a, b) > 40);
      const middle = ([a, b]: readonly [Vec, Vec]) => lerp(a, b, 0.5);
      for (const edge of edges) {
        const met = moveAgainst([lineTo(middle(edge))], persp, o, ORIGIN, 8);
        if (!met) continue;
        // there already
        expect(distance(met.to, o)).toBeLessThan(1e-3);
        stays++;
      }
      // moved a bit away from two of them it finds its way back
      const objects = [edges[0], edges[1]].map((edge) => lineTo(middle(edge)));
      const away = { ...o, ...slide(persp, o, { x: 1.5, y: 1 }) };
      const back = moveAgainst(objects, persp, away, ORIGIN, 8);
      if (back?.marks.length === 2 && distance(back.to, o) < 1e-2) twice++;
    }
    expect(stays).toBeGreaterThan(300);
    expect(twice).toBeGreaterThan(40);
  });

  it("moves objects exactly to edges, along their own plane", () => {
    let seed = 41;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    let [byCorner, byEdge, twice] = [0, 0, 0];
    for (let round = 0; round < 900; round++) {
      const points = round % 2 === 0 ? 1 : 2;
      const plane = (
        points === 1 ? ["page", "floor", "side"] : ["left", "right", "floor"]
      )[round % 3] as Plane;
      const by = { ...persp, points, left: -300, right: 1100 } as Perspective;
      const depth = round % 4 === 0 ? 0 : rnd(10, 200);
      const o = parseDoc({
        perspective: by,
        objects: [
          {
            shape: { ...rect, x: -40, y: -30, width: 80, height: 60 },
            x: rnd(50, 750),
            y: rnd(20, 580),
            scale: rnd(0.4, 1.2),
            rotation: round % 5 === 0 ? rnd(0, 360) : 0,
            plane,
            modifiers: depth ? [mod("extrude", { depth })] : [],
          },
        ],
      })!.objects[0];
      const label = `round ${round}, ${plane}`;
      const pick = <T>(list: T[]) => list[Math.floor(rnd(0, list.length))];
      const near = (p: Vec) => add(p, { x: rnd(-3, 3), y: rnd(-3, 3) });
      const around = (p: Vec) => {
        const turn = rnd(0, Math.PI);
        const out = { x: 60 * Math.cos(turn), y: 60 * Math.sin(turn) };
        return lineFrom(sub(p, out), add(p, out));
      };
      const isWall = round % 2 === 0 || round % 7 === 0;
      const [a, b] = pick(seenEdges(o, by));
      const others = isWall
        ? [pick(seenCorners(o, by)), pick(seenCorners(o, by))]
            .slice(0, 1 + (round % 3))
            .map((p) => around(near(p)))
        : [lineTo(near(lerp(a, b, rnd(0.2, 0.8))))];
      const found = moveAgainst(others, by, o, ORIGIN, 8);
      if (!found) continue;
      const next = { ...o, ...found.to };
      expect(distance(next, o), label).toBeLessThan(8.6);
      const back = moveTo(by, next, o);
      expect(back.scale, label).toBeCloseTo(o.scale, 6);
      for (const { at, edge } of found.marks) {
        if (!edge) continue;
        expect(offEdge(edge, at), label).toBeLessThan(1.1e-3);
        const isOnOther = others
          .flatMap((it) => seenEdges(it, by))
          .some((it) => offEdge(it, at) < 1.1e-3);
        const [own, theirs] = [next, null].map((it) =>
          it ? seenCorners(it, by) : others.flatMap((x) => seenCorners(x, by)),
        );
        const touchesIt = isOnOther && own.some((p) => distance(p, at) < 2e-3);
        const isTouched =
          theirs.some((p) => distance(p, at) < 2e-3) &&
          seenEdges(next, by).some((it) => offEdge(it, at) < 2e-3);
        expect(touchesIt || isTouched, label).toBe(true);
        if (touchesIt) byCorner++;
        else byEdge++;
      }
      if (found.marks.length > 1) twice++;
    }
    expect(byCorner).toBeGreaterThan(200);
    expect(byEdge).toBeGreaterThan(100);
    expect(twice).toBeGreaterThan(40);
  });

  it("draws shapes exactly from corner to corner, on every plane", () => {
    let seed = 5;
    const rnd = (lo: number, hi: number) => {
      seed = (seed * 16807) % 2147483647;
      return lo + ((hi - lo) * seed) / 2147483647;
    };
    for (let round = 0; round < 300; round++) {
      const points = round % 2 === 0 ? 1 : 2;
      const plane = (
        points === 1 ? ["page", "floor", "side"] : ["left", "right", "floor"]
      )[round % 3] as Plane;
      const by = { ...persp, points, left: -300, right: 1100 } as Perspective;
      // both on the same side of the horizon and the vanishing point
      const [a, b] = [0, 1].map(() => ({ x: rnd(420, 790), y: rnd(260, 590) }));
      const { shape, ...at } = shapeOnPlane(
        by,
        "rect",
        plane,
        a,
        b,
        false,
        8,
        true,
      );
      const pose = poseOf(by, { ...at, plane, rotation: 0 });
      const { x, y, width, height } = shape as Extract<Shape, { kind: "rect" }>;
      const corners = [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ].map(pose.toCanvas);
      for (const end of [a, b])
        expect(
          Math.min(...corners.map((p) => distance(p, end))),
          `round ${round}, ${plane}`,
        ).toBeLessThan(1e-6);
    }
  });

  it("only lets a shape end where it can go", () => {
    const by = persp as Perspective;
    const ends = (plane: Plane, a: Vec, b: Vec) => {
      const [all, ...others] = (["rect", "ellipse", "polygon"] as const).map(
        (tool) => {
          const made = shapeOnPlane(by, tool, plane, a, b, false, 8, true);
          return endsAt(by, { ...made, plane }, b);
        },
      );
      expect(others).toEqual([all, all]);
      return all;
    };
    const a = { x: 300, y: 500 };
    expect(ends("floor", a, { x: 560.4, y: 350.3 })).toBe(true);
    // past the horizon at 240, and past the line through the vanishing point
    expect(ends("floor", a, { x: 560.4, y: 150.3 })).toBe(false);
    expect(ends("side", a, { x: 180.4, y: 350.3 })).toBe(true);
    expect(ends("side", a, { x: 560.4, y: 450.3 })).toBe(false);
    // without a width or a height there is no shape
    expect(ends("page", a, { x: 560.4, y: 150.3 })).toBe(true);
    expect(ends("page", a, { x: 300, y: 150.3 })).toBe(false);
    expect(ends("page", a, { x: 560.4, y: 500 })).toBe(false);
  });

  it("knows which shapes end where their box does after a resize", () => {
    const points = [0, 90, 200, 60].map((x, i) => ({
      x,
      y: (i * i * 37) % 90,
      corner: false,
    }));
    const curve = { kind: "spline", points, closed: true, smoothness: 1 };
    const sharp = points.map((p) => ({ ...p, corner: true }));
    const shapes = [
      rect,
      { ...rect, radius: 9 },
      { kind: "polygon", cx: 0, cy: 0, rx: 50, ry: 50, sides: 5, inset: 0.3 },
      { ...curve, points: sharp },
      { ...curve, smoothness: 0 },
      curve,
      newText(),
    ] as Shape[];
    const to = { minX: 10, minY: 20, maxX: 410, maxY: 80 };
    const miss = shapes.map((shape) => {
      const resized = resizeShape(shape, shapeBounds(shape), to);
      const box = bounds(shapeToGeometry(resized));
      return Math.max(
        ...(["minX", "minY", "maxX", "maxY"] as const).map((key) =>
          Math.abs(box[key] - to[key]),
        ),
      );
    });
    expect(miss.map((d) => d < 1e-9)).toEqual(shapes.map(fillsItsBox));
    expect(shapes.map(fillsItsBox).filter((is) => !is)).toHaveLength(2);
  });

  it("picks the nearest one within reach", () => {
    const objects = [
      load({}),
      load({ x: 205 }),
      load({ x: 203, visible: false }),
      load({ x: 202, shape: newText() }),
    ];
    const nearest = (x: number, y: number, reach = 8) =>
      nearestCorner(objects, persp, { x, y }, reach);
    expect(nearest(201, 51)).toEqual({ x: 200, y: 50 });
    expect(nearest(203, 51)).toEqual({ x: 205, y: 50 });
    expect(nearest(150, 50)).toBeNull();
    expect(nearest(200, 60)).toBeNull();
    expect(nearest(200, 60, 10)).toEqual({ x: 200, y: 50 });
    // a line doesn't end where it starts
    const fits = (p: Vec) => p.x !== 200;
    expect(nearestCorner(objects, persp, { x: 201, y: 51 }, 8, fits)).toEqual({
      x: 205,
      y: 50,
    });
  });
});
