import { useMemo, useState } from "react";
import { SceneObject } from "../core/document";
import { evaluateStack, objectTransformAttr } from "../core/evaluate";
import { pathData } from "../core/geometry";
import { sceneFor } from "../core/perspective";
import { projectGeometry } from "../core/project";
import { smoothSide } from "../core/sides";
import { useStore } from "../state/store";
import { ACCENT } from "./SelectionOverlay";

/**
 * The sides of an extruded object, to pick them with a click. Hidden ones are
 * dashed. They are below the others: what is seen through them can be picked too.
 */
export function SidePicker({
  object,
  picked,
  zoom,
}: {
  object: SceneObject;
  picked: string[];
  zoom: number;
}) {
  const px = 1 / zoom;
  const perspective = useStore((s) => s.doc.perspective);
  const [pointed, setPointed] = useState<string | null>(null);
  const { shape, modifiers, x, y, rotation, plane, scale } = object;
  const flat = useMemo(
    () => evaluateStack(shape, modifiers),
    [shape, modifiers],
  );
  /** The first edge of the side that an edge belongs to, looked up once. */
  const sideOf = useMemo(() => {
    const known = new Map<number, number>();
    return (edge: number) => {
      const first = known.get(edge) ?? Number(smoothSide(shape, `${edge}`)[0]);
      known.set(edge, first);
      return first;
    };
  }, [shape]);
  const faces = useMemo(() => {
    const scene = sceneFor(perspective, { x, y, rotation, plane, scale });
    const all = projectGeometry(flat, scene, sideOf).map((piece) => ({
      d: pathData(piece),
      ...piece[0].side,
    }));
    return [...all.filter((f) => f.hidden), ...all.filter((f) => !f.hidden)];
  }, [flat, perspective, sideOf, x, y, rotation, plane, scale]);
  const dashes = `${5 * px} ${4 * px}`;

  return (
    <g
      transform={objectTransformAttr(object)}
      stroke={ACCENT}
      strokeWidth={px}
      strokeLinejoin="round"
      fill={ACCENT}
    >
      {faces.map(({ d, key = "", hidden }, i) => (
        <path
          key={i}
          // the front has no key: it is only in the way of what is behind it
          data-side={key}
          d={d}
          pointerEvents="all"
          fillOpacity={key && key === pointed ? 0.3 : 0}
          strokeDasharray={hidden ? dashes : undefined}
          style={{ cursor: key ? "pointer" : "default" }}
          onPointerEnter={() => setPointed(key)}
          onPointerLeave={() => setPointed(null)}
        />
      ))}
      {/* an outline only, or it would change the colour that is being chosen */}
      {faces.map(
        ({ d, key = "", hidden }, i) =>
          picked.includes(key) && (
            <path
              key={i}
              d={d}
              fill="none"
              strokeWidth={3 * px}
              strokeDasharray={hidden ? dashes : undefined}
              pointerEvents="none"
            />
          ),
      )}
    </g>
  );
}
