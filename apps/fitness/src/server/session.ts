import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { isClerkAPIResponseError } from "@clerk/shared/error";

/**
 * Whether the browser session behind a request is still active, as Clerk
 * reports it now.
 *
 * Clerk verifies a session token from its own signature, so a token stays
 * valid until it expires, about a minute after Clerk issued it, even after
 * its session has ended. A tab that hasn't heard of a sign-out can still
 * send its token, written back into the shared cookie, after another
 * account signs in. Fitness asks Clerk about the token's session (its
 * `sid` claim) before it answers for the session's account.
 *
 * Clerk's Backend API is rate limited, so answers are kept per server
 * process:
 * - An active session is taken as active for `activeForMs` from the moment
 *   Fitness asked. Requests that arrive within that time while Clerk is
 *   answering share the answer; later ones ask again. An ended session
 *   stays usable on this server for at most that long after Clerk ends it.
 * - An ended session never becomes active again, so that answer is kept,
 *   for the most recent `endedKept` sessions.
 * - A session Clerk can't answer for, because it limits Fitness's requests
 *   or can't be reached, is refused with `SessionUnconfirmed`. A rate limit
 *   is retried within `retryWithinMs`, after the wait Clerk asks for, up to
 *   `attempts` lookups in all.
 */

/** Clerk couldn't say whether the session is active. Retrying can succeed. */
export class SessionUnconfirmed extends Error {
  constructor(options?: ErrorOptions) {
    super("Account services are unavailable. Try again shortly.", options);
  }
}

/** What Clerk reports about a session. */
type SessionAnswer = { status: string; userId: string };

/**
 * Session statuses that never become active again. A `pending` session,
 * or a status Clerk adds later, is refused without being kept.
 */
const finished = new Set([
  "abandoned",
  "ended",
  "expired",
  "removed",
  "replaced",
  "revoked",
]);

type Options = {
  /** Asks Clerk about one session. */
  lookup: (sessionId: string) => Promise<SessionAnswer>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  activeForMs?: number;
  endedKept?: number;
  retryWithinMs?: number;
  attempts?: number;
  /** How long one lookup may take before it counts as unanswered. */
  lookupTimeoutMs?: number;
};

/**
 * How long Fitness takes an active session as active. A page's requests
 * arrive together, so they share one lookup, and a sign-out takes effect
 * here within this time.
 */
const activeForMs = 1000;
/** The shortest wait before a rate-limited lookup is tried again. */
const minimumWaitMs = 250;

/** Builds a session check around `lookup`: see the module comment. */
export function sessionCheck({
  lookup,
  now = Date.now,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  activeForMs: activeFor = activeForMs,
  endedKept = 1000,
  retryWithinMs = 3000,
  attempts = 3,
  lookupTimeoutMs = 5000,
}: Options) {
  /** Active sessions, with their account and when the answer lapses. */
  const active = new Map<string, { userId: string; until: number }>();
  /** Ended sessions, oldest first. */
  const ended = new Set<string>();
  /** Lookups Clerk hasn't answered yet, with when they started. */
  const asking = new Map<
    string,
    { answer: Promise<SessionAnswer | null>; askedAt: number }
  >();

  function end(sessionId: string) {
    active.delete(sessionId);
    ended.delete(sessionId);
    ended.add(sessionId);
    while (ended.size > endedKept) {
      const [oldest] = ended;
      if (oldest === undefined) break;
      ended.delete(oldest);
    }
  }

  async function once(sessionId: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        lookup(sessionId),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Timed out")),
            lookupTimeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Clerk's answer about `sessionId`, or null when Clerk has no such
   * session. A rate limit is retried within `retryWithinMs`; anything else
   * Clerk can't answer throws `SessionUnconfirmed`.
   */
  async function ask(sessionId: string): Promise<SessionAnswer | null> {
    const started = now();
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(sessionId);
      } catch (error) {
        if (
          isClerkAPIResponseError(error) &&
          error.status === 404 &&
          error.errors.some((e) => e.code === "resource_not_found")
        )
          return null;
        if (
          !isClerkAPIResponseError(error) ||
          error.status !== 429 ||
          attempt + 1 >= attempts
        )
          throw new SessionUnconfirmed({ cause: error });
        // Clerk names the wait in seconds. Without it, wait a little longer
        // each time.
        const delay = Math.max(
          minimumWaitMs,
          error.retryAfter !== undefined
            ? error.retryAfter * 1000
            : minimumWaitMs * 2 ** attempt,
        );
        if (now() + delay - started > retryWithinMs)
          throw new SessionUnconfirmed({ cause: error });
        await wait(delay);
      }
    }
  }

  /**
   * Whether `sessionId` is an active session of `userId`. Throws
   * `SessionUnconfirmed` when Clerk can't answer.
   */
  return async function sessionActive(sessionId: string, userId: string) {
    if (ended.has(sessionId)) return false;
    const known = active.get(sessionId);
    if (known && known.until > now()) return known.userId === userId;
    // A lookup that started too long ago may answer for a session that has
    // ended since, so a request that arrives later asks again.
    const running = asking.get(sessionId);
    let answer =
      running && now() - running.askedAt < activeFor
        ? running.answer
        : undefined;
    if (!answer) {
      const askedAt = now();
      answer = ask(sessionId).then((found) => {
        if (!found || finished.has(found.status)) end(sessionId);
        else if (found.status === "active") {
          // Lapsed answers go, so the map holds only recent sessions.
          const time = now();
          for (const [id, kept] of active)
            if (kept.until <= time) active.delete(id);
          active.set(sessionId, {
            userId: found.userId,
            until: askedAt + activeFor,
          });
        }
        return found;
      });
      const lookup = { answer, askedAt };
      const settled = answer.finally(() => {
        if (asking.get(sessionId) === lookup) asking.delete(sessionId);
      });
      // The shared lookup's failure reaches each caller through `answer`.
      settled.catch(() => undefined);
      asking.set(sessionId, lookup);
    }
    const found = await answer;
    return found?.status === "active" && found.userId === userId;
  };
}

const sessionActive = sessionCheck({
  lookup: async (sessionId) => {
    const session = await clerkClient().sessions.getSession(sessionId);
    return { status: session.status, userId: session.userId };
  },
});

/**
 * Clerk's authentication of the request, when it names an active session,
 * or null when nobody is signed in or the session has ended. Throws
 * `SessionUnconfirmed` when Clerk can't say.
 */
export async function activeAuth() {
  const signedIn = await auth();
  const { userId, sessionId } = signedIn;
  if (!userId || !sessionId) return null;
  return (await sessionActive(sessionId, userId))
    ? { ...signedIn, userId, sessionId }
    : null;
}

/** The account signed in to the browser: see `activeAuth`. */
export async function activeAccount() {
  return (await activeAuth())?.userId ?? null;
}
