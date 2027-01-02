import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import {
  Bars2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeSlashIcon,
  PlusIcon,
  Square2StackIcon,
  XMarkIcon,
} from "@heroicons/react/20/solid";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ModifierInstance, SceneObject } from "../core/document";
import { EFFECTS, getEffect } from "../effects";
import {
  Field,
  MODIFIERS,
  ParamValue,
  Params,
  getModifier,
} from "../modifiers";
import { StackList, useSelectedObject, useStore } from "../state/store";
import { ColorInput, IconButton, Section, Select, Toggle } from "./fields";
import { NumberField } from "./NumberField";
import { SidesField } from "./SidesField";
import { EFFECT_ICONS, MODIFIER_ICONS } from "./icons";
import { useShown } from "./useShown";

/** What differs between the modifier stack and the effect list. */
interface StackConfig {
  list: StackList;
  title: string;
  /** Singular, lower case: "modifier", "effect". */
  noun: string;
  defs: { type: string; label: string; description: string }[];
  getDef(type: string): { fields: Field<Params>[] } | undefined;
  icons: Record<string, ReactNode>;
  add(objectId: string, type: string): void;
  empty: string;
  /** Modifiers can be baked into the shape; effects cannot. */
  canApply: boolean;
}

const MODIFIER_STACK: StackConfig = {
  list: "modifiers",
  title: "Modifiers",
  noun: "modifier",
  defs: MODIFIERS,
  getDef: getModifier,
  icons: MODIFIER_ICONS,
  add: (objectId, type) => useStore.getState().addModifier(objectId, type),
  empty:
    "Modifiers change the shape without destroying it. They run top to bottom, so order matters: drag them to reorder.",
  canApply: true,
};

const EFFECT_STACK: StackConfig = {
  list: "effects",
  title: "Effects",
  noun: "effect",
  defs: EFFECTS,
  getDef: getEffect,
  icons: EFFECT_ICONS,
  add: (objectId, type) => useStore.getState().addEffect(objectId, type),
  empty:
    "Effects like blur and shadows change how the finished object looks, after all modifiers. Each one works on the result of the one above it.",
  canApply: false,
};

