import { useEffect } from "react";
import { leaderOf, moveTogether } from "../core/group";
import { nudge } from "../core/perspective";
import { dropPoint } from "../core/sides";
import { onlySelected, sidePickOf, useStore } from "../state/store";
import { TOOLS } from "./tools";

export function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.matches("input, textarea, select") &&
        // these don't use the keyboard, but keep the focus after a click
        !e.target.matches("[type=checkbox], [type=color]")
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
        s.duplicateObjects(s.selectedIds);
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        // changing tools would throw away the points drawn so far
        if (s.tool === "pen" || s.tool === "curve") return;
        s.setTool("select");
        s.select(s.doc.objects.filter((o) => o.visible).map((o) => o.id));
        return;
      }
      if (mod && key === "0") {
        e.preventDefault();
        s.fitView();
        return;
      }
      if (mod || e.altKey) return;

      const hasSelection = s.selectedIds.length > 0;
      if ((key === "delete" || key === "backspace") && hasSelection) {
        e.preventDefault();
        const pick = sidePickOf(s);
        if (pick) {
          // not the object when no side is picked: that is never what is meant
          if (pick.sides.length > 0) s.setSideLook({ hidden: true });
          return;
        }
        // with a path point selected, Delete removes that point, not the object
        const o = onlySelected(s);
        const point = s.selectedPoint;
        if (o?.shape.kind === "spline" && point !== null) {
          if (point < o.shape.points.length) {
            s.updateObject(o.id, (o) => dropPoint(o, point));
          }
          s.selectPoint(null);
          return;
        }
        s.removeObjects(s.selectedIds);
        return;
      }
      if (key === "escape") {
        if (s.tool !== "select") s.setTool("select");
        else if (sidePickOf(s)) s.pickSides(null);
        else if (s.selectedPoint !== null) s.selectPoint(null);
        else s.select([]);
        return;
      }
      if (key.startsWith("arrow") && hasSelection) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx =
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        s.placeSelected((perspective, objects) => {
          const lead = leaderOf(perspective, objects);
          const to = nudge(perspective, lead, { x: dx, y: dy });
          return moveTogether(perspective, objects, lead, to);
        }, `${s.selectedIds.join()}:nudge`);
        return;
      }
      if (key === "h") {
        s.togglePerspective();
        return;
      }
      const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
      if (tool) s.setTool(tool.tool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
