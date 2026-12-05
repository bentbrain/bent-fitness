import { useSyncExternalStore } from "react";

/** The width from which a list and its detail sit side by side. */
const query = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * Whether the window is 1024px or wider, where History and Exercises show
 * a detail pane beside the list. The server assumes a phone.
 */
export function useWide() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
