import {
  ReactNode,
  createElement,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FilterPrimitive, FilterSpec } from "../effects";
import { DEFAULT_STYLE, SceneObject, TEXT_STYLE } from "../core/document";
import {
  evaluateStack,
  objectFilter,
  objectTransformAttr,
  piecePaint,
  rotateAboutCenter,
} from "../core/evaluate";
import { BBox, Piece, bounds, pathData, polyline } from "../core/geometry";
import {
  GuideLine,
  MIN_SPREAD,
  Perspective,
  Placement,
  Plane,
  Pose,
  SnapOptions,
  VanishingPoint,
  depthForScale,
  drag as dragObject,
  planePoint,
  poseOf,
  scaleAlong,
  sceneFor,
  slide,
  snapToPerspective,
  vanishingPoints,
} from "../core/perspective";
import { hasDepth, projectGeometry } from "../core/project";
import { createId } from "../core/random";
import { Shape, resizeShape, shapeBounds } from "../core/shapes";
import {
  MAX_SPLINE_POINTS,
  insertPoint,
  nearestSpan,
  splineSubpath,
} from "../core/spline";
import { newText } from "../core/text";
import {
  Vec,
  applyMat,
  distance,
  rotation as rotate,
  scale,
  sub,
  toDegrees,
  toRadians,
} from "../core/vec";
import { getModifier } from "../modifiers";
import { Tool, useStore } from "../state/store";
import { PerspectiveGuides, SnapGuides } from "./PerspectiveGuides";
import { SelectionOverlay } from "./SelectionOverlay";
import {
  DepthHandleInfo,
  depthHandles,
  placeDepthHandle,
} from "./depthHandles";
import { focusTextField } from "./focus";

type Drag =
  | {
      kind: "pan";
      startX: number;
      startY: number;
      viewX: number;
      viewY: number;
    }
  | {
      kind: "move";
      id: string;
      key: string;
      from: Placement;
      start: Vec;
    }
  | {
      kind: "resize";
      id: string;
      key: string;
      hx: number;
      hy: number;
      shape: Shape;
      box: BBox;
      toLocal: Pose["toLocal"];
      /** Edge position minus pointer at the start, so the edge doesn't jump to the pointer. */
      grab: Vec;
    }
  | {
      kind: "rotate";
      id: string;
      key: string;
      from: Placement;
      /** The centre it turns around, and angles, are on the object's plane. */
      center: Vec;
      startAngle: number;
    }
  | {
      kind: "gizmo";
      id: string;
      modifierId: string;
      key: string;
      toLocal: Pose["toLocal"];
    }
  | { kind: "point"; id: string; index: number; key: string; pose: Pose }
  | { kind: "vanishing"; key: string; start: Vec; point: VanishingPoint }
  | {
      kind: "depth";
      id: string;
      key: string;
      handle: DepthHandleInfo;
      from: Vec;
      to: Vec;
      rate: number;
      /** Depth scale at the start, and where on that scale the pointer grabbed. */
      start: number;
      grab: number;
    }
  | {
      kind: "create";
      id: string;
      key: string;
      tool: Tool;
      plane: Plane;
      start: Vec;
      screen: Vec;
    };

/** The far end of a depth handle: the deepest an object can be pulled. */
const MIN_DEPTH_SCALE = 0.02;

const snap = (p: Vec): Vec => ({ x: Math.round(p.x), y: Math.round(p.y) });

/** Tools that collect clicked points until Enter, a double-click or closing. */
const isPointTool = (tool: Tool) => tool === "pen" || tool === "curve";

let dragCounter = 0;
const nextKey = () => `drag:${dragCounter++}`;

const nextName = (base: string) => {
  const used = useStore
    .getState()
    .doc.objects.filter((o) => o.name.startsWith(base)).length;
  return `${base} ${used + 1}`;
};

