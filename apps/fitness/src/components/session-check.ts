import { useClerk } from "@clerk/tanstack-react-start";
import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether Clerk has loaded in this browser and confirmed who is signed in:
 * `confirmed` once it has, `failed` when it couldn't load, and `waiting`
 * until then, including while the server renders and the page hydrates.
 * Until Clerk loads it reports the session the server saw, which another
 * tab can have changed since.
 */
export function useSessionCheck() {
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

/** What a page says when Clerk can't load to check the sign-in. */
export const sessionCheckFailed =
  "Fitness couldn't check your sign-in. Check your connection, then reload the page.";
