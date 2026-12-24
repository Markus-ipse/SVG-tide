import {
  ArrowDownTrayIcon,
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  DocumentPlusIcon,
  FolderOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@heroicons/react/20/solid";
import { useRef } from "react";
import { emptyDoc, parseDoc } from "../core/document";
import { exportSvg } from "../core/evaluate";
import { useStore } from "../state/store";
import { IconButton } from "./fields";
import { PERSPECTIVE_ICON } from "./icons";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const Divider = () => <span className="mx-1 h-5 w-px bg-neutral-700" />;

export function TopBar() {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const zoom = useStore((s) => s.view.zoom);
  const perspective = useStore((s) => s.doc.perspective.enabled);
  const fileInput = useRef<HTMLInputElement>(null);
  const store = useStore.getState;

  const open = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const doc = parseDoc(parsed?.doc ?? parsed);
      if (!doc) throw new Error("not a project file");
      store().loadDocument(doc);
    } catch {
      alert("That file is not an SVG Tide project (.tide.json).");
    }
  };

  const textButton =
    "flex h-7 items-center gap-1.5 rounded px-2 text-xs text-neutral-300 hover:bg-neutral-700 hover:text-white [&>svg]:h-4 [&>svg]:w-4";

  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-800 bg-neutral-900 px-3">
      <h1 className="mr-3 text-sm font-semibold tracking-tight text-neutral-100">
        SVG <span className="text-orange-400">Tide</span>
      </h1>

      <IconButton
        title="Undo (Ctrl+Z)"
        disabled={!canUndo}
        onClick={() => store().undo()}
      >
        <ArrowUturnLeftIcon />
      </IconButton>
      <IconButton
        title="Redo (Ctrl+Shift+Z)"
        disabled={!canRedo}
        onClick={() => store().redo()}
      >
        <ArrowUturnRightIcon />
      </IconButton>
      <Divider />
      <IconButton title="Zoom out" onClick={() => store().zoomBy(1 / 1.25)}>
        <MinusIcon />
      </IconButton>
      <button
        type="button"
        title="Fit artboard (Ctrl+0)"
        className="h-7 w-14 rounded text-xs tabular-nums text-neutral-300 hover:bg-neutral-700"
        onClick={() => store().fitView()}
      >
        {Math.round(zoom * 100)}%
      </button>
      <IconButton title="Zoom in" onClick={() => store().zoomBy(1.25)}>
        <PlusIcon />
      </IconButton>
      <Divider />
      <IconButton
        title="Perspective guides (H)"
        active={perspective}
        onClick={() => store().togglePerspective()}
      >
        {PERSPECTIVE_ICON}
      </IconButton>

      <span className="flex-1" />

      <button
        type="button"
        className={textButton}
        onClick={() => {
          if (confirm("Start a new, empty document? (You can undo this.)"))
            store().loadDocument(emptyDoc());
        }}
      >
        <DocumentPlusIcon /> New
      </button>
      <button
        type="button"
        className={textButton}
        onClick={() => fileInput.current?.click()}
      >
        <FolderOpenIcon /> Open
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void open(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className={textButton}
        title="Save the editable project, including modifier stacks"
        onClick={() =>
          download(
            "drawing.tide.json",
            JSON.stringify(
              { app: "svg-tide", version: 1, doc: store().doc },
              null,
              2,
            ),
            "application/json",
          )
        }
      >
        <ArrowDownTrayIcon /> Save project
      </button>
      <button
        type="button"
        className="ml-1 flex h-7 items-center gap-1.5 rounded bg-orange-500 px-3 text-xs font-medium text-white hover:bg-orange-400 [&>svg]:h-4 [&>svg]:w-4"
        title="Export the result as a plain SVG with all modifiers applied"
        onClick={() =>
          download("drawing.svg", exportSvg(store().doc), "image/svg+xml")
        }
      >
        <ArrowDownTrayIcon /> Export SVG
      </button>
    </header>
  );
}
