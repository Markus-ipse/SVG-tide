import { useSyncExternalStore } from "react";

const finger = window.matchMedia("(pointer: coarse)");

/** If it is used with a finger, like the `coarse:` classes. */
export const useIsTouch = () =>
  useSyncExternalStore(
    (onChange) => {
      finger.addEventListener("change", onChange);
      return () => finger.removeEventListener("change", onChange);
    },
    () => finger.matches,
  );

/** How much bigger handles are for a finger. */
export const useGrow = () => (useIsTouch() ? 1.5 : 1);
