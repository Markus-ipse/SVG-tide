import { useRef } from "react";

/**
 * If a field is shown, when that depends on its own value: once it is there,
 * changing the value can't make it disappear halfway through the change.
 */
export function useShown<T>(value: T, showsAt: (value: T) => boolean) {
  const shownAt = useRef(value);
  if (showsAt(value)) shownAt.current = value;
  return showsAt(shownAt.current);
}
