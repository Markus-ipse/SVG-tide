import { memo, useMemo } from "react";
import { SceneObject } from "../core/document";
import { objectTransformAttr } from "../core/evaluate";
import { pathData } from "../core/geometry";
import { cornersOf, groupFrame } from "../core/group";
import { Perspective, poseOf, sceneFor } from "../core/perspective";
import { projectGeometry } from "../core/project";
import { shapeToGeometry } from "../core/shapes";
import { Vec } from "../core/vec";
import { useStore } from "../state/store";
import { ACCENT } from "./SelectionOverlay";
import { useGrow } from "./useMedia";

/** The arrows that point from a corner to the opposite one. */
const cursorAt = (corner: Vec, opposite: Vec) =>
  (corner.x - opposite.x) * (corner.y - opposite.y) > 0
    ? "nwse-resize"
    : "nesw-resize";

const Outline = memo(function Outline({
  object,
  perspective,
  px,
}: {
  object: SceneObject;
  perspective: Perspective;
  px: number;
}) {
  const flat = useMemo(() => shapeToGeometry(object.shape), [object.shape]);
  const seen = projectGeometry(flat, sceneFor(perspective, object));
  return (
    <path
      transform={objectTransformAttr(object)}
      d={seen.map(pathData).join("")}
      fill="none"
      stroke={ACCENT}
      strokeWidth={1.5 * px}
    />
  );
});

/**
 * The box around several selected objects. Its corners scale them together; on
 * a shared wall or floor it lies on it.
 */
export function GroupOverlay({
  objects,
  zoom,
}: {
  objects: SceneObject[];
  zoom: number;
}) {
  const px = 1 / zoom;
  const big = px * useGrow();
  const perspective = useStore((s) => s.doc.perspective);
  const corners = useMemo(() => {
    const { spot, box } = groupFrame(perspective, objects);
    return cornersOf(box).map(poseOf(perspective, spot).toCanvas);
  }, [objects, perspective]);

  return (
    <>
      <g pointerEvents="none">
        {objects.map((o) => (
          <Outline key={o.id} object={o} perspective={perspective} px={px} />
        ))}
        <polygon
          points={corners.map(({ x, y }) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={ACCENT}
          strokeOpacity={0.6}
          strokeWidth={px}
          strokeDasharray={`${4 * px} ${3 * px}`}
        />
      </g>
      {corners.map((p, i) => (
        <rect
          key={i}
          data-group-corner={i}
          x={p.x - 4 * big}
          y={p.y - 4 * big}
          width={8 * big}
          height={8 * big}
          fill="#fff"
          stroke={ACCENT}
          strokeWidth={1.5 * px}
          style={{ cursor: cursorAt(p, corners[(i + 2) % 4]) }}
        />
      ))}
    </>
  );
}
