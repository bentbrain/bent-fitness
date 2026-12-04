import type { Session } from "./session";

/**
 * Runs `cleanup` each time a sign-in ends, whether the person signs out or
 * Fitness ends it, as when Clerk refuses its refresh. Export files hold the
 * account's data, so they're deleted here, even while a share sheet that is
 * opening or already open still shows them. A failed cleanup runs again at
 * the next launch.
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

/**
 * A check that `owner` is still signed in under the sign-in current when
 * this is called. It fails once that sign-in ends, even while no other has
 * started, and for a check made after it ended.
 */
export function sameSignInOf(source: Pick<Session, "generation" | "getState">, owner: string) {
  const generation = source.generation();
  return () => {
    const state = source.getState();
    return source.generation() === generation && state.status === "signedIn" && state.owner === owner;
  };
}