/** Shape + position for a shape dragged out from `a` to `b`. */
function draggedShape(tool: Tool, a: Vec, b: Vec, constrain: boolean) {
  if (tool === "line") {
    let end = b;
    if (constrain) {
      const angle =
        Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) *
        (Math.PI / 4);
      const length = distance(a, b);
      end = {
        x: a.x + Math.cos(angle) * length,
        y: a.y + Math.sin(angle) * length,
      };
    }
    const cx = (a.x + end.x) / 2;
    const cy = (a.y + end.y) / 2;
    const shape: Shape = {
      kind: "path",
      pieces: [
        [
          polyline(
            [
              { x: a.x - cx, y: a.y - cy },
              { x: end.x - cx, y: end.y - cy },
            ],
            false,
          ),
        ],
      ],
    };
    return { x: cx, y: cy, shape };
  }
  let w = Math.abs(b.x - a.x);
  let h = Math.abs(b.y - a.y);
  if (constrain) w = h = Math.max(w, h);
  const x = a.x + (Math.sign(b.x - a.x) || 1) * (w / 2);
  const y = a.y + (Math.sign(b.y - a.y) || 1) * (h / 2);
  let shape: Shape;
  if (tool === "rect")
    shape = {
      kind: "rect",
      x: -w / 2,
      y: -h / 2,
      width: w,
      height: h,
      radius: 0,
    };
  else if (tool === "ellipse")
    shape = { kind: "ellipse", cx: 0, cy: 0, rx: w / 2, ry: h / 2 };
  else
    shape = {
      kind: "polygon",
      cx: 0,
      cy: 0,
      rx: w / 2,
      ry: h / 2,
      sides: 6,
      inset: 0,
    };
  return { x, y, shape };
}

/** The same on a plane of the perspective: `b` is where the pointer is on the canvas. */
function shapeOnPlane(
  perspective: Perspective,
  tool: Tool,
  plane: Plane,
  a: Vec,
  b: Vec,
  constrain: boolean,
) {
  const start = { ...a, plane, scale: 1 };
  const corner = snap(planePoint(perspective, start, b));
  const { x, y, shape } = draggedShape(tool, { x: 0, y: 0 }, corner, constrain);
  return { ...slide(perspective, start, { x, y }), shape };
}

/** What a new shape is drawn on. Lines and paths are drawn on the page, along the guides. */
const planeFor = (tool: Tool, perspective: Perspective, chosen: Plane) =>
  perspective.enabled &&
  perspective.points === 2 &&
  tool !== "line" &&
  !isPointTool(tool)
    ? chosen
    : "page";

const TOOL_NAMES: Partial<Record<Tool, string>> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
  line: "Line",
};

/** React attribute names for the hyphenated SVG ones effects use. */
const REACT_ATTRS: Record<string, string> = {
  "flood-color": "floodColor",
  "flood-opacity": "floodOpacity",
};

const primitiveElement = (p: FilterPrimitive, key: number): ReactNode =>
  createElement(
    p.tag,
    {
      key,
      ...Object.fromEntries(
        Object.entries(p.attrs).map(([k, v]) => [REACT_ATTRS[k] ?? k, v]),
      ),
    },
    p.children?.map(primitiveElement),
  );

function FilterView({ id, spec }: { id: string; spec: FilterSpec }) {
  return (
    <filter
      id={id}
      filterUnits="userSpaceOnUse"
      colorInterpolationFilters="sRGB"
      x={spec.x}
      y={spec.y}
      width={spec.width}
      height={spec.height}
    >
      {spec.primitives.map(primitiveElement)}
    </filter>
  );
}

