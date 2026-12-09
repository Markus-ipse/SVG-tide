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
import { useEffect, useRef, useState } from "react";
import { ModifierInstance } from "../core/document";
import {
  Field,
  MODIFIERS,
  ParamValue,
  Params,
  getModifier,
} from "../modifiers";
import { useSelectedObject, useStore } from "../state/store";
import { IconButton, NumberField, Section, Select, Toggle } from "./fields";
import { MODIFIER_ICONS } from "./icons";

function AddModifierMenu({ objectId }: { objectId: string }) {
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
        className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-neutral-700 bg-neutral-800 text-xs text-neutral-200 hover:border-neutral-600 hover:bg-neutral-700"
      >
        <PlusIcon className="h-4 w-4" /> Add modifier
      </button>
      {open && (
        <ul
          role="menu"
          className="absolute inset-x-0 top-9 z-20 overflow-hidden rounded border border-neutral-700 bg-neutral-800 py-1 shadow-xl"
        >
          {MODIFIERS.map((def) => (
            <li key={def.type}>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-orange-500/20"
                onClick={() => {
                  useStore.getState().addModifier(objectId, def.type);
                  setOpen(false);
                }}
              >
                <span className="h-5 w-5 shrink-0 text-orange-300 [&>svg]:h-5 [&>svg]:w-5">
                  {MODIFIER_ICONS[def.type]}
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
  params,
  onChange,
}: {
  field: Field<Params>;
  params: Params;
  onChange(value: ParamValue): void;
}) {
  if (field.visible && !field.visible(params)) return null;
  const value = params[field.key];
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
    case "select":
      return (
        <Select
          label={field.label}
          value={String(value)}
          options={field.options}
          onChange={onChange}
        />
      );
  }
}

function ModifierPanel({
  objectId,
  modifier,
  dragHandleProps,
}: {
  objectId: string;
  modifier: ModifierInstance;
  dragHandleProps: object | null | undefined;
}) {
  const def = getModifier(modifier.type);
  const store = useStore.getState;
  const update = (recipe: (m: ModifierInstance) => void, key?: string) =>
    store().updateModifier(objectId, modifier.id, recipe, key);

  return (
    <div
      data-modifier={modifier.type}
      className={`rounded border border-neutral-700 ${modifier.enabled ? "" : "opacity-60"}`}
    >
      <header className="flex h-8 items-center gap-0.5 rounded-t bg-neutral-800 pl-1 pr-0.5">
        <span
          {...dragHandleProps}
          title="Drag to reorder"
          className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-neutral-500 hover:text-neutral-200"
        >
          <Bars2Icon className="h-3.5 w-3.5" />
        </span>
        <button
          type="button"
          aria-label={modifier.expanded ? "Collapse" : "Expand"}
          className="flex h-7 w-5 shrink-0 items-center justify-center text-neutral-400 hover:text-white"
          onClick={() => update((m) => void (m.expanded = !m.expanded))}
        >
          {modifier.expanded ? (
            <ChevronDownIcon className="h-4 w-4" />
          ) : (
            <ChevronRightIcon className="h-4 w-4" />
          )}
        </button>
        <span className="h-4 w-4 shrink-0 text-orange-300 [&>svg]:h-4 [&>svg]:w-4">
          {MODIFIER_ICONS[modifier.type]}
        </span>
        <input
          aria-label="Modifier name"
          className="ml-1 min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-xs font-medium text-neutral-100 outline-none hover:bg-neutral-700 focus:bg-neutral-950"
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
        <IconButton
          title="Apply: bake this modifier (and those above it) into the shape"
          onClick={() => store().applyModifier(objectId, modifier.id)}
        >
          <CheckIcon />
        </IconButton>
        <IconButton
          title="Duplicate"
          onClick={() => store().duplicateModifier(objectId, modifier.id)}
        >
          <Square2StackIcon />
        </IconButton>
        <IconButton
          title="Remove"
          onClick={() => store().removeModifier(objectId, modifier.id)}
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
                params={modifier.params}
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
              Unknown modifier “{modifier.type}” (ignored).
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ModifierStack() {
  const object = useSelectedObject();
  if (!object) return null;

  return (
    <Section title="Modifiers">
      <AddModifierMenu objectId={object.id} />
      {object.modifiers.length === 0 ? (
        <p className="pt-2 text-xs leading-relaxed text-neutral-500">
          Modifiers change the shape without destroying it. They run top to
          bottom, so order matters: drag them to reorder.
        </p>
      ) : (
        <DragDropContext
          onDragEnd={(result) => {
            if (result.destination) {
              useStore
                .getState()
                .moveModifier(
                  object.id,
                  result.source.index,
                  result.destination.index,
                );
            }
          }}
        >
          <Droppable droppableId="modifiers">
            {(drop) => (
              <div
                ref={drop.innerRef}
                {...drop.droppableProps}
                className="pt-2"
              >
                {object.modifiers.map((modifier, index) => (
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
                        <ModifierPanel
                          objectId={object.id}
                          modifier={modifier}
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
