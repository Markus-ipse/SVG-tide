import { produce } from "immer";
import { useMemo } from "react";
import { create } from "zustand";
import { demoDoc } from "../core/demo";
import {
  DEFAULT_STYLE,
  Doc,
  ModifierInstance,
  SceneObject,
  emptyDoc,
  moveToPlane,
  parseDoc,
  putOnWalls,
  withoutWall,
} from "../core/document";
import { evaluateStack } from "../core/evaluate";
import { getFont } from "../core/fonts";
import { SideLook, Sides, bounds, withEdges } from "../core/geometry";
import {
  Position,
  leaderOf,
  moveTogether,
  seenBox,
  union,
} from "../core/group";
import {
  Perspective,
  Plane,
  planeIn,
  slide,
  vanishingPoints,
} from "../core/perspective";
import { createId } from "../core/random";
import { withLook } from "../core/sides";
import { getModifier } from "../modifiers";
import { extrude } from "../modifiers/extrude";
import { MAX_DEPTH } from "../modifiers/types";
import { getEffect } from "../effects";

/** The two per-object lists that share one panel UI. */
export type StackList = "modifiers" | "effects";

/** The parts of the panel. They share one place on a phone. */
export type PanelTab = "objects" | "properties" | "modifiers" | "effects";

/** The sides of an extruded object that are picked on the canvas. */
export interface SidePick {
  /** The modifier they get their look from. */
  modifierId: string;
  /** Their keys (see `Sides`). */
  sides: string[];
}

export type Tool =
  | "select"
  | "rect"
  | "ellipse"
  | "polygon"
  | "line"
  | "pen"
  | "curve"
  | "text";

export interface View {
  /** Canvas coordinate shown at the top-left corner of the viewport. */
  x: number;
  y: number;
  /** Screen pixels per canvas unit. */
  zoom: number;
}

const STORAGE_KEY = "svg-tide:document:v1";
const HISTORY_LIMIT = 200;
const COALESCE_MS = 1200;

export interface State {
  doc: Doc;
  /** In the order they were selected. With more than one, they act together. */
  selectedIds: string[];
  /** Index of the selected point of a selected path, for point editing. */
  selectedPoint: number | null;
  /**
   * Set while a click on the canvas picks sides of the selected object. Read it
   * with `sidePickOf`: what it is about can be gone.
   */
  sidePick: SidePick | null;
  tool: Tool;
  /** A tap adds to what is picked, or takes it away, like a click with Shift. */
  picksMore: boolean;
  /** What is open on a phone; on a larger screen all of it always is. */
  panel: PanelTab | null;
  /** What new shapes are drawn on in perspective (see `planeIn`). */
  drawPlane: Plane;
  view: View;
  viewport: { width: number; height: number };
  past: Doc[];
  future: Doc[];
  coalesceKey: string | null;
  coalesceAt: number;
  /** How things were before the edit that is going on (see `startHold`). */
  held: Pick<State, "doc" | "past" | "future"> | null;

  /**
   * The single entry point for document edits. Edits sharing a `key` are
   * merged into one undo step (keys starting with "drag:" always merge,
   * others only while they follow each other closely).
   */
  change(recipe: (doc: Doc) => void, key?: string): void;
  undo(): void;
  redo(): void;
  /**
   * From here to `endHold` edits with the same key are one undo step, however
   * long it takes. Without `isKept` it is as if they were never made.
   */
  startHold(): void;
  endHold(isKept: boolean): void;

  select(ids: string[]): void;
  selectPoint(index: number | null): void;
  pickSides(pick: SidePick | null): void;
  setTool(tool: Tool): void;
  setPicksMore(picksMore: boolean): void;
  openPanel(panel: PanelTab | null): void;
  setView(view: View): void;
  /**
   * Keeps the same in the middle and what is selected in sight, or the whole
   * artboard if that was shown.
   */
  setViewport(width: number, height: number): void;
  zoomBy(factor: number): void;
  /** Show the whole artboard, and optionally the vanishing points too. */
  fitView(withPoints?: boolean): void;

