import { useMemo } from "react";
import { SceneObject } from "../core/document";
import { objectTransformAttr } from "../core/evaluate";
import { bboxCenter, pathData, polyline } from "../core/geometry";
import { poseOf } from "../core/perspective";
import { projectGeometry } from "../core/project";
import { shapeBounds, shapeToGeometry } from "../core/shapes";
import { getModifier } from "../modifiers";
import { Vec, add, scale as times, sub } from "../core/vec";
import { useStore } from "../state/store";
import { PERSPECTIVE } from "./PerspectiveGuides";
import { useGrow } from "./useMedia";
import { depthHandles, depthTargets, placeDepthHandles } from "./depthHandles";

export const ACCENT = "#f97316";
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
  /** The same for handles, which are bigger for a finger. */
  const big = px * useGrow();
  const selectedPoint = useStore((s) => s.selectedPoint);
  const perspective = useStore((s) => s.doc.perspective);
  const { shape, modifiers, x, y, rotation, plane, scale } = object;
  const pose = useMemo(
    () => poseOf(perspective, { x, y, rotation, plane, scale }),
    [x, y, rotation, plane, scale, perspective],
  );
  const at = pose.toDrawn;
  const shapeBox = shapeBounds(object.shape);
  /** A screen pixel in local units, around the middle of the shape. */
  const unit = px / pose.scaleAt(bboxCenter(shapeBox));
  // a path's points sit on its bounding box, so push the resize box out a
  // little to keep its handles clear of the point handles
  const pad = object.shape.kind === "spline" ? 12 * unit : 0;
  const box = {
    minX: shapeBox.minX - pad,
    minY: shapeBox.minY - pad,
    maxX: shapeBox.maxX + pad,
    maxY: shapeBox.maxY + pad,
  };
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  const { enabled } = perspective;
  const targets = useMemo(
    () => depthTargets({ shape, modifiers }, enabled),
    [shape, modifiers, enabled],
  );
  const handles = depthHandles(object, perspective, targets);
  const places = placeDepthHandles(handles, object, perspective, px);
  const flat = useMemo(() => shapeToGeometry(shape), [shape]);
  const outline = useMemo(
    () => projectGeometry(flat, pose.scene).map(pathData).join(""),
    [flat, pose],
  );
  const transform = objectTransformAttr(object);
  /** A straight line, as seen on the object's plane. */
  const line = (points: Vec[], closed = false) =>
    projectGeometry([[polyline(points, closed)]], pose.scene)
      .map(pathData)
      .join("");
  /** The spot so many screen pixels outside the box, from a local point on it. */
  const outside = (edge: Vec, dir: Vec, pixels: number) => {
    const from = at(edge);
    const by = sub(at(add(edge, times(dir, pixels * unit))), from);
    return add(from, times(by, (pixels * px) / (Math.hypot(by.x, by.y) || 1)));
  };
  const top = at({ x: midX, y: box.minY });
  const rotateAt = outside({ x: midX, y: box.minY }, { x: 0, y: -1 }, 22);

  return (
    <>
      <g transform={transform}>
        <path
          d={outline}
          fill="none"
          stroke={ACCENT}
          strokeWidth={1.5 * px}
          pointerEvents="none"
        />
        <path
          d={line(
            [
              { x: box.minX, y: box.minY },
              { x: box.maxX, y: box.minY },
              { x: box.maxX, y: box.maxY },
              { x: box.minX, y: box.maxY },
            ],
            true,
          )}
          fill="none"
          stroke={ACCENT}
          strokeOpacity={0.6}
          strokeWidth={px}
          strokeDasharray={`${4 * px} ${3 * px}`}
          pointerEvents="none"
        />

        {/* rotate handle */}
        <line
          x1={top.x}
          y1={top.y}
          x2={rotateAt.x}
          y2={rotateAt.y}
          stroke={ACCENT}
          strokeWidth={px}
          pointerEvents="none"
        />
        <circle
          data-handle="rotate"
          cx={rotateAt.x}
          cy={rotateAt.y}
          r={4.5 * big}
          fill="#fff"
          stroke={ACCENT}
          strokeWidth={1.5 * px}
          style={{ cursor: "grab" }}
        />

        {HANDLES.map(([hx, hy, cursor]) => {
          // a straight line has nothing to stretch to the side; the handle would
          // only be in the way in the middle of it
          if (!hx && shapeBox.maxY - shapeBox.minY < 1e-6) return null;
          if (!hy && shapeBox.maxX - shapeBox.minX < 1e-6) return null;
          const p = at({
            x: midX + (hx * (box.maxX - box.minX)) / 2,
            y: midY + (hy * (box.maxY - box.minY)) / 2,
          });
          return (
            <rect
              key={`${hx},${hy}`}
              data-handle={`${hx},${hy}`}
              x={p.x - 4 * big}
              y={p.y - 4 * big}
              width={8 * big}
              height={8 * big}
              fill="#fff"
              stroke={ACCENT}
              strokeWidth={1.5 * px}
              style={{ cursor }}
            />
          );
        })}

        {/* path points: diamonds are corners, circles smooth points */}
        {object.shape.kind === "spline" &&
          object.shape.points.map(({ corner, ...local }, i) => {
            const p = at(local);
            const selected = i === selectedPoint;
            const r = (selected ? 5 : 4) * big;
            const common = {
              fill: selected ? ACCENT : "#fff",
              stroke: ACCENT,
              strokeWidth: 1.5 * px,
            };
            return (
              <g key={i} data-point={i} style={{ cursor: "move" }}>
                <title>
                  Drag to move · double-click for a{" "}
                  {corner ? "smooth point" : "corner"} · Delete removes it
                </title>
                <circle cx={p.x} cy={p.y} r={9 * px} fill="transparent" />
                {corner ? (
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
      </g>

      {handles.map((handle, i) => {
        const depth = places[i];
        if (!depth) return null;
        const { back, at } = depth;
        // the line starts where the handle can't go beyond: at the corner, or
        // further out when it has been pulled towards the viewer
        const from = depth.offset < 0 ? back : depth.line.from;
        // without a vanishing point it goes no further than the handle
        const to = depth.to ?? at;
        const r = 5.5 * big;
        return (
          <g key={`${handle.modifierId ?? "new"} ${handle.plane}`}>
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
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

      <g transform={transform}>
        {/* modifier gizmos, on top so they stay reachable */}
        {object.modifiers.map((m) => {
          const gizmo = m.enabled ? getModifier(m.type)?.gizmo : undefined;
          if (!gizmo) return null;
          const p = gizmo.point(m.params);
          const guides = gizmo.guides?.(m.params);
          // A single axis line can be grabbed anywhere along it, so park its
          // handle just outside the bounding box, clear of the resize handles.
          const h =
            guides?.vertical && !guides.horizontal
              ? outside({ x: p.x, y: box.maxY }, { x: 0, y: 1 }, 26)
              : guides?.horizontal && !guides.vertical
                ? outside({ x: box.maxX, y: p.y }, { x: 1, y: 0 }, 26)
                : at(p);
          return (
            <g key={m.id}>
              <g
                stroke={GIZMO}
                strokeWidth={px}
                strokeDasharray={`${6 * px} ${4 * px}`}
                pointerEvents="none"
              >
                {guides?.vertical && (
                  <path
                    d={line([
                      { x: p.x, y: -FAR },
                      { x: p.x, y: FAR },
                    ])}
                  />
                )}
                {guides?.horizontal && (
                  <path
                    d={line([
                      { x: -FAR, y: p.y },
                      { x: FAR, y: p.y },
                    ])}
                  />
                )}
              </g>
              <g data-gizmo={m.id} style={{ cursor: "move" }}>
                <title>{`${m.name}: drag to move`}</title>
                <circle cx={h.x} cy={h.y} r={10 * px} fill="transparent" />
                <circle
                  cx={h.x}
                  cy={h.y}
                  r={5 * big}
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
    </>
  );
}
