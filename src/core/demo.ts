import { getModifier } from "../modifiers";
import { Doc, ModifierInstance, SceneObject, Style } from "./document";
import { evaluateStack } from "./evaluate";
import { bounds } from "./geometry";
import { defaultPerspective } from "./perspective";
import { createId } from "./random";
import { Shape } from "./shapes";

function object(
  name: string,
  x: number,
  y: number,
  shape: Shape,
  style: Style,
  modifiers: [
    type: string,
    params: Record<string, number | boolean | string>,
  ][],
): SceneObject {
  const stack: ModifierInstance[] = [];
  for (const [type, params] of modifiers) {
    const def = getModifier(type)!;
    stack.push({
      id: createId(),
      type,
      name: def.label,
      enabled: true,
      expanded: true,
      params: {
        ...def.defaults(bounds(evaluateStack(shape, stack))),
        ...params,
      },
    });
  }
  return {
    id: createId(),
    name,
    visible: true,
    x,
    y,
    rotation: 0,
    plane: "page",
    scale: 1,
    shape,
    style,
    modifiers: stack,
    effects: [],
  };
}

/** A small scene that shows what modifier stacks can do. */
export function demoDoc(): Doc {
  return {
    width: 800,
    height: 600,
    background: "#ffffff",
    perspective: defaultPerspective(800, 600),
    objects: [
      object(
        "Bars",
        150,
        430,
        { kind: "rect", x: -14, y: -70, width: 28, height: 70, radius: 8 },
        { fill: "#34d399", stroke: "#064e3b", strokeWidth: 2, opacity: 1 },
        [
          ["array", { count: 5, relativeX: 1.5, scale: 0.85 }],
          ["mirror", { x: true, y: false, centerX: 250, centerY: 0 }],
        ],
      ),
      object(
        "Petal",
        250,
        110,
        { kind: "ellipse", cx: 0, cy: 0, rx: 20, ry: 48 },
        { fill: "#f472b6", stroke: "#831843", strokeWidth: 2, opacity: 0.9 },
        [["radial", { count: 10, centerX: 0, centerY: 90 }]],
      ),
      object(
        "Star",
        590,
        200,
        { kind: "polygon", cx: 0, cy: 0, rx: 90, ry: 90, sides: 5, inset: 0.5 },
        { fill: "#fbbf24", stroke: "#78350f", strokeWidth: 3, opacity: 1 },
        [
          ["roundCorners", { radius: 10 }],
          ["roughen", { amount: 5, detail: 18, seed: 7 }],
        ],
      ),
    ],
  };
}
