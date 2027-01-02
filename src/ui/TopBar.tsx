import {
  ArrowDownTrayIcon,
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  DocumentPlusIcon,
  EllipsisVerticalIcon,
  FolderOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@heroicons/react/20/solid";
import { useEffect, useRef, useState } from "react";
import { emptyDoc, parseDoc } from "../core/document";
import { exportSvg } from "../core/evaluate";
import { useStore } from "../state/store";
import { Plane, planeIn, planesIn } from "../core/perspective";
import { Choice, IconButton } from "./fields";
import { PERSPECTIVE_ICON } from "./icons";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const PLANES: Record<Plane, { label: string; title: string }> = {
  left: {
    label: "Left side",
    title: "New shapes stand on a wall that runs to the left vanishing point",
  },
  right: {
    label: "Right side",
    title: "New shapes stand on a wall that runs to the right vanishing point",
  },
  side: {
    label: "Side wall",
    title:
      "New shapes stand on the left wall, or on the right one if you start to the right of the vanishing point",
  },
  floor: {
    label: "Floor/ceiling",
    title:
      "New shapes lie on the floor, or on the ceiling if you start above the horizon",
  },
  page: { label: "Flat", title: "New shapes lie flat on the page" },
};
const FRONT = { label: "Front", title: "New shapes face the viewer" };

const Divider = () => <span className="mx-1 h-5 w-px bg-neutral-700" />;

export function TopBar() {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const zoom = useStore((s) => s.view.zoom);
  const { enabled, points } = useStore((s) => s.doc.perspective);
  const drawPlane = useStore((s) => s.drawPlane);
  const fileInput = useRef<HTMLInputElement>(null);
  const store = useStore.getState;
  /** On a phone what is done with files is in a menu. */
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMenuOpen) return;
    const close = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setIsMenuOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [isMenuOpen]);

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
    "flex h-7 items-center gap-1.5 rounded px-2 text-xs text-neutral-300 hover:bg-neutral-700 hover:text-white [&>svg]:h-4 [&>svg]:w-4 coarse:h-9 compact:h-11 compact:gap-3 compact:px-3 compact:text-sm";
  const buttonText = "max-[1120px]:sr-only compact:!not-sr-only";

  return (
    <header className="relative flex h-11 shrink-0 items-center gap-1 border-b border-neutral-800 bg-neutral-900 px-3 compact:h-auto compact:px-2 compact:py-1 stacked:h-auto stacked:min-h-11 stacked:flex-wrap stacked:py-1">
      <h1 className="mr-3 whitespace-nowrap compact:sr-only text-sm font-semibold tracking-tight text-neutral-100">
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
      <IconButton
        title="Zoom out"
        className="compact:hidden"
        onClick={() => store().zoomBy(1 / 1.25)}
      >
        <MinusIcon />
      </IconButton>
      <button
        type="button"
        title="Fit artboard (Ctrl+0)"
        className="h-7 w-14 rounded text-xs tabular-nums text-neutral-300 hover:bg-neutral-700 coarse:h-9"
        onClick={() => store().fitView()}
      >
        {Math.round(zoom * 100)}%
      </button>
      <IconButton
        title="Zoom in"
        className="compact:hidden"
        onClick={() => store().zoomBy(1.25)}
      >
        <PlusIcon />
      </IconButton>
      <Divider />
      <IconButton
        title="Perspective guides (H)"
        active={enabled}
        onClick={() => store().togglePerspective()}
      >
        {PERSPECTIVE_ICON}
      </IconButton>
      {enabled && (
        <Choice
          label="Vanishing points"
          // on a phone it is only in the panel
          className="compact:hidden"
          value={points}
          options={[
            { value: 1, label: "1 point", title: "One vanishing point" },
            { value: 2, label: "2 points", title: "Two vanishing points" },
          ]}
          onChange={(v) => store().setVanishingPoints(v)}
        />
      )}
      {enabled && (
        <div className="flex items-center gap-1 stacked:order-last stacked:w-full stacked:overflow-x-auto">
          <span className="ml-2 whitespace-nowrap text-xs text-neutral-400 stacked:ml-1">
            Draw on
          </span>
          <Choice<Plane>
            label="Draw on"
            value={planeIn({ points }, drawPlane)}
            options={planesIn({ points }).map((value) => ({
              value,
              ...(points === 1 && value === "page" ? FRONT : PLANES[value]),
            }))}
            onChange={(v) => store().setDrawPlane(v)}
          />
        </div>
      )}

      <span className="flex-1" />

      <div ref={menu} className="flex items-center">
        <IconButton
          title="File"
          className="hidden compact:flex"
          active={isMenuOpen}
          onClick={() => setIsMenuOpen(!isMenuOpen)}
        >
          <EllipsisVerticalIcon />
        </IconButton>
        <div
          className={`flex items-center gap-1 compact:absolute compact:right-2 compact:top-12 compact:z-30 compact:flex-col compact:items-stretch compact:rounded compact:border compact:border-neutral-700 compact:bg-neutral-800 compact:p-1 compact:shadow-xl ${
            isMenuOpen ? "" : "compact:hidden"
          }`}
          onClick={() => setIsMenuOpen(false)}
        >
          <button
            type="button"
            className={textButton}
            title="Start a new document"
            onClick={() => {
              if (confirm("Start a new, empty document? (You can undo this.)"))
                store().loadDocument(emptyDoc());
            }}
          >
            <DocumentPlusIcon />
            <span className={buttonText}>New</span>
          </button>
          <button
            type="button"
            className={textButton}
            title="Open a saved project"
            onClick={() => fileInput.current?.click()}
          >
            <FolderOpenIcon />
            <span className={buttonText}>Open</span>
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
            <ArrowDownTrayIcon />
            <span className={buttonText}>Save project</span>
          </button>
          <button
            type="button"
            className="ml-1 flex h-7 items-center gap-1.5 rounded bg-orange-500 px-3 text-xs font-medium text-white hover:bg-orange-400 coarse:h-9 compact:ml-0 compact:h-11 compact:gap-3 compact:text-sm [&>svg]:h-4 [&>svg]:w-4"
            title="Export the result as a plain SVG with all modifiers applied"
            onClick={() =>
              download("drawing.svg", exportSvg(store().doc), "image/svg+xml")
            }
          >
            <ArrowDownTrayIcon /> Export SVG
          </button>
        </div>
      </div>
    </header>
  );
}
