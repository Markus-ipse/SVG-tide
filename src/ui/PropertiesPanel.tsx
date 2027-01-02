import { SceneObject, goesDeep, moveToPlane } from "../core/document";
import { rotateAboutCenter } from "../core/evaluate";
import { pointCount } from "../core/geometry";
import {
  MAX_SCALE,
  MAX_VIEW_DISTANCE,
  MIN_SCALE,
  MIN_SPREAD,
  MIN_VIEW_DISTANCE,
  Plane,
  canMoveTo,
  moveTo,
  planeIn,
  planesIn,
} from "../core/perspective";
import { SHAPE_LABELS, Shape } from "../core/shapes";
import { useSelectedObject, useStore } from "../state/store";
import { FONTS, FontId } from "../core/fonts";
import { MAX_TEXT_LENGTH, TextAlign } from "../core/text";
import { Vec } from "../core/vec";
import {
  Choice,
  ColorField,
  Hint,
  Row,
  Section,
  Select,
  TextAreaField,
  Toggle,
} from "./fields";
import { NumberField } from "./NumberField";
import { TEXT_FIELD_ID } from "./focus";
import { useShown } from "./useShown";

function ShapeFields({ object }: { object: SceneObject }) {
  const { shape, id } = object;
  const set = <S extends Shape>(key: string, recipe: (shape: S) => void) =>
    useStore
      .getState()
      .updateObject(id, (o) => recipe(o.shape as S), `${id}:shape:${key}`);
  type Of<K extends Shape["kind"]> = Extract<Shape, { kind: K }>;
  const selectedPoint = useStore((s) => s.selectedPoint);

  switch (shape.kind) {
    case "rect":
      return (
        <>
          <NumberField
            label="Width"
            value={shape.width}
            min={1}
            onChange={(v) => set<Of<"rect">>("w", (s) => void (s.width = v))}
          />
          <NumberField
            label="Height"
            value={shape.height}
            min={1}
            onChange={(v) => set<Of<"rect">>("h", (s) => void (s.height = v))}
          />
          <NumberField
            label="Corner radius"
            value={shape.radius}
            min={0}
            onChange={(v) => set<Of<"rect">>("r", (s) => void (s.radius = v))}
          />
        </>
      );
    case "ellipse":
      return (
        <>
          <NumberField
            label="Radius X"
            value={shape.rx}
            min={0.5}
            onChange={(v) => set<Of<"ellipse">>("rx", (s) => void (s.rx = v))}
          />
          <NumberField
            label="Radius Y"
            value={shape.ry}
            min={0.5}
            onChange={(v) => set<Of<"ellipse">>("ry", (s) => void (s.ry = v))}
          />
        </>
      );
    case "polygon":
      return (
        <>
          <NumberField
            label="Sides"
            value={shape.sides}
            min={3}
            max={64}
            integer
            onChange={(v) => set<Of<"polygon">>("n", (s) => void (s.sides = v))}
          />
          <NumberField
            label="Star inset"
            value={shape.inset}
            min={0}
            max={0.95}
            step={0.01}
            onChange={(v) =>
              set<Of<"polygon">>("inset", (s) => void (s.inset = v))
            }
          />
          <NumberField
            label="Radius X"
            value={shape.rx}
            min={0.5}
            onChange={(v) => set<Of<"polygon">>("rx", (s) => void (s.rx = v))}
          />
          <NumberField
            label="Radius Y"
            value={shape.ry}
            min={0.5}
            onChange={(v) => set<Of<"polygon">>("ry", (s) => void (s.ry = v))}
          />
        </>
      );
    case "text": {
      type T = Of<"text">;
      return (
        <>
          <TextAreaField
            id={TEXT_FIELD_ID}
            label="Text"
            value={shape.text}
            maxLength={MAX_TEXT_LENGTH}
            onChange={(v) => set<T>("text", (s) => void (s.text = v))}
          />
          <Select
            label="Font"
            value={shape.font}
            options={FONTS.map((f) => ({ value: f.id, label: f.label }))}
            onChange={(v) => set<T>("font", (s) => void (s.font = v as FontId))}
          />
          <NumberField
            label="Size"
            value={shape.size}
            min={1}
            max={5000}
            onChange={(v) => set<T>("size", (s) => void (s.size = v))}
          />
          <Select
            label="Align"
            value={shape.align}
            options={[
              { value: "start", label: "Left" },
              { value: "middle", label: "Center" },
              { value: "end", label: "Right" },
            ]}
            onChange={(v) =>
              set<T>("align", (s) => void (s.align = v as TextAlign))
            }
          />
          <NumberField
            label="Letter spacing"
            value={shape.letterSpacing}
            min={-1}
            max={5}
            step={0.01}
            suffix="em"
            onChange={(v) => set<T>("ls", (s) => void (s.letterSpacing = v))}
          />
          {shape.text.includes("\n") && (
            <NumberField
              label="Line height"
              value={shape.lineHeight}
              min={0.5}
              max={5}
              step={0.05}
              suffix="em"
              onChange={(v) => set<T>("lh", (s) => void (s.lineHeight = v))}
            />
          )}
          <NumberField
            label="Stretch"
            value={shape.stretch}
            min={0.05}
            max={20}
            step={0.01}
            suffix="×"
            onChange={(v) => set<T>("stretch", (s) => void (s.stretch = v))}
          />
          {shape.text.includes("#") ? (
            <>
              <h3 className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Numbering
              </h3>
              <NumberField
                label="Start"
                value={shape.start}
                min={-1e6}
                max={1e6}
                integer
                onChange={(v) => set<T>("start", (s) => void (s.start = v))}
              />
              <NumberField
                label="Step"
                value={shape.step}
                min={-1e6}
                max={1e6}
                integer
                onChange={(v) => set<T>("step", (s) => void (s.step = v))}
              />
              <NumberField
                label="Wrap after"
                value={shape.wrap}
                min={0}
                max={1e6}
                integer
                onChange={(v) => set<T>("wrap", (s) => void (s.wrap = v))}
              />
              <NumberField
                label="Digits"
                value={shape.digits}
                min={1}
                max={10}
                integer
                onChange={(v) => set<T>("digits", (s) => void (s.digits = v))}
              />
              <p className="pt-1 text-xs leading-relaxed text-neutral-500">
                Each copy made by Array or Radial Array shows the next number.
                After the wrap number, counting starts again at 1 (0 = never).
              </p>
            </>
          ) : (
            <p className="pt-2 text-xs leading-relaxed text-neutral-500">
              Put # in the text to number the copies made by Array or Radial
              Array.
            </p>
          )}
        </>
      );
    }
    case "spline": {
      type S = Of<"spline">;
      const index =
        selectedPoint !== null && selectedPoint < shape.points.length
          ? selectedPoint
          : null;
      const point = index === null ? null : shape.points[index];
      const setPoint = (
        key: string,
        recipe: (p: S["points"][number]) => void,
      ) =>
        set<S>(`p${index}:${key}`, (s) => {
          const p = index === null ? undefined : s.points[index];
          if (p) recipe(p);
        });
      return (
        <>
          <NumberField
            label="Smoothness"
            value={shape.smoothness}
            min={0}
            max={2}
            step={0.05}
            onChange={(v) => set<S>("smooth", (s) => void (s.smoothness = v))}
          />
          {shape.points.length >= 3 && (
            <Toggle
              label="Closed"
              value={shape.closed}
              onChange={(v) => set<S>("closed", (s) => void (s.closed = v))}
            />
          )}
          {point && index !== null ? (
            <>
              <p className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Point {index + 1} of {shape.points.length}
              </p>
              <NumberField
                label="Point X"
                value={point.x}
                onChange={(v) => setPoint("x", (p) => void (p.x = v))}
              />
              <NumberField
                label="Point Y"
                value={point.y}
                onChange={(v) => setPoint("y", (p) => void (p.y = v))}
              />
              <Toggle
                label="Corner"
                value={point.corner}
                onChange={(v) => setPoint("corner", (p) => void (p.corner = v))}
              />
            </>
          ) : (
            <p className="pt-2 text-xs leading-relaxed text-neutral-500">
              {shape.points.length} points. Drag a point to move it.{" "}
              <Hint
                mouse="Double-click the outline to add one, double-click a point to switch between corner and smooth, and press Delete to remove the selected point."
                touch="Double-tap the outline to add one. Tap a point to make it smooth or a corner, or to delete it."
              />
            </p>
          )}
        </>
      );
    }
    case "path":
      return (
        <p className="py-1 text-xs text-neutral-500">
          {shape.pieces.length} piece{shape.pieces.length === 1 ? "" : "s"},{" "}
          {pointCount(shape.pieces)} points
        </p>
      );
  }
}

