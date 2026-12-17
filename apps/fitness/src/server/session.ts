import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { isClerkAPIResponseError } from "@clerk/shared/error";
import { logRefusal } from "./refusal-log";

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
 * - Clerk's answer that a session is active is used for `activeForMs` from
 *   when Fitness sent the lookup that got it, judged when the answer is
 *   used. Requests share a lookup that started within that time, and a
 *   request whose answer arrives later than that is refused. So an ended
 *   session is accepted at most that long after Clerk ends it.
 * - An ended session never becomes active again, so that answer always
 *   wins, and is kept for the most recent `endedKept` sessions.
 * - A session Clerk can't answer for, because it limits Fitness's requests
 *   or can't be reached, is refused with `SessionUnconfirmed`. Once Clerk
 *   limits requests, no lookup is sent until the wait it asks for, and a
 *   request that would wait longer than `retryWithinMs` is refused. A
 *   request makes at most `attempts` lookups while Clerk limits them.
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
 * Clerk's answer, or null for a session Clerk doesn't know, with when it
 * was asked and when the answer arrived.
 */
type Reply = {
  found: SessionAnswer | null;
  sentAt: number;
  receivedAt: number;
};

/**
 * Why a session was refused, with timings in milliseconds:
 * - `late`: the answer was used `ageMs` after its lookup was sent, which
 *   took `lookupMs`; the refused request had waited `requestMs`.
 * - `timeout`: the lookup had no answer within its time.
 * - `error`: Clerk failed or couldn't be reached; `status` is Clerk's HTTP
 *   status, or 0 without one.
 * - `limited`: Clerk limited lookups for longer than the request can wait.
 */
export type Refusal =
  | { reason: "late"; ageMs: number; lookupMs: number; requestMs: number }
  | { reason: "timeout"; lookupMs: number }
  | { reason: "error"; lookupMs: number; status: number }
  | {
      reason: "limited";
      attempts: number;
      waitedMs: number;
      retryAfterMs: number;
    };

/** A lookup that had no answer in time. */
class LookupTimedOut extends Error {}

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
  /** Told why each refused lookup or request was refused. */
  onRefused?: (refusal: Refusal) => void;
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
  // Elapsed time that clock corrections don't change.
  now = () => performance.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  activeForMs: activeFor = activeForMs,
  endedKept = 1000,
  retryWithinMs = 3000,
  attempts = 3,
  lookupTimeoutMs = 5000,
  onRefused = () => {},
}: Options) {
  /** Active sessions, with their account and when Clerk was asked. */
  const active = new Map<string, { userId: string; sentAt: number }>();
  /** Ended sessions, oldest first. */
  const ended = new Set<string>();
  /** Lookups Clerk hasn't answered yet, with when they started. */
  const asking = new Map<
    string,
    { reply: Promise<Reply>; startedAt: number }
  >();
  /** Until when Clerk asked Fitness not to send lookups. */
  let limitedUntil = 0;
  const fresh = (sentAt: number) => now() - sentAt < activeFor;
  const ms = (value: number) => Math.round(value);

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

  /** Keeps a reply, unless a newer or ended answer is already kept. */
  function keep(sessionId: string, { found, sentAt }: Reply) {
    if (!found || finished.has(found.status)) return end(sessionId);
    if (found.status !== "active" || ended.has(sessionId)) return;
    const kept = active.get(sessionId);
    if (kept && kept.sentAt >= sentAt) return;
    // Lapsed answers go, so the map holds only recent sessions.
    for (const [id, answer] of active)
      if (!fresh(answer.sentAt)) active.delete(id);
    if (fresh(sentAt)) active.set(sessionId, { userId: found.userId, sentAt });
  }

  async function once(sessionId: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        lookup(sessionId),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new LookupTimedOut()),
            lookupTimeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Clerk's answer about `sessionId`, with when the lookup that got it was
   * sent. Waits out a rate limit within `retryWithinMs`; anything else
   * Clerk can't answer throws `SessionUnconfirmed`.
   */
  async function ask(sessionId: string): Promise<Reply> {
    const started = now();
    for (let attempt = 0; ; attempt++) {
      // Another request can lengthen the wait while this one sleeps.
      while (limitedUntil > now()) {
        if (limitedUntil - started > retryWithinMs) {
          onRefused({
            reason: "limited",
            attempts: attempt,
            waitedMs: ms(now() - started),
            retryAfterMs: ms(limitedUntil - now()),
          });
          throw new SessionUnconfirmed();
        }
        await wait(limitedUntil - now());
      }
      const sentAt = now();
      try {
        const found = await once(sessionId);
        return { found, sentAt, receivedAt: now() };
      } catch (error) {
        if (
          isClerkAPIResponseError(error) &&
          error.status === 404 &&
          error.errors.some((e) => e.code === "resource_not_found")
        )
          return { found: null, sentAt, receivedAt: now() };
        if (!isClerkAPIResponseError(error) || error.status !== 429) {
          const lookupMs = ms(now() - sentAt);
          onRefused(
            error instanceof LookupTimedOut
              ? { reason: "timeout", lookupMs }
              : {
                  reason: "error",
                  lookupMs,
                  status: isClerkAPIResponseError(error) ? error.status : 0,
                },
          );
          throw new SessionUnconfirmed({ cause: error });
        }
        // Clerk names the wait in seconds. Without it, wait a little longer
        // each time.
        const delay = Math.max(
          minimumWaitMs,
          error.retryAfter !== undefined
            ? error.retryAfter * 1000
            : minimumWaitMs * 2 ** attempt,
        );
        limitedUntil = Math.max(limitedUntil, now() + delay);
        if (attempt + 1 >= attempts) {
          onRefused({
            reason: "limited",
            attempts: attempt + 1,
            waitedMs: ms(now() - started),
            retryAfterMs: ms(limitedUntil - now()),
          });
          throw new SessionUnconfirmed({ cause: error });
        }
      }
    }
  }

  /** A lookup of `sessionId`, shared while it's recent. */
  function lookUp(sessionId: string) {
    const running = asking.get(sessionId);
    if (running && fresh(running.startedAt)) return running.reply;
    const reply = ask(sessionId).then((answer) => {
      keep(sessionId, answer);
      return answer;
    });
    const entry = { reply, startedAt: now() };
    asking.set(sessionId, entry);
    // The shared lookup's failure reaches each caller through `reply`.
    reply
      .finally(() => {
        if (asking.get(sessionId) === entry) asking.delete(sessionId);
      })
      .catch(() => undefined);
    return reply;
  }

  /**
   * Whether `sessionId` is an active session of `userId`. Throws
   * `SessionUnconfirmed` when Clerk can't answer in time.
   */
  return async function sessionActive(sessionId: string, userId: string) {
    if (ended.has(sessionId)) return false;
    const kept = active.get(sessionId);
    if (kept && fresh(kept.sentAt)) return kept.userId === userId;
    const begun = now();
    const { found, sentAt, receivedAt } = await lookUp(sessionId);
    if (ended.has(sessionId) || found?.status !== "active") return false;
    // An answer that took too long to arrive may be out of date.
    if (!fresh(sentAt)) {
      onRefused({
        reason: "late",
        ageMs: ms(now() - sentAt),
        lookupMs: ms(receivedAt - sentAt),
        requestMs: ms(now() - begun),
      });
      throw new SessionUnconfirmed();
    }
    return found.userId === userId;
  };
}

const sessionActive = sessionCheck({
  lookup: async (sessionId) => {
    const session = await clerkClient().sessions.getSession(sessionId);
    return { status: session.status, userId: session.userId };
  },
  onRefused: (refusal) => logRefusal("session", refusal),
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
