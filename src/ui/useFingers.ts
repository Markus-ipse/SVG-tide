import { useRef } from "react";
import { Vec, distance, lerp, sub } from "../core/vec";
import { View, clampZoom, useStore } from "../state/store";

export type Pointer = React.PointerEvent<SVGSVGElement>;

/** Screen pixels from which a finger still gets hold of a handle or a point. */
export const FINGER_REACH = 24;
/** Pixels a finger can stray before a tap becomes a drag. */
const TAP_SLACK = 8;
export const DOUBLE_TAP_MS = 400;

interface FingerActions {
  /** What a mouse button does when it goes down, moves and goes up. */
  press(e: Pointer): void;
  move(e: Pointer): void;
  release(e: Pointer): void;
  doubleTap(e: Pointer): void;
  /** The finger shows where a point will be; it is placed when it is lifted. */
  placesOnLift(): boolean;
  /** What a finger gets hold of, or taps on, and how far it is from there. */
  reach(e: Pointer, isTap: boolean): { target: EventTarget; by: Vec };
  /**
   * A second finger came down: take back what the first one is doing, and stop
   * showing what it was going to do. Returns false when it should go on instead.
   */
  interrupt(): boolean;
  /** The finger was lifted without the browser saying so. */
  abandon(): void;
}

const at = (e: { clientX: number; clientY: number }): Vec => ({
  x: e.clientX,
  y: e.clientY,
});

/**
 * Fingers on the canvas. One does what the mouse does, but only once it moves
 * or is lifted: until then a second one can follow, and two fingers move the
 * canvas and zoom it.
 */
export function useFingers(actions: FingerActions) {
  /** Where the fingers are. From the third one on they don't count. */
  const fingers = useRef(new Map<number, Vec>());
  /** The press of a finger that did nothing yet. */
  const waiting = useRef<Pointer | null>(null);
  /** The finger that is used as the mouse, and how far from its place it is. */
  const pressed = useRef<{ id: number; by: Vec } | null>(null);
  /** The fingers and the view when two of them came down. */
  const pinch = useRef<{ view: View; fingers: Vec[] } | null>(null);
  const lastTap = useRef({ time: -Infinity, x: 0, y: 0 });

  /** If a tap now can be the second one of a double tap on the canvas. */
  const isTapping = (e: React.MouseEvent) =>
    e.timeStamp - lastTap.current.time < DOUBLE_TAP_MS &&
    distance(lastTap.current, at(e)) < FINGER_REACH;

  const shifted = (e: Pointer, by: Vec, target = e.target): Pointer =>
    // spreading it would lose its methods
    Object.assign(Object.create(Object.getPrototypeOf(e)) as Pointer, e, {
      clientX: e.clientX + by.x,
      clientY: e.clientY + by.y,
      target,
    });

  const begin = (e: Pointer, isTap: boolean) => {
    const { target, by } = actions.reach(e, isTap);
    waiting.current = null;
    pressed.current = { id: e.pointerId, by };
    actions.press(shifted(e, by, target));
  };

  const onDown = (e: Pointer) => {
    // or the browser makes mouse events of it as well; but without those
    // whatever is being typed doesn't end by itself
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.isPrimary) {
      // the only one there is, whatever was missed before
      if (pressed.current) actions.abandon();
      fingers.current.clear();
      pressed.current = null;
      pinch.current = null;
    }
    if (fingers.current.size >= 2) return;
    fingers.current.set(e.pointerId, at(e));
    if (fingers.current.size === 1) {
      waiting.current = e;
      return;
    }
    if (!actions.interrupt()) return;
    waiting.current = null;
    pressed.current = null;
    pinch.current = {
      view: useStore.getState().view,
      fingers: [...fingers.current.values()],
    };
  };

  const onMove = (e: Pointer) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, at(e));
    if (pinch.current) {
      if (fingers.current.size < 2) return;
      const { view, fingers: from } = pinch.current;
      const to = [...fingers.current.values()];
      const { left, top } = e.currentTarget.getBoundingClientRect();
      const corner = { x: left, y: top };
      const middle = sub(lerp(from[0], from[1], 0.5), corner);
      const next = sub(lerp(to[0], to[1], 0.5), corner);
      const spread = Math.max(1, distance(from[0], from[1]));
      const zoom = clampZoom((view.zoom * distance(to[0], to[1])) / spread);
      // what was between the fingers stays there
      useStore.getState().setView({
        zoom,
        x: view.x + middle.x / view.zoom - next.x / zoom,
        y: view.y + middle.y / view.zoom - next.y / zoom,
      });
      return;
    }
    const first = waiting.current;
    if (first) {
      if (actions.placesOnLift()) return actions.move(e);
      if (distance(at(first), at(e)) < TAP_SLACK) return;
      begin(first, false);
    }
    if (pressed.current?.id === e.pointerId)
      actions.move(shifted(e, pressed.current.by));
  };

  const onUp = (e: Pointer) => {
    if (!fingers.current.delete(e.pointerId)) return;
    const isLifted = e.type !== "pointercancel";
    const first = waiting.current;
    const isTap = first !== null && isLifted;
    waiting.current = null;
    if (isTap) begin(actions.placesOnLift() ? e : first, true);
    else if (first) actions.interrupt();
    if (pressed.current?.id === e.pointerId) {
      actions.release(shifted(e, pressed.current.by));
      pressed.current = null;
    }
    if (fingers.current.size === 0) pinch.current = null;
    if (isTap) onTap(e);
  };

  /** Also for a stylus, which does everything else like a mouse. */
  const onTap = (e: Pointer) => {
    const isDouble = isTapping(e);
    lastTap.current = { time: isDouble ? -Infinity : e.timeStamp, ...at(e) };
    if (isDouble) actions.doubleTap(e);
  };

  return { onDown, onMove, onUp, onTap, isTapping };
}