  updateObject(
    id: string,
    recipe: (o: SceneObject) => void,
    key?: string,
  ): void;
  addObject(object: SceneObject, key?: string): void;
  removeObjects(ids: string[]): void;
  duplicateObjects(ids: string[]): void;
  /** Put what `toMove` gives where `place` says, as one edit. */
  placeSelected(
    place: (
      perspective: Perspective,
      objects: SceneObject[],
    ) => Map<SceneObject, Position>,
    key?: string,
  ): void;
  moveObject(from: number, to: number): void;

  /** Show or hide the perspective guides, and snapping with them. */
  togglePerspective(): void;
  setVanishingPoints(count: 1 | 2): void;
  setDrawPlane(plane: Plane): void;

  addModifier(objectId: string, type: string): void;
  /**
   * Set a depth from its handle on the canvas: the `param` of a modifier, or
   * with a null id the depth of a new Extrude (then or later in the same drag).
   */
  setDepth(
    objectId: string,
    modifierId: string | null,
    param: string,
    depth: number,
    key?: string,
    /** The wall or floor to put it on if it is still flat on the page. */
    plane?: Plane,
  ): void;
  addEffect(objectId: string, type: string): void;
  /** Edit one modifier or effect; `list` says which list it is in. */
  updateItem(
    list: StackList,
    objectId: string,
    itemId: string,
    recipe: (m: ModifierInstance) => void,
    key?: string,
  ): void;
  removeItem(list: StackList, objectId: string, itemId: string): void;
  duplicateItem(list: StackList, objectId: string, itemId: string): void;
  moveItem(list: StackList, objectId: string, from: number, to: number): void;
  /** Change how the picked sides look. */
  setSideLook(look: SideLook, key?: string): void;
  /** Bake the stack up to and including this modifier into the base shape. */
  applyModifier(objectId: string, modifierId: string): void;

  loadDocument(doc: Doc): void;
}

function loadInitialDoc(): Doc {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const doc = parseDoc(JSON.parse(raw));
      if (doc) return doc;
    }
  } catch {
    // fall through to the demo document
  }
  return demoDoc();
}

const find = (doc: Doc, id: string) => doc.objects.find((o) => o.id === id);

/** The selection without objects that are gone. */
const stillIn = (doc: Doc, ids: string[]) =>
  ids.every((id) => find(doc, id)) ? ids : ids.filter((id) => find(doc, id));

const isSame = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export const clampZoom = (zoom: number) => Math.min(64, Math.max(0.05, zoom));

/** The view of the whole artboard, and optionally the vanishing points too. */
function viewOfAll(
  doc: Doc,
  { width, height }: State["viewport"],
  withPoints: boolean,
): View {
  const margin = Math.min(width, height) < 500 ? 16 : 48;
  const shown = withPoints ? vanishingPoints(doc.perspective) : [];
  const minX = Math.min(0, ...shown.map((p) => p.x));
  const maxX = Math.max(doc.width, ...shown.map((p) => p.x));
  const minY = Math.min(0, ...shown.map((p) => p.y));
  const maxY = Math.max(doc.height, ...shown.map((p) => p.y));
  const zoom = clampZoom(
    Math.min(
      (width - margin * 2) / (maxX - minX),
      (height - margin * 2) / (maxY - minY),
      4,
    ),
  );
  return {
    zoom,
    x: (minX + maxX) / 2 - width / 2 / zoom,
    y: (minY + maxY) / 2 - height / 2 / zoom,
  };
}

/** The start of a view that shows `from` to `to` too, if all of it fits. */
const showing = (start: number, size: number, from: number, to: number) =>
  to - from > size ? start : Math.min(from, Math.max(to - size, start));

const NO_BOUNDS = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

const move = <T>(list: T[], from: number, to: number) => {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= list.length ||
    to >= list.length
  )
    return;
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
};

