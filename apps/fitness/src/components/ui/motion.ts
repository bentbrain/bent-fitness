import { useSyncExternalStore } from "react";

const query = "(prefers-reduced-motion: no-preference)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * Whether motion may run. The server and the first paint assume reduced
 * motion, so nothing moves until the browser says motion is welcome.
 * Prefer `motion-safe:` and `motion-reduce:` classes; use this only for
 * motion a class can't express, such as a scripted sequence.
 */
export function useMotionAllowed() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
