import { useClerk } from "@clerk/tanstack-react-start";
import { useCallback, useSyncExternalStore } from "react";

/** Subscribes to Clerk's changes, including its loading status. */
function useClerkChanges() {
  const clerk = useClerk();
  const subscribe = useCallback(
    (changed: () => void) => {
      const stopListening = clerk.addListener(changed);
      clerk.on("status", changed);
      return () => {
        stopListening();
        clerk.off("status", changed);
      };
    },
    [clerk],
  );
  return { clerk, subscribe };
}

/**
 * Whether Clerk has loaded in this browser and confirmed who is signed in:
 * `confirmed` once it has, `failed` when it couldn't load, and `waiting`
 * until then, including while the server renders and the page hydrates.
 * Until Clerk loads it reports the session the server saw, which another
 * tab can have changed since.
 */
export function useSessionCheck() {
  const { clerk, subscribe } = useClerkChanges();
  return useSyncExternalStore<"confirmed" | "failed" | "waiting">(
    subscribe,
    () =>
      clerk.loaded
        ? "confirmed"
        : clerk.status === "error"
          ? "failed"
          : "waiting",
    () => "waiting",
  );
}

/**
 * The ID of the Clerk session signed in on this page, as Clerk in the
 * browser reports it: `""` while nobody is signed in, and null until Clerk
 * has loaded.
 */
export function useSignedInSession() {
  const { clerk, subscribe } = useClerkChanges();
  return useSyncExternalStore<string | null>(
    subscribe,
    () => (clerk.loaded ? (clerk.session?.id ?? "") : null),
    () => null,
  );
}

/** What a page says when Clerk can't load to check the sign-in. */
export const sessionCheckFailed =
  "byo.fitness couldn't check your sign-in. Check your connection, then reload the page.";