export const useStore = create<State>((set, get) => ({
  doc: loadInitialDoc(),
  selectedIds: [],
  selectedPoint: null,
  sidePick: null,
  tool: "select",
  picksMore: false,
  panel: null,
  drawPlane: "right",
  view: { x: -40, y: -40, zoom: 1 },
  viewport: { width: 0, height: 0 },
  past: [],
  future: [],
  coalesceKey: null,
  coalesceAt: 0,
  held: null,

  change(recipe, key) {
    set((s) => {
      let doc = produce(s.doc, recipe);
      if (doc === s.doc) return s;
      if (withoutWall(doc).length > 0) doc = produce(doc, putOnWalls);
      const now = Date.now();
      const merge =
        key !== undefined &&
        key === s.coalesceKey &&
        (key.startsWith("drag:") ||
          s.held !== null ||
          now - s.coalesceAt < COALESCE_MS);
      return {
        doc,
        past: merge ? s.past : [...s.past, s.doc].slice(-HISTORY_LIMIT),
        future: [],
        coalesceKey: key ?? null,
        coalesceAt: now,
        selectedIds: stillIn(doc, s.selectedIds),
      };
    });
  },

  undo() {
    set((s) => {
      if (!s.past.length) return s;
      const doc = s.past[s.past.length - 1];
      return {
        doc,
        past: s.past.slice(0, -1),
        future: [s.doc, ...s.future],
        coalesceKey: null,
        selectedIds: stillIn(doc, s.selectedIds),
        // the points may have changed under the old index
        selectedPoint: null,
      };
    });
  },

  redo() {
    set((s) => {
      if (!s.future.length) return s;
      const doc = s.future[0];
      return {
        doc,
        past: [...s.past, s.doc],
        future: s.future.slice(1),
        coalesceKey: null,
        selectedIds: stillIn(doc, s.selectedIds),
        // the points may have changed under the old index
        selectedPoint: null,
      };
    });
  },

  startHold: () =>
    set(({ doc, past, future }) => ({
      held: { doc, past, future },
      coalesceKey: null,
    })),
  endHold: (isKept) =>
    set((s) => ({
      ...(!isKept && s.held),
      held: null,
      coalesceKey: null,
    })),

  select: (ids) =>
    set((s) => {
      // a drag can end after what it started with was deleted
      const selectedIds = stillIn(s.doc, ids);
      return isSame(selectedIds, s.selectedIds)
        ? s
        : { selectedIds, selectedPoint: null, sidePick: null };
    }),
  selectPoint: (index) => set({ selectedPoint: index }),
  pickSides: (pick) => set({ sidePick: pick, selectedPoint: null }),
  setTool: (tool) =>
    set({ tool, selectedPoint: null, sidePick: null, picksMore: false }),
  setPicksMore: (picksMore) => set({ picksMore }),
  openPanel: (panel) => set({ panel }),
  setView: (view) => set({ view }),
  setViewport(width, height) {
    const { doc, view, viewport, selectedIds } = get();
    const isSeen = ({ x, y, zoom }: View) =>
      x === view.x && y === view.y && zoom === view.zoom;
    const fit = [false, true].find((withPoints) =>
      isSeen(viewOfAll(doc, viewport, withPoints)),
    );
    set({ viewport: { width, height } });
    if (fit !== undefined) return get().fitView(fit);
    const { zoom } = view;
    const next = {
      zoom,
      x: view.x + (viewport.width - width) / 2 / zoom,
      y: view.y + (viewport.height - height) / 2 / zoom,
    };
    // the panel of a phone opens over the lower part of the canvas, and what it
    // is opened for can be there
    const selected = doc.objects.filter((o) => selectedIds.includes(o.id));
    const box = union(selected.map(seenBox(doc.perspective)));
    // only the part of it that was in sight
    const minX = Math.max(box.minX, view.x);
    const minY = Math.max(box.minY, view.y);
    const maxX = Math.min(box.maxX, view.x + viewport.width / zoom);
    const maxY = Math.min(box.maxY, view.y + viewport.height / zoom);
    if (selected.length > 0 && minX <= maxX && minY <= maxY) {
      const margin = 16 / zoom;
      next.x = showing(next.x, width / zoom, minX - margin, maxX + margin);
      next.y = showing(next.y, height / zoom, minY - margin, maxY + margin);
    }
    set({ view: next });
  },

  zoomBy(factor) {
    const { view, viewport } = get();
    const zoom = clampZoom(view.zoom * factor);
    // keep the centre of the viewport fixed
    const cx = view.x + viewport.width / 2 / view.zoom;
    const cy = view.y + viewport.height / 2 / view.zoom;
    set({
      view: {
        zoom,
        x: cx - viewport.width / 2 / zoom,
        y: cy - viewport.height / 2 / zoom,
      },
    });
  },

  fitView(withPoints = false) {
    const { doc, viewport } = get();
    if (!viewport.width || !viewport.height) return;
    set({ view: viewOfAll(doc, viewport, withPoints) });
  },

  updateObject(id, recipe, key) {
    get().change((doc) => {
      const o = find(doc, id);
      if (o) recipe(o);
    }, key);
  },

  addObject(object, key) {
    get().change((doc) => {
      doc.objects.push(object);
    }, key);
    get().select([object.id]);
  },

  removeObjects(ids) {
    get().change((doc) => {
      if (ids.some((id) => find(doc, id)))
        doc.objects = doc.objects.filter((o) => !ids.includes(o.id));
    });
  },

  duplicateObjects(ids) {
    const { perspective, objects } = get().doc;
    const sources = objects.filter((o) => ids.includes(o.id));
    if (!sources.length) return;
    // along its plane, by its own measure: on the canvas the same step can be
    // a long way near the horizon
    const aside = (o: SceneObject) => slide(perspective, o, { x: 20, y: 20 });
    const together = toMove(objects, ids);
    const lead = leaderOf(perspective, together);
    const places = moveTogether(perspective, together, lead, aside(lead));
    const copies = sources.map((source): SceneObject => {
      const copy = {
        ...structuredClone(source),
        ...(places.get(source) ?? aside(source)),
        id: createId(),
        name: `${source.name} copy`,
      };
      copy.modifiers.forEach((m) => (m.id = createId()));
      copy.effects.forEach((e) => (e.id = createId()));
      return copy;
    });
    // together in front of the originals, so that they look the same
    const front = objects.indexOf(sources[sources.length - 1]);
    get().change((doc) => {
      doc.objects.splice(front + 1, 0, ...copies);
    });
    get().select(copies.map((o) => o.id));
  },

  placeSelected(place, key) {
    const { doc, selectedIds } = get();
    const objects = toMove(doc.objects, selectedIds);
    if (!objects.length) return;
    const places = new Map(
      [...place(doc.perspective, objects)].map(([{ id }, at]) => [id, at]),
    );
    get().change((draft) => {
      for (const o of draft.objects) Object.assign(o, places.get(o.id));
    }, key);
  },

  moveObject(from, to) {
    get().change((doc) => move(doc.objects, from, to));
  },

  togglePerspective() {
    get().change((doc) => {
      doc.perspective.enabled = !doc.perspective.enabled;
    });
  },

  setVanishingPoints(count) {
    if (get().doc.perspective.points === count) return;
    get().change((doc) => {
      doc.perspective.points = count;
      // these faced the viewer and now all turn the same way, drawings included
      for (const o of withoutWall(doc)) o.plane = "right";
    });
    // both points are usually outside the artboard; show where they are
    if (count === 2) get().fitView(true);
  },

  setDrawPlane(plane) {
    // facing the viewer turns into a side when there are two points, as it does
    // for objects; staying flat is only a choice there
    const isFront = plane === "page" && get().doc.perspective.points === 1;
    set({ drawPlane: isFront ? "right" : plane });
  },

  setDepth(objectId, modifierId, param, depth, key, plane) {
    depth = Math.min(MAX_DEPTH, Math.max(-MAX_DEPTH, depth));
    get().updateObject(
      objectId,
      (o) => {
        const { perspective } = get().doc;
        if (plane && depth > 0 && planeIn(perspective, o.plane) === "page")
          moveToPlane(o, plane, perspective);
        const existing = o.modifiers.find((m) =>
          modifierId
            ? m.id === modifierId
            : m.enabled && m.type === extrude.type,
        );
        if (existing) existing.params[param] = depth;
        else if (!modifierId && depth > 0)
          o.modifiers.push({
            id: createId(),
            type: extrude.type,
            name: extrude.label,
            enabled: true,
            expanded: true,
            params: { ...extrude.defaults(NO_BOUNDS), depth },
          });
      },
      key,
    );
  },

  addModifier(objectId, type) {
    const def = getModifier(type);
    const object = find(get().doc, objectId);
    if (!def || !object) return;
    const incoming = bounds(evaluateStack(object.shape, object.modifiers));
    get().updateObject(objectId, (o) => {
      o.modifiers.push({
        id: createId(),
        type,
        name: def.label,
        enabled: true,
        expanded: true,
        params: def.defaults(incoming),
      });
    });
  },

  addEffect(objectId, type) {
    const def = getEffect(type);
    if (!def) return;
    get().updateObject(objectId, (o) => {
      o.effects.push({
        id: createId(),
        type,
        name: def.label,
        enabled: true,
        expanded: true,
        params: def.defaults(),
      });
    });
  },

  updateItem(list, objectId, itemId, recipe, key) {
    get().updateObject(
      objectId,
      (o) => {
        const m = o[list].find((m) => m.id === itemId);
        if (m) recipe(m);
      },
      key,
    );
  },

  removeItem(list, objectId, itemId) {
    get().updateObject(objectId, (o) => {
      o[list] = o[list].filter((m) => m.id !== itemId);
    });
  },

  duplicateItem(list, objectId, itemId) {
    get().updateObject(objectId, (o) => {
      const index = o[list].findIndex((m) => m.id === itemId);
      if (index < 0) return;
      const source = o[list][index];
      o[list].splice(index + 1, 0, {
        ...source,
        params: { ...source.params },
        id: createId(),
      });
    });
  },

  moveItem(list, objectId, from, to) {
    get().updateObject(objectId, (o) => move(o[list], from, to));
  },

  setSideLook(look, key) {
    const pick = sidePickOf(get());
    if (!pick) return;
    get().updateItem(
      "modifiers",
      get().selectedIds[0],
      pick.modifierId,
      ({ params }) => {
        params.sides = withLook(params.sides as Sides, pick.sides, look);
      },
      key,
    );
  },

  applyModifier(objectId, modifierId) {
    get().updateObject(objectId, (o) => {
      const index = o.modifiers.findIndex((m) => m.id === modifierId);
      if (index < 0) return;
      // without its font a text has no outlines yet; baking would erase it
      if (o.shape.kind === "text" && !getFont(o.shape.font)) return;
      const baked = o.modifiers.slice(0, index + 1);
      // pieces keep their depth, so what is left of the stack still fits
      const pieces = withEdges(evaluateStack(o.shape, baked));
      o.shape = { kind: "path", pieces };
      // disabled modifiers above were not baked in, so they stay
      o.modifiers = [
        ...baked.filter((m) => !m.enabled && m.id !== modifierId),
        ...o.modifiers.slice(index + 1),
      ];
    });
  },

  loadDocument(doc) {
    get().change((draft) => {
      Object.assign(draft, doc);
    });
    set({ selectedIds: [], selectedPoint: null, sidePick: null });
    get().fitView();
  },
}));

