import { useEffect } from "react";
import { useStore } from "../state/store";
import { TOOLS } from "./tools";

export function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.matches("input, textarea, select")
      )
        return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        if (s.selectedId) s.duplicateObject(s.selectedId);
        return;
      }
      if (mod && key === "0") {
        e.preventDefault();
        s.fitView();
        return;
      }
      if (mod || e.altKey) return;

      if ((key === "delete" || key === "backspace") && s.selectedId) {
        e.preventDefault();
        s.removeObject(s.selectedId);
        return;
      }
      if (key === "escape") {
        if (s.tool !== "select") s.setTool("select");
        else s.select(null);
        return;
      }
      if (key.startsWith("arrow") && s.selectedId) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx =
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        s.updateObject(
          s.selectedId,
          (o) => {
            o.x += dx;
            o.y += dy;
          },
          `${s.selectedId}:nudge`,
        );
        return;
      }
      const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
      if (tool) s.setTool(tool.tool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