const ObjectView = memo(function ObjectView({
  object,
  zoom,
  perspective,
}: {
  object: SceneObject;
  zoom: number;
  perspective: Perspective;
}) {
  const { x, y, rotation, plane, scale, style } = object;
  const flat = useMemo(
    () => evaluateStack(object.shape, object.modifiers),
    [object.shape, object.modifiers],
  );
  // shapes flat on the page look the same wherever they or the vanishing
  // points are
  const deep = useMemo(() => hasDepth(flat), [flat]);
  const isTurned = perspective.points === 2 && plane !== "page";
  const scene = useMemo(
    () =>
      deep || isTurned || scale !== 1
        ? sceneFor(perspective, { x, y, rotation, plane, scale })
        : null,
    [deep, isTurned, x, y, rotation, plane, scale, perspective],
  );
  const geometry = useMemo(
    () => (scene ? projectGeometry(flat, scene) : flat),
    [flat, scene],
  );
  const pieces = useMemo(
    () =>
      geometry.map((piece: Piece) => ({
        d: pathData(piece),
        paint: piecePaint(piece, style),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geometry, style.fill, style.stroke, style.strokeWidth],
  );
  const filter = useMemo(
    () => objectFilter(object, geometry),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      geometry,
      object.effects,
      object.rotation,
      style.stroke,
      style.strokeWidth,
    ],
  );
  const filterId = `effects-${object.id}`;
  return (
    <g data-object-id={object.id} transform={objectTransformAttr(object)}>
      {filter && <FilterView id={filterId} spec={filter} />}
      <g
        filter={filter ? `url(#${filterId})` : undefined}
        fill={style.fill ?? "none"}
        stroke={style.stroke ?? "none"}
        strokeWidth={style.strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity={style.opacity}
      >
        {pieces.map(({ d, paint }, i) => (
          <path key={i} d={d} {...paint} />
        ))}
      </g>
      {/* generous invisible outline so thin and unfilled shapes are easy to grab */}
      <path
        d={pieces.map((p) => p.d).join("")}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(style.stroke ? style.strokeWidth : 0, 10 / zoom)}
        pointerEvents="stroke"
      />
    </g>
  );
});

export function Canvas() {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [pen, setPen] = useState<Vec[]>([]);
  const [cursor, setCursor] = useState<Vec | null>(null);
  const [guides, setGuides] = useState<GuideLine[]>([]);
  /** The last Pen/Curve press, in screen pixels and milliseconds. */
  const penPress = useRef({ x: 0, y: 0, time: -Infinity });

  const doc = useStore((s) => s.doc);
  const view = useStore((s) => s.view);
  const viewport = useStore((s) => s.viewport);
  const tool = useStore((s) => s.tool);
  const selectedId = useStore((s) => s.selectedId);
  const selected = doc.objects.find((o) => o.id === selectedId);

  const toCanvas = (e: { clientX: number; clientY: number }): Vec => {
    const rect = svgRef.current!.getBoundingClientRect();
    const v = useStore.getState().view;
    return {
      x: v.x + (e.clientX - rect.left) / v.zoom,
      y: v.y + (e.clientY - rect.top) / v.zoom,
    };
  };

  /**
   * Where a point being drawn or dragged lands on the perspective guides, or
   * null when they are off or too far away (Shift: always snap, Alt: never).
   * Also shows the guides it landed on.
   */
  const aim = (
    e: { shiftKey: boolean; altKey: boolean },
    point: Vec,
    from: Vec[],
    align: SnapOptions["align"] = [],
  ): Vec | null => {
    const { doc, view } = useStore.getState();
    const hit =
      doc.perspective.enabled && !e.altKey
        ? snapToPerspective(doc.perspective, point, {
            from,
            align,
            tolerance: 8 / view.zoom,
            force: e.shiftKey,
          })
        : null;
    setGuides(hit?.guides ?? []);
    return hit?.point ?? null;
  };

  /** Aim the next Pen/Curve point: along the last one, in line with the rest. */
  const aimPen = (e: { shiftKey: boolean; altKey: boolean }, point: Vec) =>
    aim(e, point, pen.slice(-1), pen.slice(0, -1));

  // Track the viewport size and frame the artboard on first layout.
  useEffect(() => {
    const svg = svgRef.current!;
    let first = true;
    const observer = new ResizeObserver(() => {
      useStore.getState().setViewport(svg.clientWidth, svg.clientHeight);
      if (first) {
        first = false;
        useStore.getState().fitView();
      }
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Wheel: scroll to pan, ctrl/cmd (or pinch) to zoom around the cursor.
  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view, setView } = useStore.getState();
      if (e.ctrlKey || e.metaKey) {
        const rect = svg.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const zoom = Math.min(
          64,
          Math.max(0.05, view.zoom * Math.exp(-e.deltaY * 0.01)),
        );
        setView({
          zoom,
          x: view.x + sx / view.zoom - sx / zoom,
          y: view.y + sy / view.zoom - sy / zoom,
        });
      } else {
        setView({
          ...view,
          x: view.x + e.deltaX / view.zoom,
          y: view.y + e.deltaY / view.zoom,
        });
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const finishPen = (points: Vec[], closed: boolean) => {
    setPen([]);
    const smooth = useStore.getState().tool === "curve";
    // drop the duplicate points a double-click leaves behind
    const clean = points.filter(
      (p, i) => i === 0 || distance(p, points[i - 1]) > 0.5,
    );
    if (clean.length < 2) return;
    closed = closed && clean.length >= 3;
    const box = bounds([[polyline(clean, closed)]]);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const store = useStore.getState();
    store.addObject({
      id: createId(),
      name: nextName(smooth ? "Curve" : "Path"),
      visible: true,
      x: cx,
      y: cy,
      rotation: 0,
      plane: "page",
      scale: 1,
      // Pen draws corners, Curve smooth points; both stay editable
      shape: {
        kind: "spline",
        points: clean.map((p) => ({
          x: p.x - cx,
          y: p.y - cy,
          corner: smooth === false,
        })),
        closed,
        smoothness: 1,
      },
      style: closed
        ? { ...DEFAULT_STYLE }
        : { ...DEFAULT_STYLE, fill: null, strokeWidth: 3 },
      modifiers: [],
      effects: [],
    });
    store.setTool("select");
  };
  /**
   * Double-click: finishes a pen/curve drawing; on a selected path, adds a
   * point on the outline or switches a point between corner and smooth.
   */
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const store = useStore.getState();
    if (isPointTool(store.tool)) {
      if (pen.length) finishPen(pen, false);
      return;
    }
    const object = store.doc.objects.find((o) => o.id === store.selectedId);
    if (store.tool !== "select" || object?.shape.kind !== "spline") return;
    const target = e.target as Element;
    const handle = target.closest<SVGElement>("[data-point]");
    if (handle) {
      const index = Number(handle.dataset.point);
      store.updateObject(object.id, (o) => {
        if (o.shape.kind !== "spline") return;
        const p = o.shape.points[index];
        if (p) p.corner = !p.corner;
      });
      store.selectPoint(index);
      return;
    }
    if (
      target.closest("[data-object-id]")?.getAttribute("data-object-id") !==
      object.id
    )
      return;
    const pose = poseOf(store.doc.perspective, object);
    const local = pose.toLocal(toCanvas(e));
    const reach = 12 / store.view.zoom / pose.scaleAt(local);
    const span = nearestSpan(object.shape, local, reach);
    if (!span) return;
    store.updateObject(object.id, (o) => {
      if (o.shape.kind === "spline")
        o.shape = insertPoint(o.shape, span.index, snap(span.point));
    });
    store.selectPoint(span.index + 1);
  };

  const penRef = useRef({ pen, finishPen });
  penRef.current = { pen, finishPen };

  useEffect(() => {
    setPen([]);
    setGuides([]);
  }, [tool]);

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement &&
      e.target.matches("input, textarea, select");
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpaceDown(true);
      }
      const { pen, finishPen } = penRef.current;
      if (pen.length) {
        if (e.key === "Enter") finishPen(pen, false);
        if (e.key === "Escape") setPen([]);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    const reset = () => setSpaceDown(false);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", reset);
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const store = useStore.getState();
    const target = e.target as Element;
    // new geometry lands on whole units; grabbing existing things stays exact
    const point = store.tool === "select" ? toCanvas(e) : snap(toCanvas(e));
    (document.activeElement as HTMLElement | null)?.blur?.();

    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      drag.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        viewX: store.view.x,
        viewY: store.view.y,
      };
      setPanning(true);
      svgRef.current!.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    svgRef.current!.setPointerCapture(e.pointerId);

    if (isPointTool(store.tool)) {
      const first = pen[0];
      // the second press of a double-click adds nothing: snapped from the point
      // the first one placed, it would land somewhere else
      const last = penPress.current;
      const again =
        pen.length > 0 &&
        e.timeStamp - last.time < 500 &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) < 4;
      penPress.current = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      if (
        pen.length >= 2 &&
        first &&
        distance(first, point) < 10 / store.view.zoom
      ) {
        finishPen(pen, true);
      } else if (pen.length < MAX_SPLINE_POINTS && !again) {
        setPen([...pen, aimPen(e, toCanvas(e)) ?? point]);
      }
      return;
    }

    if (store.tool === "text") {
      store.addObject({
        id: createId(),
        name: nextName("Text"),
        visible: true,
        x: point.x,
        y: point.y,
        rotation: 0,
        plane: planeFor("text", store.doc.perspective, store.drawPlane),
        scale: 1,
        shape: newText(),
        style: { ...TEXT_STYLE },
        modifiers: [],
        effects: [],
      });
      store.setTool("select");
      focusTextField();
      return;
    }

    if (store.tool !== "select") {
      const id = createId();
      const key = nextKey();
      const name = TOOL_NAMES[store.tool]!;
      const { perspective } = store.doc;
      const plane = planeFor(store.tool, perspective, store.drawPlane);
      store.addObject(
        {
          id,
          name: nextName(name),
          visible: true,
          rotation: 0,
          plane,
          ...shapeOnPlane(perspective, store.tool, plane, point, point, false),
          style:
            store.tool === "line"
              ? { ...DEFAULT_STYLE, fill: null, strokeWidth: 3 }
              : { ...DEFAULT_STYLE },
          modifiers: [],
          effects: [],
        },
        key,
      );
      drag.current = {
        kind: "create",
        id,
        key,
        tool: store.tool,
        plane,
        start: point,
        screen: { x: e.clientX, y: e.clientY },
      };
      return;
    }

    const { perspective } = store.doc;
    const end = target.closest<SVGElement>("[data-vanishing]");
    const vanishing = vanishingPoints(perspective).find(
      (p) => p.id === end?.dataset.vanishing,
    );
    if (vanishing) {
      drag.current = {
        kind: "vanishing",
        key: nextKey(),
        start: point,
        point: vanishing,
      };
      return;
    }

    const current = store.doc.objects.find((o) => o.id === store.selectedId);
    const handle = target.closest<SVGElement>("[data-handle]");
    const gizmo = target.closest<SVGElement>("[data-gizmo]");

    const pointHandle = target.closest<SVGElement>("[data-point]");
    if (current && pointHandle && current.shape.kind === "spline") {
      const index = Number(pointHandle.dataset.point);
      store.selectPoint(index);
      drag.current = {
        kind: "point",
        id: current.id,
        index,
        key: nextKey(),
        pose: poseOf(perspective, current),
      };
      return;
    }
    if (current && gizmo) {
      drag.current = {
        kind: "gizmo",
        id: current.id,
        modifierId: gizmo.dataset.gizmo!,
        key: nextKey(),
        toLocal: poseOf(perspective, current).toLocal,
      };
      return;
    }
    if (current && handle?.dataset.depth) {
      const info = depthHandles(current, perspective)[
        Number(handle.dataset.depth)
      ];
      const px = 1 / store.view.zoom;
      const at = info && placeDepthHandle(info, current, perspective, px);
      if (!at) return;
      const { from, back, to, rate } = at;
      drag.current = {
        kind: "depth",
        id: current.id,
        key: nextKey(),
        handle: info,
        from,
        to,
        rate,
        start: scaleAlong(from, to, back),
        grab: scaleAlong(from, to, point),
      };
      return;
    }
    if (current && handle?.dataset.handle === "rotate") {
      const { minX, minY, maxX, maxY } = shapeBounds(current.shape);
      const center = applyMat(
        rotate(toRadians(current.rotation)),
        scale({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, current.scale),
      );
      const grabbed = sub(planePoint(perspective, current, point), center);
      drag.current = {
        kind: "rotate",
        id: current.id,
        key: nextKey(),
        from: current,
        center,
        startAngle: Math.atan2(grabbed.y, grabbed.x),
      };
      return;
    }
    if (current && handle) {
      const box = shapeBounds(current.shape);
      // a flat shape (e.g. a horizontal line) has nothing to stretch on that axis
      const [hx, hy] = handle.dataset
        .handle!.split(",")
        .map(Number)
        .map((h, axis) => {
          const size = axis === 0 ? box.maxX - box.minX : box.maxY - box.minY;
          return size > 1e-6 ? h : 0;
        });
      const { toLocal } = poseOf(perspective, current);
      const start = toLocal(point);
      drag.current = {
        kind: "resize",
        id: current.id,
        key: nextKey(),
        hx,
        hy,
        shape: current.shape,
        box,
        toLocal,
        grab: {
          x: (hx < 0 ? box.minX : box.maxX) - start.x,
          y: (hy < 0 ? box.minY : box.maxY) - start.y,
        },
      };
      return;
    }

    const hit =
      target.closest<SVGElement>("[data-object-id]")?.dataset.objectId;
    const object = store.doc.objects.find((o) => o.id === hit);
    if (object) {
      store.select(object.id);
      store.selectPoint(null);
      drag.current = {
        kind: "move",
        id: object.id,
        key: nextKey(),
        from: object,
        start: point,
      };
    } else {
      store.select(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const store = useStore.getState();
    const point = toCanvas(e);
    if (isPointTool(store.tool)) setCursor(aimPen(e, point) ?? point);
    const d = drag.current;
    if (!d) return;

    switch (d.kind) {
      case "pan":
        store.setView({
          ...store.view,
          x: d.viewX - (e.clientX - d.startX) / store.view.zoom,
          y: d.viewY - (e.clientY - d.startY) / store.view.zoom,
        });
        break;
      case "move": {
        // on a wall this slides it along the wall, so it gets smaller further off
        const { perspective } = store.doc;
        const next = dragObject(
          perspective,
          d.from,
          d.start,
          point,
          e.shiftKey,
        );
        if (perspective.points === 1 || d.from.plane === "page")
          Object.assign(next, snap(next));
        store.updateObject(d.id, (o) => void Object.assign(o, next), d.key);
        break;
      }
      case "resize": {
        const raw = d.toLocal(point);
        const local = snap({ x: raw.x + d.grab.x, y: raw.y + d.grab.y });
        const box = { ...d.box };
        if (d.hx < 0) box.minX = Math.min(local.x, box.maxX - 1);
        if (d.hx > 0) box.maxX = Math.max(local.x, box.minX + 1);
        if (d.hy < 0) box.minY = Math.min(local.y, box.maxY - 1);
        if (d.hy > 0) box.maxY = Math.max(local.y, box.minY + 1);
        const w0 = d.box.maxX - d.box.minX;
        const h0 = d.box.maxY - d.box.minY;
        if (e.shiftKey && d.hx !== 0 && d.hy !== 0 && w0 > 0 && h0 > 0) {
          const k = Math.max(
            (box.maxX - box.minX) / w0,
            (box.maxY - box.minY) / h0,
          );
          if (d.hx < 0) box.minX = box.maxX - w0 * k;
          else box.maxX = box.minX + w0 * k;
          if (d.hy < 0) box.minY = box.maxY - h0 * k;
          else box.maxY = box.minY + h0 * k;
        }
        store.updateObject(
          d.id,
          (o) => void (o.shape = resizeShape(d.shape, d.box, box)),
          d.key,
        );
        break;
      }
      case "vanishing": {
        let dx = point.x - d.start.x;
        let dy = point.y - d.start.y;
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const { x, y } = snap({ x: d.point.x + dx, y: d.point.y + dy });
        store.change(({ perspective: p }) => {
          p.y = y;
          if (d.point.id === "one") p.x = x;
          else if (d.point.id === "left")
            p.left = Math.min(x, p.right - MIN_SPREAD);
          else p.right = Math.max(x, p.left + MIN_SPREAD);
        }, d.key);
        break;
      }
      case "depth": {
        const k = Math.min(
          // copies towards the viewer (typed in the panel) soon pass the viewer
          // and vanish, so the handle never moves them further that way
          Math.max(1, d.start),
          Math.max(
            MIN_DEPTH_SCALE,
            d.start + scaleAlong(d.from, d.to, point) - d.grab,
          ),
        );
        const { modifierId, key, plane } = d.handle;
        const depth = Math.round(depthForScale(k, 1 / d.rate));
        store.setDepth(d.id, modifierId, key, depth, d.key, plane);
        break;
      }
      case "rotate": {
        const { perspective } = store.doc;
        const at = sub(planePoint(perspective, d.from, point), d.center);
        const angle = Math.atan2(at.y, at.x);
        let degrees = d.from.rotation + toDegrees(angle - d.startAngle);
        if (e.shiftKey) degrees = Math.round(degrees / 15) * 15;
        degrees = Math.round(((degrees % 360) + 360) % 360);
        store.updateObject(
          d.id,
          (o) => rotateAboutCenter(o, degrees, perspective),
          d.key,
        );
        break;
      }
      case "point": {
        const object = store.doc.objects.find((o) => o.id === d.id);
        if (object?.shape.kind !== "spline") break;
        // line up with the points on either side of the dragged one
        const { points, closed } = object.shape;
        const n = points.length;
        const from = [d.index - 1, d.index + 1]
          .filter((i) => closed || (i >= 0 && i < n))
          .map((i) => d.pose.toCanvas(points[(i + n) % n]));
        const onGuide = aim(e, point, from);
        const local = onGuide
          ? d.pose.toLocal(onGuide)
          : snap(d.pose.toLocal(point));
        store.updateObject(
          d.id,
          (o) => {
            if (o.shape.kind !== "spline") return;
            const p = o.shape.points[d.index];
            if (p) Object.assign(p, local);
          },
          d.key,
        );
        break;
      }
      case "gizmo": {
        const local = d.toLocal(point);
        store.updateItem(
          "modifiers",
          d.id,
          d.modifierId,
          (m) => {
            const def = getModifier(m.type);
            if (def?.gizmo)
              Object.assign(m.params, def.gizmo.move(m.params, local));
          },
          d.key,
        );
        break;
      }
      case "create": {
        // in perspective, Shift locks a line to the guides instead of 45° steps
        const { perspective } = store.doc;
        const guided = d.tool === "line" && perspective.enabled;
        const next = guided
          ? draggedShape(
              d.tool,
              d.start,
              aim(e, point, [d.start]) ?? snap(point),
              false,
            )
          : shapeOnPlane(
              perspective,
              d.tool,
              d.plane,
              d.start,
              snap(point),
              e.shiftKey,
            );
        store.updateObject(d.id, (o) => void Object.assign(o, next), d.key);
        break;
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (d) setGuides([]);
    if (d?.kind !== "create") return;
    const store = useStore.getState();
    const made = store.doc.objects.find((o) => o.id === d.id);
    const size = made ? shapeBounds(made.shape) : null;
    // also catches short drags that snapped back to nothing at high zoom
    const empty =
      !size || (size.maxX - size.minX < 1 && size.maxY - size.minY < 1);
    if (empty || distance(d.screen, { x: e.clientX, y: e.clientY }) < 4) {
      // a plain click: drop a default-sized shape centred on the cursor
      const h = d.tool === "line" ? 0 : 50;
      const { shape } = draggedShape(
        d.tool,
        { x: -50, y: -h },
        { x: 50, y: h },
        false,
      );
      const next = { ...d.start, scale: 1, shape };
      store.updateObject(d.id, (o) => void Object.assign(o, next), d.key);
    }
    store.setTool("select");
  };

  const cursorStyle = panning
    ? "grabbing"
    : spaceDown
      ? "grab"
      : tool === "select"
        ? "default"
        : "crosshair";
  const px = 1 / view.zoom;
  const penPreview = pen.length && cursor ? [...pen, cursor] : pen;

  return (
    <svg
      ref={svgRef}
      data-testid="canvas"
      className="h-full w-full touch-none select-none bg-neutral-800 outline-none"
      style={{ cursor: cursorStyle }}
      viewBox={`${view.x} ${view.y} ${Math.max(1, viewport.width) / view.zoom} ${Math.max(1, viewport.height) / view.zoom}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      <rect
        x={0}
        y={0}
        width={doc.width}
        height={doc.height}
        fill={doc.background ?? "url(#checker)"}
        stroke="#000"
        strokeOpacity={0.4}
        strokeWidth={px}
      />
      <defs>
        <pattern
          id="checker"
          width={16}
          height={16}
          patternUnits="userSpaceOnUse"
        >
          <rect width={16} height={16} fill="#fff" />
          <path d="M0 0h8v8H0zM8 8h8v8H8z" fill="#e5e5e5" />
        </pattern>
      </defs>

      <g
        style={
          tool === "select" && !spaceDown
            ? { cursor: "move" }
            : { pointerEvents: "none" }
        }
      >
        {doc.objects.map(
          (o) =>
            o.visible && (
              <ObjectView
                key={o.id}
                object={o}
                zoom={view.zoom}
                perspective={doc.perspective}
              />
            ),
        )}
      </g>

      {doc.perspective.enabled && (
        <>
          <PerspectiveGuides
            perspective={doc.perspective}
            width={doc.width}
            height={doc.height}
            zoom={view.zoom}
            interactive={tool === "select" && !spaceDown}
          />
          <SnapGuides guides={guides} zoom={view.zoom} />
        </>
      )}

      {selected && selected.visible && tool === "select" && (
        <SelectionOverlay object={selected} zoom={view.zoom} />
      )}

      {penPreview.length > 0 && (
        <g pointerEvents="none">
          <path
            d={pathData([
              tool === "curve"
                ? splineSubpath({
                    kind: "spline",
                    points: penPreview.map((p) => ({ ...p, corner: false })),
                    closed: false,
                    smoothness: 1,
                  })
                : polyline(penPreview, false),
            ])}
            fill="none"
            stroke="#f97316"
            strokeWidth={1.5 * px}
          />
          {pen.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={(i === 0 ? 5 : 3) * px}
              fill="#fff"
              stroke="#f97316"
              strokeWidth={1.5 * px}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