// Autosave
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((state, previous) => {
  if (state.doc === previous.doc) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(useStore.getState().doc),
      );
    } catch {
      // storage full or unavailable: the editor still works, it just won't persist
    }
  }, 300);
});

/** The selected object, when it is the only one. */
export const onlySelected = ({
  doc,
  selectedIds: [id, ...others],
}: Pick<State, "doc" | "selectedIds">): SceneObject | undefined =>
  others.length ? undefined : find(doc, id);

export const useSelectedObject = () => useStore(onlySelected);

/** The sides being picked, while the object and its Extrude are there to do it. */
export function sidePickOf(
  state: Pick<State, "doc" | "selectedIds" | "sidePick" | "tool">,
): SidePick | null {
  const { sidePick, tool } = state;
  if (!sidePick || tool !== "select") return null;
  const object = onlySelected(state);
  const modifier = object?.modifiers.find((m) => m.id === sidePick.modifierId);
  return object?.visible &&
    modifier?.enabled &&
    Number(modifier.params.depth) > 0
    ? sidePick
    : null;
}

export const useSidePick = () => useStore(sidePickOf);

/**
 * The selected objects that are moved and scaled together, back to front.
 * Hidden ones stay where they are, or they would hold up the others or end up
 * somewhere without anyone noticing.
 */
export function toMove(objects: SceneObject[], ids: string[]): SceneObject[] {
  const selected = objects.filter((o) => ids.includes(o.id));
  const visible = selected.filter((o) => o.visible);
  return visible.length ? visible : selected;
}

export function useToMove(): SceneObject[] {
  const objects = useStore((s) => s.doc.objects);
  const ids = useStore((s) => s.selectedIds);
  return useMemo(() => toMove(objects, ids), [objects, ids]);
}

export { DEFAULT_STYLE, emptyDoc };
