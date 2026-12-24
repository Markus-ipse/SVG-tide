import { useMemo } from "react";
import { SceneObject } from "../core/document";
import { objectScene, objectTransformAttr } from "../core/evaluate";
import { pathData } from "../core/geometry";
import { depthHandle, depthScale } from "../core/perspective";
import { hasDepth, projectGeometry } from "../core/project";
import { shapeBounds, shapeToGeometry } from "../core/shapes";
import { getModifier } from "../modifiers";
import { useStore } from "../state/store";
import { PERSPECTIVE } from "./PerspectiveGuides";
import { depthHandles } from "./depthHandles";

const ACCENT = "#f97316";
const GIZMO = "#a855f7";
const FAR = 100000;

const HANDLES: [number, number, string][] = [
  [-1, -1, "nwse-resize"],
  [0, -1, "ns-resize"],
  [1, -1, "nesw-resize"],
  [1, 0, "ew-resize"],
  [1, 1, "nwse-resize"],
  [0, 1, "ns-resize"],
  [-1, 1, "nesw-resize"],
  [-1, 0, "ew-resize"],
];

/**
 * Handles for the selected object. Like Blender, they act on the ORIGINAL
 * shape (drawn as an orange outline); the modifiers follow along.
 */
export function SelectionOverlay({
  object,
  zoom,
}: {
  object: SceneObject;
  zoom: number;
}) {
  const px = 1 / zoom;
  const selectedPoint = useStore((s) => s.selectedPoint);
  const shapeBox = shapeBounds(object.shape);
  // a path's points sit on its bounding box, so push the resize box out a
  // little to keep its handles clear of the point handles
  const pad = object.shape.kind === "spline" ? 12 * px : 0;
  const box = {
    minX: shapeBox.minX - pad,
    minY: shapeBox.minY - pad,
    maxX: shapeBox.maxX + pad,
    maxY: shapeBox.maxY + pad,
  };
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  const perspective = useStore((s) => s.doc.perspective);
  const { shape, modifiers, x, y, rotation } = object;
  const scene = useMemo(
    () => objectScene({ x, y, rotation }, perspective),
    [x, y, rotation, perspective],
  );
  const handles = useMemo(
    () => depthHandles({ shape, modifiers }, perspective.enabled),
    [shape, modifiers, perspective.enabled],
  );
  const flat = useMemo(() => shapeToGeometry(shape), [shape]);
  const deep = hasDepth(flat) ? scene : null;
  const outline = useMemo(
    () => (deep ? projectGeometry(flat, deep) : flat).map(pathData).join(""),
    [flat, deep],
  );

  return (
    <g transform={objectTransformAttr(object)}>
      <path
        d={outline}
        fill="none"
        stroke={ACCENT}
        strokeWidth={1.5 * px}
        pointerEvents="none"
      />
      <rect
        x={box.minX}
        y={box.minY}
        width={box.maxX - box.minX}
        height={box.maxY - box.minY}
        fill="none"
        stroke={ACCENT}
        strokeOpacity={0.6}
        strokeWidth={px}
        strokeDasharray={`${4 * px} ${3 * px}`}
        pointerEvents="none"
      />

      {/* rotate handle */}
      <line
        x1={midX}
        y1={box.minY}
        x2={midX}
        y2={box.minY - 22 * px}
        stroke={ACCENT}
        strokeWidth={px}
        pointerEvents="none"
      />
      <circle
        data-handle="rotate"
        cx={midX}
        cy={box.minY - 22 * px}
        r={4.5 * px}
        fill="#fff"
        stroke={ACCENT}
        strokeWidth={1.5 * px}
        style={{ cursor: "grab" }}
      />

      {HANDLES.map(([hx, hy, cursor]) => (
        <rect
          key={`${hx},${hy}`}
          data-handle={`${hx},${hy}`}
          x={midX + (hx * (box.maxX - box.minX)) / 2 - 4 * px}
          y={midY + (hy * (box.maxY - box.minY)) / 2 - 4 * px}
          width={8 * px}
          height={8 * px}
          fill="#fff"
          stroke={ACCENT}
          strokeWidth={1.5 * px}
          style={{ cursor }}
        />
      ))}

      {/* path points: diamonds are corners, circles smooth points */}
      {object.shape.kind === "spline" &&
        object.shape.points.map((p, i) => {
          const selected = i === selectedPoint;
          const r = (selected ? 5 : 4) * px;
          const common = {
            fill: selected ? ACCENT : "#fff",
            stroke: ACCENT,
            strokeWidth: 1.5 * px,
          };
          return (
            <g key={i} data-point={i} style={{ cursor: "move" }}>
              <title>
                Drag to move · double-click for a{" "}
                {p.corner ? "smooth point" : "corner"} · Delete removes it
              </title>
              <circle cx={p.x} cy={p.y} r={9 * px} fill="transparent" />
              {p.corner ? (
                <rect
                  x={p.x - r}
                  y={p.y - r}
                  width={2 * r}
                  height={2 * r}
                  transform={`rotate(45 ${p.x} ${p.y})`}
                  {...common}
                />
              ) : (
                <circle cx={p.x} cy={p.y} r={r} {...common} />
              )}
            </g>
          );
        })}

      {handles.map((handle, i) => {
        const k = depthScale(handle.value, scene.distance);
        const { vanishing } = scene;
        const depth = depthHandle(handle.box, vanishing, k, px, handle.rank);
        if (!depth) return null;
        const { corner, back, at } = depth;
        // the line starts where the handle can't go beyond: at the corner, or
        // further out when it has been pulled towards the viewer
        const from = k > 1 ? back : corner;
        const r = 5.5 * px;
        return (
          <g key={handle.modifierId ?? "new"}>
            <line
              x1={from.x}
              y1={from.y}
              x2={vanishing.x}
              y2={vanishing.y}
              stroke={PERSPECTIVE}
              strokeWidth={1.25 * px}
              strokeDasharray={`${5 * px} ${4 * px}`}
              pointerEvents="none"
            />
            <g data-handle="depth" data-depth={i} style={{ cursor: "move" }}>
              <title>{handle.title}</title>
              <circle cx={at.x} cy={at.y} r={11 * px} fill="transparent" />
              {/* round for the shape's own depth, square for copies */}
              <rect
                x={at.x - r}
                y={at.y - r}
                width={2 * r}
                height={2 * r}
                rx={handle.extrudes ? r : 1.5 * px}
                fill={PERSPECTIVE}
                stroke="#fff"
                strokeWidth={1.5 * px}
              />
            </g>
          </g>
        );
      })}

      {/* modifier gizmos, on top so they stay reachable */}
      {object.modifiers.map((m) => {
        const gizmo = m.enabled ? getModifier(m.type)?.gizmo : undefined;
        if (!gizmo) return null;
        const p = gizmo.point(m.params);
        const guides = gizmo.guides?.(m.params);
        // A single axis line can be grabbed anywhere along it, so park its
        // handle just outside the bounding box, clear of the resize handles.
        const h = { ...p };
        if (guides?.vertical && !guides.horizontal) h.y = box.maxY + 26 * px;
        if (guides?.horizontal && !guides.vertical) h.x = box.maxX + 26 * px;
        return (
          <g key={m.id}>
            <g
              stroke={GIZMO}
              strokeWidth={px}
              strokeDasharray={`${6 * px} ${4 * px}`}
              pointerEvents="none"
            >
              {guides?.vertical && (
                <line x1={p.x} y1={-FAR} x2={p.x} y2={FAR} />
              )}
              {guides?.horizontal && (
                <line x1={-FAR} y1={p.y} x2={FAR} y2={p.y} />
              )}
            </g>
            <g data-gizmo={m.id} style={{ cursor: "move" }}>
              <title>{`${m.name}: drag to move`}</title>
              <circle cx={h.x} cy={h.y} r={10 * px} fill="transparent" />
              <circle
                cx={h.x}
                cy={h.y}
                r={5 * px}
                fill="#fff"
                stroke={GIZMO}
                strokeWidth={2 * px}
              />
              <circle cx={h.x} cy={h.y} r={1.5 * px} fill={GIZMO} />
            </g>
          </g>
        );
      })}
    </g>
  );
}
