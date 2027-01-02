import { dropPoint } from "../core/sides";
import { onlySelected, sidePickOf, useStore } from "../state/store";

/** Delete what is picked: sides, else the point of a path, else the objects. */
export function deletePicked() {
  const s = useStore.getState();
  const pick = sidePickOf(s);
  if (pick) {
    // not the object when no side is picked: that is never what is meant
    if (pick.sides.length > 0) s.setSideLook({ hidden: true });
    return;
  }
  // with a path point selected that point goes, not the object
  const o = onlySelected(s);
  const point = s.selectedPoint;
  if (o?.shape.kind === "spline" && point !== null) {
    if (point < o.shape.points.length)
      s.updateObject(o.id, (o) => dropPoint(o, point));
    s.selectPoint(null);
    return;
  }
  s.removeObjects(s.selectedIds);
}

/** Make a smooth point of a path a corner, or the other way round. */
export function switchCorner(objectId: string, index: number) {
  const s = useStore.getState();
  s.updateObject(objectId, (o) => {
    if (o.shape.kind !== "spline") return;
    const p = o.shape.points[index];
    if (p) p.corner = !p.corner;
  });
  s.selectPoint(index);
}