function AddMenu({
  objectId,
  config,
}: {
  objectId: string;
  config: StackConfig;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-8 w-full coarse:h-10 items-center justify-center gap-1.5 rounded border border-neutral-700 bg-neutral-800 text-xs text-neutral-200 hover:border-neutral-600 hover:bg-neutral-700"
      >
        <PlusIcon className="h-4 w-4" /> Add {config.noun}
      </button>
      {open && (
        <ul
          role="menu"
          className="absolute inset-x-0 top-9 z-20 overflow-hidden rounded border border-neutral-700 bg-neutral-800 py-1 shadow-xl"
        >
          {config.defs.map((def) => (
            <li key={def.type}>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-orange-500/20 coarse:py-2.5"
                onClick={() => {
                  config.add(objectId, def.type);
                  setOpen(false);
                }}
              >
                <span className="h-5 w-5 shrink-0 text-orange-300 [&>svg]:h-5 [&>svg]:w-5">
                  {config.icons[def.type]}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs text-neutral-100">
                    {def.label}
                  </span>
                  <span className="block truncate text-[11px] text-neutral-400">
                    {def.description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ModifierField({
  field,
  object,
  modifier,
  onChange,
}: {
  field: Field<Params>;
  object: SceneObject;
  modifier: ModifierInstance;
  onChange(value: ParamValue): void;
}) {
  const { params } = modifier;
  const perspective = useStore((s) => s.doc.perspective.enabled);
  const value = params[field.key];
  const isShown = useShown(
    value,
    (v) =>
      field.visible?.({ ...params, [field.key]: v }, { perspective }) ?? true,
  );
  if (!isShown) return null;
  switch (field.type) {
    case "number":
      return (
        <NumberField
          label={field.label}
          value={Number(value)}
          min={field.min}
          max={field.max}
          step={field.step}
          integer={field.integer}
          suffix={field.suffix}
          onChange={onChange}
        />
      );
    case "boolean":
      return (
        <Toggle
          label={field.label}
          value={Boolean(value)}
          onChange={onChange}
        />
      );
    case "color":
      return (
        <ColorInput
          label={field.label}
          value={String(value)}
          onChange={onChange}
        />
      );
    case "select":
      return (
        <Select
          label={field.label}
          value={String(value)}
          options={field.options}
          onChange={onChange}
        />
      );
    case "sides":
      return (
        <SidesField label={field.label} object={object} modifier={modifier} />
      );
  }
}

function ItemPanel({
  object,
  modifier,
  config,
  dragHandleProps,
}: {
  object: SceneObject;
  modifier: ModifierInstance;
  config: StackConfig;
  dragHandleProps: object | null | undefined;
}) {
  const { id: objectId } = object;
  const def = config.getDef(modifier.type);
  const store = useStore.getState;
  const { list } = config;
  const update = (recipe: (m: ModifierInstance) => void, key?: string) =>
    store().updateItem(list, objectId, modifier.id, recipe, key);

  return (
    <div
      data-modifier={config.list === "modifiers" ? modifier.type : undefined}
      data-effect={config.list === "effects" ? modifier.type : undefined}
      className={`rounded border border-neutral-700 ${modifier.enabled ? "" : "opacity-60"}`}
    >
      <header className="flex h-8 items-center gap-0.5 coarse:h-10 rounded-t bg-neutral-800 pl-1 pr-0.5">
        <span
          {...dragHandleProps}
          title="Drag to reorder"
          className="flex h-7 w-4 shrink-0 coarse:h-10 coarse:w-7 cursor-grab items-center justify-center text-neutral-500 hover:text-neutral-200"
        >
          <Bars2Icon className="h-3.5 w-3.5" />
        </span>
        <button
          type="button"
          aria-label={modifier.expanded ? "Collapse" : "Expand"}
          className="flex h-7 w-5 shrink-0 coarse:h-10 coarse:w-7 items-center justify-center text-neutral-400 hover:text-white"
          onClick={() => update((m) => void (m.expanded = !m.expanded))}
        >
          {modifier.expanded ? (
            <ChevronDownIcon className="h-4 w-4" />
          ) : (
            <ChevronRightIcon className="h-4 w-4" />
          )}
        </button>
        <span className="h-4 w-4 shrink-0 text-orange-300 [&>svg]:h-4 [&>svg]:w-4">
          {config.icons[modifier.type]}
        </span>
        <input
          aria-label={`${config.noun[0].toUpperCase()}${config.noun.slice(1)} name`}
          className="ml-1 min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-xs font-medium text-neutral-100 outline-none hover:bg-neutral-700 focus:bg-neutral-950 coarse:text-base"
          value={modifier.name}
          onChange={(e) =>
            update((m) => void (m.name = e.target.value), `${modifier.id}:name`)
          }
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <IconButton
          title={modifier.enabled ? "Disable" : "Enable"}
          onClick={() => update((m) => void (m.enabled = !m.enabled))}
        >
          {modifier.enabled ? <EyeIcon /> : <EyeSlashIcon />}
        </IconButton>
        {config.canApply && (
          <IconButton
            title="Apply: bake this modifier (and those above it) into the shape"
            onClick={() => store().applyModifier(objectId, modifier.id)}
          >
            <CheckIcon />
          </IconButton>
        )}
        <IconButton
          title="Duplicate"
          onClick={() => store().duplicateItem(list, objectId, modifier.id)}
        >
          <Square2StackIcon />
        </IconButton>
        <IconButton
          title="Remove"
          onClick={() => store().removeItem(list, objectId, modifier.id)}
        >
          <XMarkIcon />
        </IconButton>
      </header>
      {modifier.expanded && (
        <div className="px-2 py-1.5">
          {def ? (
            def.fields.map((field) => (
              <ModifierField
                key={field.key}
                field={field}
                object={object}
                modifier={modifier}
                onChange={(value) =>
                  update(
                    (m) => void (m.params[field.key] = value),
                    `${modifier.id}:${field.key}`,
                  )
                }
              />
            ))
          ) : (
            <p className="text-xs text-neutral-500">
              Unknown {config.noun} “{modifier.type}” (ignored).
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Stack({
  object,
  config,
}: {
  object: SceneObject;
  config: StackConfig;
}) {
  const items = object[config.list];
  return (
    <Section title={config.title}>
      <AddMenu objectId={object.id} config={config} />
      {items.length === 0 ? (
        <p className="pt-2 text-xs leading-relaxed text-neutral-500">
          {config.empty}
        </p>
      ) : (
        <DragDropContext
          onDragEnd={(result) => {
            if (result.destination) {
              useStore
                .getState()
                .moveItem(
                  config.list,
                  object.id,
                  result.source.index,
                  result.destination.index,
                );
            }
          }}
        >
          <Droppable droppableId={config.list}>
            {(drop) => (
              <div
                ref={drop.innerRef}
                {...drop.droppableProps}
                className="pt-2"
              >
                {items.map((modifier, index) => (
                  <Draggable
                    key={modifier.id}
                    draggableId={modifier.id}
                    index={index}
                  >
                    {(drag) => (
                      <div
                        ref={drag.innerRef}
                        {...drag.draggableProps}
                        className="pb-2"
                      >
                        <ItemPanel
                          object={object}
                          modifier={modifier}
                          config={config}
                          dragHandleProps={drag.dragHandleProps}
                        />
                      </div>
                    )}
                  </Draggable>
                ))}
                {drop.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      )}
    </Section>
  );
}

/** On a phone the list has a place of its own, that would be empty. */
const NoObject = ({ config }: { config: StackConfig }) => (
  <p className="hidden p-3 text-xs leading-relaxed text-neutral-500 compact:block">
    Select a single object to give it {config.list}.
  </p>
);

export function ModifierStack() {
  const object = useSelectedObject();
  return object ? (
    <Stack object={object} config={MODIFIER_STACK} />
  ) : (
    <NoObject config={MODIFIER_STACK} />
  );
}

export function EffectStack() {
  const object = useSelectedObject();
  return object ? (
    <Stack object={object} config={EFFECT_STACK} />
  ) : (
    <NoObject config={EFFECT_STACK} />
  );
}