function DocumentFields() {
  const doc = useStore((s) => s.doc);
  const change = useStore((s) => s.change);
  return (
    <Section title="Document">
      <NumberField
        label="Width"
        value={doc.width}
        min={1}
        max={10000}
        integer
        onChange={(v) => change((d) => void (d.width = v), "doc:w")}
      />
      <NumberField
        label="Height"
        value={doc.height}
        min={1}
        max={10000}
        integer
        onChange={(v) => change((d) => void (d.height = v), "doc:h")}
      />
      <ColorField
        label="Background"
        value={doc.background}
        fallback="#ffffff"
        onChange={(v) => change((d) => void (d.background = v), "doc:bg")}
      />
      <p className="pt-2 text-xs leading-relaxed text-neutral-500">
        Select an object to edit it and give it a modifier stack.
      </p>
    </Section>
  );
}

function PerspectiveFields() {
  const { enabled, points, x, y, distance, left, right } = useStore(
    (s) => s.doc.perspective,
  );
  const change = useStore((s) => s.change);
  return (
    <Section title="Perspective">
      <Toggle
        label="Guides"
        value={enabled}
        onChange={() => useStore.getState().togglePerspective()}
      />
      {enabled && (
        <Row label="Vanishing points" isGroup>
          <Choice
            label="Vanishing points"
            value={points}
            options={[
              { value: 1, label: "1" },
              { value: 2, label: "2" },
            ]}
            onChange={(v) => useStore.getState().setVanishingPoints(v)}
          />
        </Row>
      )}
      {enabled && points === 2 && (
        <>
          <NumberField
            label="Left point X"
            value={left}
            max={right - MIN_SPREAD}
            onChange={(v) =>
              change((d) => void (d.perspective.left = v), "doc:vl")
            }
          />
          <NumberField
            label="Right point X"
            value={right}
            min={left + MIN_SPREAD}
            onChange={(v) =>
              change((d) => void (d.perspective.right = v), "doc:vr")
            }
          />
          <NumberField
            label="Horizon Y"
            value={y}
            onChange={(v) =>
              change((d) => void (d.perspective.y = v), "doc:vy")
            }
          />
        </>
      )}
      {enabled && points === 1 && (
        <>
          <NumberField
            label="Vanishing X"
            value={x}
            onChange={(v) =>
              change((d) => void (d.perspective.x = v), "doc:vx")
            }
          />
          <NumberField
            label="Vanishing Y"
            value={y}
            onChange={(v) =>
              change((d) => void (d.perspective.y = v), "doc:vy")
            }
          />
          <NumberField
            label="View distance"
            value={distance}
            min={MIN_VIEW_DISTANCE}
            max={MAX_VIEW_DISTANCE}
            step={5}
            onChange={(v) =>
              change((d) => void (d.perspective.distance = v), "doc:vd")
            }
          />
        </>
      )}
      <p className="pt-2 text-xs leading-relaxed text-neutral-500">
        {!enabled && (
          <>
            Show a vanishing point to draw towards
            <span className="coarse:hidden"> (H)</span>.
          </>
        )}
        {enabled && (
          <>
            {points === 2
              ? "Drag the blue points to move them: closer together gives a stronger perspective. Draw on says what new shapes are on: a floor below the horizon is a ceiling above it."
              : "Drag the blue point to move the vanishing point. Draw on says what new shapes are on: a side wall is the left or the right one depending on the side of the blue point, and a floor below the horizon is a ceiling above it."}{" "}
            Line, Pen and Curve snap to the perspective
            <span className="coarse:hidden"> (Shift: always, Alt: never)</span>.
            Select a shape and pull its blue handle to give it depth.
          </>
        )}
      </p>
    </Section>
  );
}

