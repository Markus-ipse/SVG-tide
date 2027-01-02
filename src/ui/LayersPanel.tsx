import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import {
  EyeIcon,
  EyeSlashIcon,
  Square2StackIcon,
  TrashIcon,
} from "@heroicons/react/20/solid";
import { useState } from "react";
import { useStore } from "../state/store";
import { IconButton, Section } from "./fields";
import { toggled } from "./selection";

export function LayersPanel() {
  const objects = useStore((s) => s.doc.objects);
  const selectedIds = useStore((s) => s.selectedIds);
  const [renaming, setRenaming] = useState<string | null>(null);
  const store = useStore.getState;
  // front-most object first, like every layer list
  const layers = [...objects].reverse();
  /** Ctrl/Cmd adds or removes one object, Shift adds everything up to it. */
  const onRowClick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && selectedIds.length) {
      const ids = layers.map((o) => o.id);
      const last = ids.indexOf(selectedIds[selectedIds.length - 1]);
      const at = ids.indexOf(id);
      const between = ids.slice(Math.min(last, at), Math.max(last, at) + 1);
      const rest = [...selectedIds, ...between].filter((other) => other !== id);
      store().select([...new Set(rest), id]);
    } else if (e.ctrlKey || e.metaKey || store().picksMore) {
      store().select(toggled(selectedIds, id));
    } else {
      store().select([id]);
    }
  };
  const toIndex = (layerIndex: number) => objects.length - 1 - layerIndex;

  return (
    <Section title="Objects">
      {layers.length === 0 && (
        <p className="py-2 text-xs text-neutral-500">
          Nothing here yet. Pick a shape or text tool and draw on the canvas.
        </p>
      )}
      <DragDropContext
        onDragEnd={(result) => {
          if (result.destination) {
            store().moveObject(
              toIndex(result.source.index),
              toIndex(result.destination.index),
            );
          }
        }}
      >
        <Droppable droppableId="layers">
          {(drop) => (
            <ul
              ref={drop.innerRef}
              {...drop.droppableProps}
              className="max-h-48 overflow-y-auto compact:max-h-none"
            >
              {layers.map((o, index) => (
                <Draggable key={o.id} draggableId={o.id} index={index}>
                  {(dragProps) => (
                    <li
                      ref={dragProps.innerRef}
                      {...dragProps.draggableProps}
                      {...dragProps.dragHandleProps}
                      onClick={(e) => onRowClick(e, o.id)}
                      onDoubleClick={() => setRenaming(o.id)}
                      className={`group flex h-7 select-none coarse:h-10 items-center gap-1 rounded pl-2 text-xs ${
                        selectedIds.includes(o.id)
                          ? "bg-orange-500/20 text-orange-100"
                          : "text-neutral-300 hover:bg-neutral-800"
                      } ${o.visible ? "" : "opacity-50"}`}
                    >
                      {renaming === o.id ? (
                        <input
                          autoFocus
                          className="min-w-0 flex-1 rounded bg-neutral-950 px-1 py-0.5 outline-none ring-1 ring-orange-500"
                          defaultValue={o.name}
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={(e) => {
                            const name = e.currentTarget.value.trim();
                            if (name)
                              store().updateObject(
                                o.id,
                                (d) => void (d.name = name),
                              );
                            setRenaming(null);
                          }}
                          onKeyDown={(e) => {
                            // Escape cancels: restore the name before blur saves it
                            if (e.key === "Escape")
                              e.currentTarget.value = o.name;
                            if (e.key === "Enter" || e.key === "Escape")
                              e.currentTarget.blur();
                          }}
                        />
                      ) : (
                        <span
                          className="min-w-0 flex-1 truncate"
                          title="Double-click to rename"
                        >
                          {o.name}
                        </span>
                      )}
                      {o.modifiers.length > 0 && (
                        <span
                          className="rounded bg-neutral-700 px-1 text-[10px] text-neutral-300"
                          title={`${o.modifiers.length} modifier(s)`}
                        >
                          {o.modifiers.length}
                        </span>
                      )}
                      {/* row buttons must not also select the row */}
                      <span
                        className="flex"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="flex opacity-0 group-hover:opacity-100 coarse:opacity-100">
                          <IconButton
                            title="Duplicate"
                            onClick={() => store().duplicateObjects([o.id])}
                          >
                            <Square2StackIcon />
                          </IconButton>
                          <IconButton
                            title="Delete"
                            onClick={() => store().removeObjects([o.id])}
                          >
                            <TrashIcon />
                          </IconButton>
                        </span>
                        <IconButton
                          title={o.visible ? "Hide" : "Show"}
                          onClick={() =>
                            store().updateObject(
                              o.id,
                              (d) => void (d.visible = !d.visible),
                            )
                          }
                        >
                          {o.visible ? <EyeIcon /> : <EyeSlashIcon />}
                        </IconButton>
                      </span>
                    </li>
                  )}
                </Draggable>
              ))}
              {drop.placeholder}
            </ul>
          )}
        </Droppable>
      </DragDropContext>
    </Section>
  );
}
