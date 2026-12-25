/** Pixels the pointer can stray before a click becomes a drag. */
const CLICK_SLACK = 3;

interface DragSteps {
  start(): void;
  /** The pointer went `by` pixels to the right. */
  move(by: number, e: PointerEvent): void;
  /** Escape and the right mouse button end it without keeping the result. */
  end(isKept: boolean): void;
  /** It was only a click. */
  click(e: PointerEvent): void;
}

let isDragging = false;
/** The browser can lock the pointer when the drag is already over. */
const dropLateLock = () => {
  if (!isDragging && document.pointerLockElement) document.exitPointerLock();
};

/**
 * Follow the pointer sideways after it went down on `target`. The cursor is
 * hidden and held in place where the browser allows it, so that a drag doesn't
 * end at the edge of the screen. Returns a function that stops following.
 */
export function followDrag(
  target: HTMLElement,
  down: PointerEvent,
  steps: DragSteps,
): () => void {
  let state: "pressed" | "dragging" | "over" = "pressed";
  let last = down.clientX;
  let strayed = 0;
  const listeners = new AbortController();
  const isLocked = () => document.pointerLockElement === target;

  const finish = (isKept: boolean) => {
    const wasDragging = state === "dragging";
    state = "over";
    if (wasDragging) steps.end(isKept);
  };
  const stop = () => {
    listeners.abort();
    isDragging = false;
    finish(true);
    if (isLocked()) document.exitPointerLock();
  };
  const holdCursor = async () => {
    if (down.pointerType !== "mouse") return;
    // adding the same one again does nothing
    document.addEventListener("pointerlockchange", dropLateLock);
    try {
      await target.requestPointerLock();
    } catch {
      // not allowed here: the pointer just goes as far as the screen does
    }
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    const by = isLocked() ? e.movementX : e.clientX - last;
    last = e.clientX;
    if (e.buttons & 2) return finish(false);
    // released where nothing told about it, like in another window
    if (!(e.buttons & 1)) return stop();
    if (state === "over") return;
    if (state === "dragging") return steps.move(by, e);
    strayed += by;
    if (Math.abs(strayed) < CLICK_SLACK) return;
    state = "dragging";
    isDragging = true;
    steps.start();
    void holdCursor();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    const isClick =
      state === "pressed" && Math.abs(e.clientY - down.clientY) < 10;
    stop();
    if (isClick) steps.click(e);
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId === down.pointerId) stop();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (["Shift", "Control", "Meta", "Alt"].includes(e.key)) return;
    // no shortcuts and no other field until the button is released
    e.stopPropagation();
    e.preventDefault();
    if (e.key === "Escape") finish(false);
  };
  let hadLock = false;
  const onLockChange = () => {
    // Escape can take the lock away without a key event
    if (hadLock && !isLocked() && document.hasFocus()) finish(false);
    hadLock = isLocked();
  };

  target.setPointerCapture(down.pointerId);
  const { signal } = listeners;
  window.addEventListener("pointermove", onMove, { signal });
  window.addEventListener("pointerup", onUp, { signal });
  window.addEventListener("pointercancel", onCancel, { signal });
  window.addEventListener("keydown", onKeyDown, { signal, capture: true });
  window.addEventListener("contextmenu", (e) => e.preventDefault(), {
    signal,
  });
  document.addEventListener("pointerlockchange", onLockChange, { signal });
  return stop;
}
