import type { Session } from "./session";

/**
 * Runs `cleanup` each time a sign-in ends, whether the person signs out or
 * Fitness ends it, as when Clerk refuses its refresh. Export files hold the
 * account's data, so deleting them here leaves a share sheet that is still
 * opening, or already open, with no file to share. A failed cleanup runs
 * again at the next launch.
 */
export function onSignInEnd(source: Pick<Session, "subscribe" | "getState">, cleanup: () => void) {
  let signedIn = source.getState().status === "signedIn";
  return source.subscribe(() => {
    const now = source.getState().status === "signedIn";
    if (signedIn && !now)
      try {
        cleanup();
      } catch {
        // The app clears export files again at the next launch.
      }
    signedIn = now;
  });
}
