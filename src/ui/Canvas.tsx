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
  drawnGeometry,
  evaluateStack,
  heldAt,
  objectFilter,
  objectTransformAttr,
  piecePaint,
  rotateAboutCenter,
} from "../core/evaluate";
import {
  BBox,
  Piece,
  bboxHeight,
  bboxWidth,
  bounds,
  pathData,
  polyline,
} from "../core/geometry";
import { nearestCorner } from "../core/corners";
import { EdgeOptions, Mark, landOnEdge, moveAgainst } from "../core/edges";
import {
  GroupFrame,
  Position,
  cornersOf,
  groupFrame,
  growth,
  moveTogether,
  scaleTogether,
  seenBox,
} from "../core/group";
import {
  GuideLine,
  MIN_SPREAD,
  Perspective,
  Placement,
  Plane,
  Pose,
  VanishingPoint,
  DepthLine,
  areOnPlane,
  clearOfEdge,
  depthAt,
  furthestOffset,
  offsetTo,
  ontoPlane,
  planeIn,
  drag as dragObject,
  planePoint,
  pointReach,
  poseOf,
  sceneFor,
  snapToPerspective,
  vanishingPoints,
} from "../core/perspective";
import { hasDepth, projectGeometry } from "../core/project";
import { createId } from "../core/random";
import { addPoint, smoothSide } from "../core/sides";
import { Shape, fillsItsBox, resizeShape, shapeBounds } from "../core/shapes";
import { MAX_SPLINE_POINTS, nearestSpan, splineSubpath } from "../core/spline";
import { newText } from "../core/text";
import {
  Vec,
  add,
  applyMat,
  distance,
  rotation as rotate,
  scale,
  sub,
  toDegrees,
  toRadians,
} from "../core/vec";
import { getModifier } from "../modifiers";
import {
  State,
  Tool,
  clampZoom,
  onlySelected,
  sidePickOf,
  useSelectedObject,
  useSidePick,
  toMove,
  useToMove,
  useStore,
} from "../state/store";
import { GroupOverlay } from "./GroupOverlay";
import { PerspectiveGuides, SnapGuides } from "./PerspectiveGuides";
import { ACCENT, SelectionOverlay } from "./SelectionOverlay";
import { SidePicker } from "./SidePicker";
import { TouchBar } from "./TouchBar";
import { switchCorner } from "./actions";
import {
  DepthHandleInfo,
  depthHandles,
  placeDepthHandles,
} from "./depthHandles";
import {
  afterOthers,
  draggedShape,
  drawnPath,
  endsAt,
  shapeOnPlane,
  snap,
  startOn,
} from "./drawnShape";
import { focusTextField } from "./focus";
import { toggled, toggledAll } from "./selection";
import { DOUBLE_TAP_MS, FINGER_REACH, Pointer, useFingers } from "./useFingers";

type Drag =
  | {
      kind: "pan";
      /** A finger on the empty canvas: if it is a tap, it selects nothing. */
      deselects: boolean;
      startX: number;
      startY: number;
      viewX: number;
      viewY: number;
    }
  | {
      kind: "move";
      key: string;
      /** The one that was grabbed, and everything that moves, as they were. */
      lead: SceneObject;
      objects: SceneObject[];
      start: Vec;
      /** The spot that follows the pointer (`heldAt`). */
      held: Vec;
      /** What gets selected if it is only a click, when that is a change. */
      clickIds: string[] | null;
    }
  | {
      kind: "scale";
      key: string;
      objects: SceneObject[];
      frame: GroupFrame;
      toFrame: Pose["toLocal"];
      /** The corner that is pulled, and the opposite one, which stays. */
      corner: Vec;
      anchor: Vec;
      /** Corner minus pointer at the start. */
      grab: Vec;
    }
  | {
      /** A box drawn on the empty canvas selects what is inside. */
      kind: "marquee";
      start: Vec;
      /** What was selected and stays so. */
      ids: string[];
    }
  | {
      kind: "resize";
      id: string;
      key: string;
      hx: number;
      hy: number;
      shape: Shape;
      box: BBox;
      pose: Pose;
      /**
       * Edge position minus pointer at the start, so the edge doesn't jump to the
       * pointer; 0 along the edge.
       */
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
      line: DepthLine;
      /** How far along the line it was, and where on it the pointer grabbed. */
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

const NO_GUIDES: GuideLine[] = [];
const NO_MARKS: Mark[] = [];

/** How many screen pixels away still counts as on a guide or the horizon. */
const NEAR = 8;

/** Screen pixels the pointer can stray before a click becomes a drag. */
const CLICK_SLACK = 4;

/** Everything that can be dragged on its own, apart from the objects. */
const HANDLES =
  "[data-handle], [data-point], [data-gizmo], [data-group-corner], [data-vanishing]";

/** The middle of something on the canvas, on the screen. */
const middleOf = (el: Element): Vec => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};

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