function ScaleField({
  object,
  isOnPage,
  onChange,
}: {
  object: SceneObject;
  isOnPage: boolean;
  onChange(scale: number): void;
}) {
  // further down a wall or floor the same size looks smaller
  const isShown = useShown(object.scale, (scale) => scale !== 1 || !isOnPage);
  if (!isShown) return null;
  return (
    <NumberField
      label="Scale"
      value={object.scale}
      min={MIN_SCALE}
      max={MAX_SCALE}
      step={0.01}
      onChange={onChange}
    />
  );
}

export function PropertiesPanel() {
  const object = useSelectedObject();
  const count = useStore((s) => s.selectedIds.length);
  const perspective = useStore((s) => s.doc.perspective);
  if (count > 1)
    return (
      <Section title={`${count} objects selected`}>
        <p className="py-1 text-xs leading-relaxed text-neutral-500">
          Drag one of them to move them all, or a corner of the box to scale
          them.{" "}
          <Hint
            mouse="Shift + click adds or removes an object."
            touch="With Select more on, a tap adds or removes an object."
          />{" "}
          Select a single one to change its settings.
        </p>
      </Section>
    );
  if (!object)
    return (
      <>
        <DocumentFields />
        <PerspectiveFields />
      </>
    );
  const { id, style } = object;
  const update = (key: string, recipe: (o: SceneObject) => void) =>
    useStore.getState().updateObject(id, recipe, `${id}:${key}`);
  const place = (o: SceneObject, p: Vec) => {
    // a number that is still being typed can be past the horizon
    if (canMoveTo(perspective, o, p))
      Object.assign(o, moveTo(perspective, o, p));
  };
  const plane = planeIn(perspective, object.plane);
  const planeLabels: Record<Plane, string> = {
    left: "Left side",
    right: "Right side",
    side: object.x < perspective.x ? "Left wall" : "Right wall",
    floor: object.y < perspective.y ? "Ceiling" : "Floor",
    page: perspective.points === 1 ? "Front" : "Flat on the page",
  };
  const planes = planesIn(perspective)
    // with two vanishing points there is no depth straight into the page
    .filter(
      (p) => p !== "page" || perspective.points === 1 || !goesDeep(object),
    )
    .map((value) => ({ value, label: planeLabels[value] }));

  return (
    <>
      <Section title={SHAPE_LABELS[object.shape.kind]}>
        <NumberField
          label="X"
          value={object.x}
          onChange={(v) => update("x", (o) => place(o, { x: v, y: o.y }))}
        />
        <NumberField
          label="Y"
          value={object.y}
          onChange={(v) => update("y", (o) => place(o, { x: o.x, y: v }))}
        />
        <NumberField
          label="Rotation"
          value={object.rotation}
          suffix="°"
          onChange={(v) =>
            update("rot", (o) => rotateAboutCenter(o, v, perspective))
          }
        />
        {(perspective.enabled ||
          perspective.points === 2 ||
          plane !== "page") && (
          <Select
            label="Drawn on"
            value={plane}
            options={planes}
            onChange={(v) =>
              update("plane", (o) => moveToPlane(o, v as Plane, perspective))
            }
          />
        )}
        <ScaleField
          key={id}
          object={object}
          isOnPage={plane === "page"}
          onChange={(v) => update("scale", (o) => void (o.scale = v))}
        />
        <ShapeFields object={object} />
      </Section>
      <Section title="Appearance">
        <ColorField
          label="Fill"
          value={style.fill}
          fallback="#38bdf8"
          onChange={(v) => update("fill", (o) => void (o.style.fill = v))}
        />
        <ColorField
          label="Stroke"
          value={style.stroke}
          fallback="#0f172a"
          onChange={(v) => update("stroke", (o) => void (o.style.stroke = v))}
        />
        {style.stroke !== null && (
          <NumberField
            label="Stroke width"
            value={style.strokeWidth}
            min={0}
            max={200}
            step={0.5}
            onChange={(v) =>
              update("sw", (o) => void (o.style.strokeWidth = v))
            }
          />
        )}
        <NumberField
          label="Opacity"
          value={style.opacity}
          min={0}
          max={1}
          step={0.01}
          onChange={(v) => update("opacity", (o) => void (o.style.opacity = v))}
        />
      </Section>
    </>
  );
}
