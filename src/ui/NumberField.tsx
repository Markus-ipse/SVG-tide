import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { evaluate } from "../core/expression";
import { useStore } from "../state/store";
import { followDrag } from "./followDrag";

const format = (n: number) => String(Math.round(n * 1000) / 1000);

const decimals = (step: number) => {
  const text = String(step);
  return text.includes(".") ? text.length - text.indexOf(".") - 1 : 0;
};

interface NumberFieldProps {
  label: string;
  value: number;
  onChange(value: number): void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
}

/** Width of the arrows at both ends, which take one step when clicked. */
const ARROW = 18;
const TOUCH_ARROW = 32;
/** A range of no more steps than this shows as a bar, or is a count. */
const SHORT_RANGE = 200;
/** Pixels to drag to count one further. */
const PIXELS_PER_COUNT = 5;

/**
 * Number input that works like Blender's. Drag it sideways to change the value
 * (Shift: finer, Ctrl: round values, Escape or right-click: cancel), click it
 * to type a number or a sum, or click the arrows at its ends to step. A drag or
 * something typed is one step to undo.
 */
export function NumberField({
  label,
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  integer = false,
  suffix = "",
}: NumberFieldProps) {
  /** What is being typed; null when the field isn't focused. */
  const [draft, setDraft] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const isTyping = useRef(false);
  const stopDrag = useRef<(() => void) | null>(null);
  const isEditing = draft !== null;
  const isShort = (max - min) / step <= SHORT_RANGE;
  const isSlider = isShort && !integer && min === 0;

  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = (n: number, digits: number) => {
    n = clamp(Number(n.toFixed(integer ? 0 : digits)));
    if (Number.isFinite(n) && n !== value) onChange(n);
    return n;
  };
  const digits = decimals(step);
  // a drag outlives the render it started in
  const latest = useRef({ value, commit });
  latest.current = { value, commit };

  // when it holds the number without its unit, to type over
  useLayoutEffect(() => {
    if (isEditing) input.current!.select();
  }, [isEditing]);

  // Any press outside it ends the typing, before it does anything else. Leaving
  // it to the browser is not enough: the list of objects keeps the focus where
  // it is, and the number would end up in the next object.
  useEffect(() => {
    if (!isEditing) return;
    const onPress = (e: PointerEvent) => {
      if (e.target !== input.current) input.current!.blur();
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [isEditing]);

  // the field can disappear halfway, for example when its modifier is removed
  useEffect(
    () => () => {
      stopDrag.current?.();
      if (isTyping.current) useStore.getState().endHold(true);
    },
    [],
  );

  /** No focus and no text selection until it turns out to be a click. */
  const onMouseDown = (e: React.MouseEvent) => {
    if (!isEditing || e.target !== input.current) e.preventDefault();
  };
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (isEditing && e.target === input.current)) return;
    // For a mouse this would leave out all mouse events until it is released,
    // and a right-click that cancels the drag would focus the field.
    if (e.pointerType !== "mouse") e.preventDefault();
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    const field = e.currentTarget;
    const width = input.current!.clientWidth;
    const perPixel = isSlider
      ? (max - min) / width
      : isShort && integer
        ? step / PIXELS_PER_COUNT
        : step;
    let exact = 0;
    stopDrag.current = followDrag(field, e.nativeEvent, {
      start() {
        useStore.getState().startHold();
        setIsDragging(true);
        exact = latest.current.value;
      },
      move(by, { shiftKey, ctrlKey, metaKey }) {
        if (by === 0) return;
        // it turns back at once at the ends, however far the pointer went on
        exact = clamp(exact + by * perPixel * (shiftKey ? 0.1 : 1));
        const isRound = ctrlKey || metaKey;
        const coarse = step * 10;
        const goal = isRound ? Math.round(exact / coarse) * coarse : exact;
        latest.current.commit(goal, digits + (shiftKey && !isRound ? 1 : 0));
      },
      end(isKept) {
        useStore.getState().endHold(isKept);
        setIsDragging(false);
      },
      click({ clientX, pointerType }) {
        const arrow = pointerType === "touch" ? TOUCH_ARROW : ARROW;
        const { left, right } = input.current!.getBoundingClientRect();
        const by =
          field !== input.current
            ? 0
            : clientX < left + arrow
              ? -step
              : clientX > right - arrow
                ? step
                : 0;
        if (by) latest.current.commit(latest.current.value + by, digits + 2);
        else input.current!.focus();
      },
    });
  };

  /** What was typed, with or without the unit at the end. */
  const typed = () => {
    const text = (draft ?? "").trim();
    return evaluate(
      text.endsWith(suffix) ? text.slice(0, text.length - suffix.length) : text,
    );
  };

  /** Keep what was typed if it makes sense, or go back to how it was. */
  const finishTyping = (isKept: boolean) => {
    if (!isTyping.current) return;
    isTyping.current = false;
    // opening and closing the field doesn't round a value with more decimals
    const n = isKept && draft !== format(value) ? typed() : null;
    if (n !== null) commit(n, Math.max(3, digits));
    useStore.getState().endHold(isKept);
    setDraft(null);
  };

  return (
    <div className="flex min-h-7 items-center gap-2 text-xs coarse:min-h-10">
      <span
        className="w-24 shrink-0 cursor-ew-resize touch-pan-y select-none truncate text-neutral-400 hover:text-neutral-200"
        onPointerDown={onPointerDown}
        onMouseDown={onMouseDown}
      >
        {label}
      </span>
      <span
        className={`group/number relative min-w-0 flex-1 overflow-hidden rounded ring-1 ${
          isEditing
            ? "bg-neutral-950 ring-orange-500"
            : isDragging
              ? "bg-neutral-700 ring-neutral-500"
              : "bg-neutral-800 ring-transparent hover:bg-neutral-700"
        }`}
      >
        {isSlider && !isEditing && (
          <span
            className="pointer-events-none absolute inset-y-0 left-0 bg-orange-500/30"
            style={{ width: `${(100 * (clamp(value) - min)) / (max - min)}%` }}
          />
        )}
        <input
          ref={input}
          aria-label={label}
          title={
            isEditing
              ? undefined
              : "Drag to change (Shift: finer, Ctrl: round values) or click to type"
          }
          className={`relative w-full touch-pan-y bg-transparent px-2 py-1 text-center tabular-nums text-neutral-100 outline-none ${
            isEditing ? "cursor-text" : "cursor-ew-resize select-none"
          }`}
          maxLength={100}
          value={draft ?? format(value) + suffix}
          onPointerDown={onPointerDown}
          onMouseDown={onMouseDown}
          onFocus={() => {
            isTyping.current = true;
            useStore.getState().startHold();
            setDraft(format(value));
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finishTyping(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              finishTyping(false);
              e.currentTarget.blur();
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const by =
                (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1);
              const from = typed() ?? value;
              setDraft(format(commit(from + by, digits + 2)));
            }
          }}
        />
        {!isEditing &&
          ["left-1", "right-1"].map((side) => (
            <svg
              key={side}
              viewBox="0 0 6 10"
              className={`pointer-events-none absolute top-1/2 h-2 w-1.5 -translate-y-1/2 fill-none stroke-neutral-300 stroke-2 opacity-0 group-hover/number:opacity-100 coarse:opacity-100 ${side}`}
            >
              <path d={side === "left-1" ? "M5 1 1 5l4 4" : "M1 1l4 4-4 4"} />
            </svg>
          ))}
      </span>
    </div>
  );
}