/** What something new is drawn on. */
const planeFor = (perspective: Perspective, chosen: Plane) =>
  perspective.enabled ? planeIn(perspective, chosen) : "page";

/** A drawn point on whole units, which on a wall or floor are those of the canvas. */
const wholeIn = (pose: Pose, isFlat: boolean, p: Vec) =>
  isFlat ? snap(pose.toLocal(p)) : pose.toLocal(snap(p));

/** The plane that a point has to stay on. */
interface On {
  plane: Plane;
  /** The closest spot on it, on the line from `from` if that is given. */
  onto(p: Vec, from?: Vec): Vec;
}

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
  const { shape, x, y, rotation, plane, scale, style } = object;
  const flat = useMemo(
    () => evaluateStack(shape, object.modifiers),
    [shape, object.modifiers],
  );
  // shapes flat on the page look the same wherever they or the vanishing
  // points are
  const deep = useMemo(() => hasDepth(flat), [flat]);
  const isTurned = planeIn(perspective, plane) !== "page";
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
      object.scale,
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
        strokeWidth={Math.max(
          style.stroke ? style.strokeWidth * scale : 0,
          10 / zoom,
        )}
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
  const [marquee, setMarquee] = useState<BBox | null>(null);
  const [guides, setGuides] = useState(NO_GUIDES);
  const [marks, setMarks] = useState(NO_MARKS);
  /** The last Pen/Curve press, in screen pixels and milliseconds. */
  const penPress = useRef({ x: 0, y: 0, time: -Infinity });
  /**
   * Where the pointer went down on the screen. Until it has left that spot it
   * is a click, which moves nothing; null from then on.
   */
  const clickAt = useRef<Vec | null>(null);
  /** The object that was selected before each of the last two clicks. */
  const selectedBefore = useRef<(string | undefined)[]>([]);

  const doc = useStore((s) => s.doc);
  const view = useStore((s) => s.view);
  const viewport = useStore((s) => s.viewport);
  const tool = useStore((s) => s.tool);
  const drawPlane = useStore((s) => s.drawPlane);
  const group = useToMove();
  const selected = useSelectedObject();
  const sidePick = useSidePick();

  const toCanvas = (e: { clientX: number; clientY: number }): Vec => {
    const rect = svgRef.current!.getBoundingClientRect();
    const v = useStore.getState().view;
    return {
      x: v.x + (e.clientX - rect.left) / v.zoom,
      y: v.y + (e.clientY - rect.top) / v.zoom,
    };
  };

  /**
   * Where a point being drawn or dragged lands: on a corner of another object,
   * or else on an edge, on the perspective guides when they are shown, or where
   * these cross. Null when nothing is near enough (Shift: always follow the
   * guides, Alt: never snap). Also shows what it landed on. The guides are the
   * ones through `from`. It only lands on corners and edges where it fits, and on
   * edges only `along` the line that is given. `ownId` is the object that the
   * point is part of. `on` a wall or floor only its two directions are guides.
   */
  const aim = (
    e: { shiftKey: boolean; altKey: boolean },
    point: Vec,
    from: Vec[],
    {
      align = [],
      ownId,
      along,
      fits: isFree,
      on,
    }: { align?: Vec[]; ownId?: string; on?: On } & EdgeOptions = {},
  ): Vec | null => {
    const { doc, view } = useStore.getState();
    const tolerance = NEAR / view.zoom;
    const { perspective } = doc;
    const others =
      e.altKey || e.shiftKey ? [] : doc.objects.filter((o) => o.id !== ownId);
    const fits = (p: Vec) =>
      (!on || distance(on.onto(p), p) < 1e-3) && (!isFree || isFree(p));
    const corner = nearestCorner(others, perspective, point, tolerance, fits);
    const hit =
      perspective.enabled && !e.altKey && !corner
        ? snapToPerspective(perspective, point, {
            from,
            align,
            tolerance,
            force: e.shiftKey,
            plane: on?.plane,
          })
        : null;
    // a guide goes on past the end of the plane
    if (hit && on) hit.point = on.onto(hit.point, hit.guides[0].from);
    const landOn = (p: Vec, line?: GuideLine) =>
      landOnEdge(others, perspective, p, tolerance, { along: line, fits });
    // on along the guide to an edge, or else whichever is closest
    const both = hit?.guides.length === 1 && landOn(hit.point, hit.guides[0]);
    const edge = both || corner ? null : landOn(point, along);
    const isEdge =
      edge && (!hit || distance(edge.at, point) < distance(hit.point, point));
    const landed = corner
      ? { at: corner, marks: [{ at: corner }] }
      : both || (isEdge ? edge : null);
    setMarks(landed?.marks ?? NO_MARKS);
    setGuides((!isEdge && hit?.guides) || NO_GUIDES);
    return landed?.at ?? hit?.point ?? null;
  };

  /** Stop showing what a point has snapped to. */
  const clearAim = () => {
    setGuides(NO_GUIDES);
    setMarks(NO_MARKS);
  };

  /**
   * What Pen and Curve draw on, and the points so far. Close to the horizon the
   * first one can still go to either side, which `next` decides.
   */
  const penTo = (next: Vec): { plane: Plane; points: Vec[] } => {
    const { perspective } = doc;
    const plane = planeFor(perspective, drawPlane);
    if (pen.length === 1) {
      const near = NEAR / view.zoom;
      return {
        plane,
        points: [startOn(perspective, plane, pen[0], next, near)],
      };
    }
    return {
      plane: areOnPlane(perspective, plane, pen) ? plane : "page",
      points: pen,
    };
  };

  /**
   * Aim the next Pen/Curve point: along the last one, in line with the rest. When
   * it doesn't snap it is the spot closest to `free`.
   */
  const aimPen = (
    e: { shiftKey: boolean; altKey: boolean },
    point: Vec,
    free: Vec,
  ): Vec => {
    const { perspective } = doc;
    const { plane, points } = penTo(point);
    const onto = (p: Vec, from?: Vec) =>
      points.length
        ? afterOthers(perspective, plane, points, p, from)
        : startOn(perspective, plane, p, p, 0);
    const aimed = aim(e, point, points.slice(-1), {
      align: points.slice(0, -1),
      on: { plane, onto },
    });
    return aimed ?? onto(free);
  };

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
        const zoom = clampZoom(view.zoom * Math.exp(-e.deltaY * 0.01));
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
    // or the browser clicks on what has come under the finger by the time it is
    // lifted, like a button of the TouchBar
    const onTouchStart = (e: TouchEvent) => e.preventDefault();
    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("touchstart", onTouchStart, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
      svg.removeEventListener("touchstart", onTouchStart);
    };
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
    const store = useStore.getState();
    const { perspective } = store.doc;
    const plane = planeFor(perspective, store.drawPlane);
    store.addObject({
      id: createId(),
      name: nextName(smooth ? "Curve" : "Path"),
      visible: true,
      // Pen draws corners, Curve smooth points; both stay editable
      ...drawnPath(perspective, plane, clean, smooth, closed),
      style: closed
        ? { ...DEFAULT_STYLE }
        : { ...DEFAULT_STYLE, fill: null, strokeWidth: 3 },
      modifiers: [],
      effects: [],
    });
    store.setTool("select");
  };
  /**
   * Double-click: finishes a pen/curve drawing; on a path that was already
   * selected, adds a point on the outline or switches a point between corner
   * and smooth.
   */
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement> | Pointer) => {
    const store = useStore.getState();
    if (isPointTool(store.tool)) {
      if (pen.length) finishPen(pen, false);
      return;
    }
    const object = onlySelected(store);
    if (store.tool !== "select" || object?.shape.kind !== "spline") return;
    if (sidePickOf(store)) return;
    // with Space it pans; and not when the first click selected or finished it
    const [first, second] = selectedBefore.current;
    if (spaceDown || first !== object.id || second !== object.id) return;
    // the event itself is always on the canvas, which captures the pointer
    const under = document.elementsFromPoint(e.clientX, e.clientY);
    const isTouch = "pointerType" in e && e.pointerType === "touch";
    const handle = (isTouch ? handleNear(e) : under[0])?.closest<SVGElement>(
      "[data-point]",
    );
    if (handle) {
      switchCorner(object.id, Number(handle.dataset.point));
      return;
    }
    // the outline can be below the handles of the box around it
    // and a finger isn't always right on it
    const isOnObject =
      isTouch ||
      under.some(
        (el) =>
          el.closest<SVGElement>("[data-object-id]")?.dataset.objectId ===
          object.id,
      );
    if (!isOnObject) return;
    const { perspective } = store.doc;
    const reachable = pointReach(perspective, object);
    const pose = poseOf(perspective, object, reachable);
    const isFlat = planeIn(perspective, object.plane) === "page";
    const local = pose.toLocal(toCanvas(e));
    const reach =
      (isTouch ? FINGER_REACH : 12) / store.view.zoom / pose.scaleAt(local);
    const span = nearestSpan(object.shape, local, reach);
    if (!span) return;
    store.updateObject(object.id, (o) =>
      addPoint(o, span.index, wholeIn(pose, isFlat, pose.toCanvas(span.point))),
    );
    store.selectPoint(span.index + 1);
  };

  const penRef = useRef({ pen, finishPen });
  penRef.current = { pen, finishPen };

  useEffect(() => {
    setPen([]);
    clearAim();
  }, [tool]);

  // after a change by a key or the scroll wheel it can be somewhere else, or
  // gone; the next move of the pointer aims again
  useEffect(() => {
    if (!drag.current) clearAim();
  }, [doc.objects, doc.perspective, view]);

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

  /** The handle that is closest to where a finger is, if one is near enough. */
  const handleNear = (e: Pointer, isTap = false): Element | null => {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    // in between its handles there has to be room to move the object
    const ids = useStore.getState().selectedIds;
    const own = under?.closest<SVGElement>("[data-object-id]");
    const isSelected = own && ids.includes(own.dataset.objectId!);
    const box = isSelected ? own.getBoundingClientRect() : null;
    let reach = box
      ? Math.min(FINGER_REACH, Math.max(box.width, box.height) / 5)
      : FINGER_REACH;
    // a tap does nothing to other handles, so there it is for another object
    const isForOther = isTap && own && !isSelected;
    const handles = isForOther ? "[data-point]" : HANDLES;
    if (isForOther) reach /= 2;
    let nearest: Element | null = null;
    for (const handle of svgRef.current!.querySelectorAll(handles)) {
      const away = distance({ x: e.clientX, y: e.clientY }, middleOf(handle));
      if (away > reach) continue;
      reach = away;
      nearest = handle;
    }
    return nearest;
  };

  /** What is under a finger, or else the object right next to it. */
  const objectNear = (e: Pointer): EventTarget => {
    const isObject = (el: EventTarget | null) =>
      el instanceof Element && el.closest("[data-object-id]");
    if (isObject(e.target)) return e.target;
    for (const away of [6, 12]) {
      for (let angle = 0; angle < 360; angle += 45) {
        const by = applyMat(rotate(toRadians(angle)), { x: away, y: 0 });
        const under = document.elementFromPoint(
          e.clientX + by.x,
          e.clientY + by.y,
        );
        if (under && isObject(under)) return under;
      }
    }
    return e.target;
  };

  const onPointerDown = (e: Pointer) => {
    const store = useStore.getState();
    const target = e.target as Element;
    // new geometry lands on whole units; grabbing existing things stays exact
    const point = store.tool === "select" ? toCanvas(e) : snap(toCanvas(e));
    (document.activeElement as HTMLElement | null)?.blur?.();
    clickAt.current = { x: e.clientX, y: e.clientY };
    selectedBefore.current = [
      selectedBefore.current[1],
      onlySelected(store)?.id,
    ];

    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      drag.current = {
        kind: "pan",
        deselects: false,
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
    const isTouch = e.pointerType === "touch";
    if (!isTouch) svgRef.current!.setPointerCapture(e.pointerId);

    if (isPointTool(store.tool)) {
      const first = pen[0];
      // the second press of a double-click adds nothing: snapped from the point
      // the first one placed, it would land somewhere else
      const last = penPress.current;
      const again =
        pen.length > 0 &&
        e.timeStamp - last.time < (isTouch ? DOUBLE_TAP_MS : 500) &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) <
          (isTouch ? FINGER_REACH : 4);
      penPress.current = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      if (
        pen.length >= 2 &&
        first &&
        // zoomed in, it can be on a whole unit that is far from the pointer
        [toCanvas(e), point].some(
          (p) =>
            distance(first, p) <
            (isTouch ? FINGER_REACH : 10) / store.view.zoom,
        )
      ) {
        finishPen(pen, true);
      } else if (pen.length < MAX_SPLINE_POINTS && !again) {
        const at = toCanvas(e);
        setPen([...penTo(at).points, aimPen(e, at, point)]);
      }
      return;
    }

    if (store.tool === "text") {
      const { perspective } = store.doc;
      const plane = planeFor(perspective, store.drawPlane);
      store.addObject({
        id: createId(),
        name: nextName("Text"),
        visible: true,
        ...clearOfEdge(perspective, plane, point),
        rotation: 0,
        plane,
        scale: 1,
        shape: newText(),
        style: { ...TEXT_STYLE },
        modifiers: [],
        effects: [],
      });
      store.setTool("select");
      store.openPanel("properties");
      focusTextField();
      return;
    }

    if (store.tool !== "select") {
      const id = createId();
      const key = nextKey();
      const name = TOOL_NAMES[store.tool]!;
      const { perspective } = store.doc;
      const plane = planeFor(perspective, store.drawPlane);
      const start = aim(e, toCanvas(e), []) ?? point;
      store.addObject(
        {
          id,
          name: nextName(name),
          visible: true,
          rotation: 0,
          plane,
          ...shapeOnPlane(
            perspective,
            store.tool,
            plane,
            start,
            start,
            false,
            NEAR / store.view.zoom,
          ),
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
        start,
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

    const groupCorner = target.closest<SVGElement>("[data-group-corner]");
    if (groupCorner) {
      const objects = toMove(store.doc.objects, store.selectedIds);
      const frame = groupFrame(perspective, objects);
      const { toLocal } = poseOf(perspective, frame.spot);
      const index = Number(groupCorner.dataset.groupCorner);
      const corners = cornersOf(frame.box);
      drag.current = {
        kind: "scale",
        key: nextKey(),
        objects,
        frame,
        toFrame: toLocal,
        corner: corners[index],
        anchor: corners[(index + 2) % 4],
        grab: sub(corners[index], toLocal(point)),
      };
      return;
    }

    const isAdding = e.shiftKey || e.ctrlKey || e.metaKey || store.picksMore;
    const current = onlySelected(store);
    const pick = sidePickOf(store);
    const side = target.closest<SVGElement>("[data-side]")?.dataset.side;
    if (current && pick && side !== undefined) {
      // empty for a part that isn't a side
      const run = side ? smoothSide(current.shape, side) : [];
      store.pickSides({
        ...pick,
        sides: isAdding ? toggledAll(pick.sides, run) : run,
      });
      return;
    }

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
        pose: poseOf(perspective, current, pointReach(perspective, current)),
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
      const infos = depthHandles(current, perspective);
      const index = Number(handle.dataset.depth);
      const info = infos[index];
      const px = 1 / store.view.zoom;
      const at = placeDepthHandles(infos, current, perspective, px)[index];
      if (!info || !at) return;
      drag.current = {
        kind: "depth",
        id: current.id,
        key: nextKey(),
        handle: info,
        line: at.line,
        start: at.offset,
        grab: offsetTo(at.line, point),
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
      const pose = poseOf(perspective, current);
      const start = pose.toLocal(point);
      drag.current = {
        kind: "resize",
        id: current.id,
        key: nextKey(),
        hx,
        hy,
        shape: current.shape,
        box,
        pose,
        grab: {
          x: hx && (hx < 0 ? box.minX : box.maxX) - start.x,
          y: hy && (hy < 0 ? box.minY : box.maxY) - start.y,
        },
      };
      return;
    }

    const hit =
      target.closest<SVGElement>("[data-object-id]")?.dataset.objectId;
    const object = store.doc.objects.find((o) => o.id === hit);
    if (!object && isTouch && !isAdding) {
      drag.current = {
        kind: "pan",
        deselects: true,
        startX: e.clientX,
        startY: e.clientY,
        viewX: store.view.x,
        viewY: store.view.y,
      };
      return;
    }
    if (!object) {
      const ids = isAdding ? store.selectedIds : [];
      store.select(ids);
      drag.current = { kind: "marquee", start: point, ids };
      return;
    }
    const isSelected = store.selectedIds.includes(object.id);
    // pressing on one of several keeps them, to drag them all; only when it
    // turns out to be a click it changes what is selected
    const ids = isSelected
      ? store.selectedIds
      : isAdding
        ? [...store.selectedIds, object.id]
        : [object.id];
    store.select(ids);
    store.selectPoint(null);
    drag.current = {
      kind: "move",
      key: nextKey(),
      lead: object,
      objects: toMove(store.doc.objects, ids),
      start: point,
      held: heldAt(object, point, perspective),
      clickIds: !isSelected
        ? null
        : isAdding
          ? toggled(ids, object.id)
          : ids.length > 1
            ? [object.id]
            : null,
    };
  };

  const onPointerMove = (e: Pointer) => {
    const store = useStore.getState();
    const point = toCanvas(e);
    const d = drag.current;
    if (isPointTool(store.tool)) setCursor(aimPen(e, point, point));
    // shows where a new shape would start
    else if (TOOL_NAMES[store.tool] && !d) aim(e, point, []);
    if (!d) return;
    if (clickAt.current) {
      const at = { x: e.clientX, y: e.clientY };
      if (distance(clickAt.current, at) < CLICK_SLACK) return;
      clickAt.current = null;
      // the browser also calls a click and a quick drag a double-click
      selectedBefore.current = [];
    }

    switch (d.kind) {
      case "pan":
        store.setView({
          ...store.view,
          x: d.viewX - (e.clientX - d.startX) / store.view.zoom,
          y: d.viewY - (e.clientY - d.startY) / store.view.zoom,
        });
        break;
      case "move": {
        // Escape and Delete let go of it
        const isThere = store.doc.objects.some((o) => o.id === d.lead.id);
        if (!isThere || !store.selectedIds.length) {
          clearAim();
          break;
        }
        // on a wall or floor it slides along it, so it gets smaller further off
        const { perspective } = store.doc;
        const next = dragObject(
          perspective,
          d.lead,
          d.held,
          add(d.held, sub(point, d.start)),
          e.shiftKey,
        );
        const ids = new Set(d.objects.map((o) => o.id));
        const met =
          e.altKey || e.shiftKey
            ? null
            : moveAgainst(
                store.doc.objects.filter((o) => !ids.has(o.id)),
                perspective,
                { ...d.lead, ...next },
                poseOf(perspective, d.lead).toLocal(d.held),
                NEAR / store.view.zoom,
              );
        const placesFor = (to: Position) =>
          moveTogether(perspective, d.objects, d.lead, to);
        let places = met && placesFor(met.to);
        // when another one can't come along all the way it doesn't snap
        if (places?.get(d.lead) !== met?.to) places = null;
        setMarks((places && met?.marks) || NO_MARKS);
        if (!places) {
          if (planeIn(perspective, d.lead.plane) === "page")
            Object.assign(next, snap(next));
          places = placesFor(next);
        }
        const found = places;
        store.placeSelected(() => found, d.key);
        break;
      }
      case "scale": {
        const p = add(d.toFrame(point), d.grab);
        // in steps that are still finer than a pixel
        const grow = Math.round(growth(d.anchor, d.corner, p) * 1000) / 1000;
        store.placeSelected(
          (perspective) =>
            scaleTogether(
              perspective,
              d.objects,
              d.frame,
              d.anchor,
              Math.max(0.01, grow),
            ),
          d.key,
        );
        break;
      }
      case "marquee": {
        const box = bounds([[polyline([d.start, point], false)]]);
        const { perspective, objects } = store.doc;
        const inside = objects.filter((o) => {
          if (!o.visible || d.ids.includes(o.id)) return false;
          const seen = seenBox(perspective)(o);
          return (
            seen.minX >= box.minX &&
            seen.maxX <= box.maxX &&
            seen.minY >= box.minY &&
            seen.maxY <= box.maxY
          );
        });
        setMarquee(box);
        store.select([...d.ids, ...inside.map((o) => o.id)]);
        break;
      }
      case "resize": {
        const { toLocal, toCanvas } = d.pose;
        const held = add(toLocal(point), d.grab);
        const start = toCanvas(held);
        // a side only goes one way, to where an edge crosses that
        const isSide = !d.hx || !d.hy;
        const ahead = toCanvas(add(held, { x: d.hx, y: d.hy }));
        const corner = !fillsItsBox(d.shape)
          ? null
          : aim(e, start, [], {
              ownId: d.id,
              along: isSide
                ? {
                    from: start,
                    dir: scale(sub(ahead, start), 1 / distance(start, ahead)),
                  }
                : undefined,
              fits: (corner) => {
                const { x, y } = toLocal(corner);
                return (
                  // not beyond the horizon, where the object can't follow
                  distance(toCanvas({ x, y }), corner) < 1e-3 &&
                  (d.hx >= 0 || x < d.box.maxX - 1) &&
                  (d.hx <= 0 || x > d.box.minX + 1) &&
                  (d.hy >= 0 || y < d.box.maxY - 1) &&
                  (d.hy <= 0 || y > d.box.minY + 1)
                );
              },
            });
        const local = corner ? toLocal(corner) : snap(held);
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
        const offset = Math.max(
          // copies towards the viewer (typed in the panel) soon pass the viewer
          // and vanish, so the handle never moves them further that way
          Math.min(0, d.start),
          Math.min(
            furthestOffset(d.line),
            d.start + offsetTo(d.line, point) - d.grab,
          ),
        );
        const { modifierId, key, plane } = d.handle;
        const depth = Math.round(depthAt(d.line, offset));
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
        const { perspective } = store.doc;
        const plane = planeIn(perspective, object.plane);
        const aimed = aim(e, point, from, {
          ownId: d.id,
          // the points next to it have to stay apart from it
          fits: (corner) => from.every((p) => distance(p, corner) > 1e-6),
          on: {
            plane,
            onto: (p, from) =>
              ontoPlane(
                perspective,
                object,
                p,
                pointReach(perspective, object),
                from,
              ),
          },
        });
        const local = aimed
          ? d.pose.toLocal(aimed)
          : wholeIn(d.pose, plane === "page", point);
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
        const { perspective } = store.doc;
        const { tool, plane, start } = d;
        const shapeTo = (end: Vec, isExact = false) =>
          shapeOnPlane(
            perspective,
            tool,
            plane,
            start,
            end,
            e.shiftKey,
            NEAR / store.view.zoom,
            isExact,
          );
        const drawTo = () => {
          if (tool === "line") {
            const near = NEAR / store.view.zoom;
            const from = startOn(perspective, plane, start, point, near);
            const onto = (p: Vec, along?: Vec) =>
              afterOthers(perspective, plane, [from], p, along);
            const aimed = aim(e, point, [from], {
              ownId: d.id,
              fits: (corner) => distance(corner, from) > 1e-6,
              on: { plane, onto },
            });
            const end = aimed ?? snap(point);
            // in perspective, Shift locks to the guides instead of 45° steps
            return plane === "page" && (aimed || perspective.enabled)
              ? draggedShape(tool, start, end, false)
              : shapeTo(end);
          }
          const corner = aim(e, point, [], {
            ownId: d.id,
            fits: (corner) =>
              endsAt(perspective, { ...shapeTo(corner, true), plane }, corner),
          });
          return corner ? shapeTo(corner, true) : shapeTo(snap(point));
        };
        const next = drawTo();
        store.updateObject(d.id, (o) => void Object.assign(o, next), d.key);
        break;
      }
    }
  };

  const onPointerUp = (e: Pointer) => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    setMarquee(null);
    if (d || e.type === "pointercancel") clearAim();
    const store = useStore.getState();
    const isClick = clickAt.current && e.type !== "pointercancel";
    if (d?.kind === "move" && d.clickIds && isClick) store.select(d.clickIds);
    if (d?.kind === "pan" && d.deselects && isClick) store.select([]);
    if (d?.kind !== "create") return;
    const made = store.doc.objects.find((o) => o.id === d.id);
    const size = made ? shapeBounds(made.shape) : null;
    // also catches short drags that snapped back to nothing at high zoom
    const empty = !size || Math.max(bboxWidth(size), bboxHeight(size)) < 1e-3;
    if (empty || distance(d.screen, { x: e.clientX, y: e.clientY }) < 4) {
      // a plain click: drop a default-sized shape centred on the cursor
      const h = d.tool === "line" ? 0 : 50;
      const { shape } = draggedShape(
        d.tool,
        { x: -50, y: -h },
        { x: 50, y: h },
        false,
      );
      const at = clearOfEdge(store.doc.perspective, d.plane, d.start);
      const next = { ...at, scale: 1, shape };
      store.updateObject(d.id, (o) => void Object.assign(o, next), d.key);
    }
    store.setTool("select");
  };

  /** How things were before what the finger does now. */
  const beforeTouch = useRef<{ time: number; state: Partial<State> } | null>(
    null,
  );
  const stopTouch = (isKept: boolean) => {
    const before = beforeTouch.current;
    beforeTouch.current = null;
    drag.current = null;
    clickAt.current = null;
    setPanning(false);
    setMarquee(null);
    setCursor(null);
    clearAim();
    if (!before) return;
    useStore.getState().endHold(isKept);
    if (!isKept) useStore.setState(before.state);
  };
  const fingers = useFingers({
    press(e) {
      const { selectedIds, selectedPoint, sidePick, startHold } =
        useStore.getState();
      beforeTouch.current = {
        time: performance.now(),
        state: { selectedIds, selectedPoint, sidePick },
      };
      startHold();
      onPointerDown(e);
    },
    move: onPointerMove,
    release(e) {
      onPointerUp(e);
      useStore.getState().endHold(true);
      beforeTouch.current = null;
      // no finger, so there is no next point to show
      setCursor(null);
      clearAim();
    },
    doubleTap: onDoubleClick,
    placesOnLift: () => isPointTool(tool) || tool === "text",
    reach(e, isTap) {
      const none = { x: 0, y: 0 };
      // a side is as large as it looks
      if (tool !== "select" || sidePick) return { target: e.target, by: none };
      const handle = handleNear(e, isTap);
      return handle
        ? {
            target: handle,
            by: sub(middleOf(handle), { x: e.clientX, y: e.clientY }),
          }
        : { target: objectNear(e), by: none };
    },
    interrupt() {
      const d = drag.current;
      const before = beforeTouch.current;
      const isLooking = d?.kind === "pan" || d?.kind === "marquee";
      // who has been dragging for a while doesn't want to lose that
      const isLong = before && performance.now() - before.time > 400;
      if (d && !isLooking && isLong) return false;
      stopTouch(false);
      return true;
    },
    abandon: () => stopTouch(true),
  });
  /** If the last pointer taps: the browser doesn't always see two of those. */
  const isTapped = useRef(false);
  const byPointer =
    (touch: (e: Pointer) => void, other: (e: Pointer) => void) =>
    (e: Pointer) => {
      const isFinger = e.pointerType === "touch";
      isTapped.current = isFinger || e.pointerType === "pen";
      (isFinger ? touch : other)(e);
    };

  const cursorStyle = panning
    ? "grabbing"
    : spaceDown
      ? "grab"
      : tool === "select"
        ? "default"
        : "crosshair";
  const px = 1 / view.zoom;
  const drawing = pen.length ? penTo(cursor ?? pen[0]) : null;
  const preview =
    drawing &&
    drawnPath(
      doc.perspective,
      drawing.plane,
      cursor ? [...drawing.points, cursor] : drawing.points,
      tool === "curve",
      false,
    );

  return (
    <div className="relative h-full w-full">
      <svg
        ref={svgRef}
        data-testid="canvas"
        className="h-full w-full touch-none select-none bg-neutral-800 outline-none"
        style={{ cursor: cursorStyle }}
        viewBox={`${view.x} ${view.y} ${Math.max(1, viewport.width) / view.zoom} ${Math.max(1, viewport.height) / view.zoom}`}
        onPointerDown={byPointer(fingers.onDown, onPointerDown)}
        onPointerMove={byPointer(fingers.onMove, onPointerMove)}
        onPointerUp={byPointer(fingers.onUp, (e) => {
          const isTap = e.pointerType === "pen" && clickAt.current;
          onPointerUp(e);
          if (isTap) fingers.onTap(e);
        })}
        onPointerCancel={byPointer(fingers.onUp, onPointerUp)}
        onPointerLeave={() => drag.current || clearAim()}
        onDoubleClick={(e) => isTapped.current || onDoubleClick(e)}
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
          <PerspectiveGuides
            perspective={doc.perspective}
            width={doc.width}
            height={doc.height}
            zoom={view.zoom}
            interactive={tool === "select" && !spaceDown}
          />
        )}

        {selected && sidePick && (
          <SidePicker
            object={selected}
            picked={sidePick.sides}
            zoom={view.zoom}
          />
        )}
        {selected && selected.visible && tool === "select" && !sidePick && (
          <SelectionOverlay object={selected} zoom={view.zoom} />
        )}
        {!selected && group.some((o) => o.visible) && tool === "select" && (
          <GroupOverlay objects={group} zoom={view.zoom} />
        )}
        <SnapGuides guides={guides} marks={marks} zoom={view.zoom} />
        {marquee && (
          <rect
            x={marquee.minX}
            y={marquee.minY}
            width={bboxWidth(marquee)}
            height={bboxHeight(marquee)}
            fill={ACCENT}
            fillOpacity={0.08}
            stroke={ACCENT}
            strokeWidth={px}
            pointerEvents="none"
          />
        )}

        {preview && (
          <g pointerEvents="none">
            <path
              data-testid="pen-preview"
              transform={objectTransformAttr(preview)}
              d={drawnGeometry({ ...preview, modifiers: [] }, doc.perspective)
                .map(pathData)
                .join("")}
              fill="none"
              stroke={ACCENT}
              strokeWidth={1.5 * px}
            />
            {drawing?.points.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={(i === 0 ? 5 : 3) * px}
                fill="#fff"
                stroke={ACCENT}
                strokeWidth={1.5 * px}
              />
            ))}
          </g>
        )}
      </svg>
      <TouchBar
        drawn={pen.length}
        isTapping={fingers.isTapping}
        onDropLast={() => setPen(pen.slice(0, -1))}
        onFinish={(closed) => finishPen(pen, closed)}
        onCancel={() => setPen([])}
      />
    </div>
  );
}
