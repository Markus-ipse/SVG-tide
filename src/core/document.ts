import { ParamValue } from "../modifiers/types";
import { Shape } from "./shapes";

export interface Style {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  opacity: number;
}

export interface ModifierInstance {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  expanded: boolean;
  params: Record<string, ParamValue>;
}

export interface SceneObject {
  id: string;
  name: string;
  visible: boolean;
  /** Position of the object's origin on the canvas. */
  x: number;
  y: number;
  /** Degrees, clockwise, around the origin. */
  rotation: number;
  shape: Shape;
  style: Style;
  /** Evaluated top to bottom, exactly like Blender's modifier stack. */
  modifiers: ModifierInstance[];
}

export interface Doc {
  width: number;
  height: number;
  background: string | null;
  /** Back to front. */
  objects: SceneObject[];
}

export const DEFAULT_STYLE: Style = {
  fill: "#38bdf8",
  stroke: "#0f172a",
  strokeWidth: 2,
  opacity: 1,
};

export const emptyDoc = (): Doc => ({
  width: 800,
  height: 600,
  background: "#ffffff",
  objects: [],
});

/** Loose structural check for data coming from disk / localStorage. */
export function isDoc(value: unknown): value is Doc {
  if (!value || typeof value !== "object") return false;
  const doc = value as Doc;
  return (
    typeof doc.width === "number" &&
    typeof doc.height === "number" &&
    Array.isArray(doc.objects) &&
    doc.objects.every(
      (o) =>
        o &&
        typeof o.id === "string" &&
        typeof o.x === "number" &&
        typeof o.y === "number" &&
        o.shape &&
        typeof o.shape.kind === "string" &&
        o.style &&
        Array.isArray(o.modifiers),
    )
  );
}
