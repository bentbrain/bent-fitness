import { isClerkAPIResponseError } from "@clerk/shared/error";

/** The shortest wait before a rate-limited Clerk call is tried again. */
const minimumWaitMs = 250;

type Options = {
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  /** How long after the first call the last one may start. */
  retryWithinMs?: number;
  /** How many calls to make while Clerk limits them. */
  attempts?: number;
};

/**
 * Runs `call`, and runs it again while Clerk's Backend API limits Fitness's
 * requests (HTTP 429), after the wait Clerk names in `Retry-After`, or
 * without it a wait twice as long each time. It makes at most `attempts`
 * calls, and none that would start more than `retryWithinMs` after the
 * first. Other failures, and a limit that lasts longer, reach the caller.
 */
export async function whileLimited<T>(
  call: () => Promise<T>,
  {
    // Elapsed time that clock corrections don't change.
    now = () => performance.now(),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retryWithinMs = 3000,
    attempts = 3,
  }: Options = {},
): Promise<T> {
  const started = now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      if (
        !isClerkAPIResponseError(error) ||
        error.status !== 429 ||
        attempt >= attempts
      )
        throw error;
      const delay = Math.max(
        minimumWaitMs,
        error.retryAfter !== undefined
          ? error.retryAfter * 1000
          : minimumWaitMs * 2 ** (attempt - 1),
      );
      if (now() + delay - started > retryWithinMs) throw error;
      await wait(delay);
    }
  }
}
