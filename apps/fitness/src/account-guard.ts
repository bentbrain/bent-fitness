import {
  accountServicesUnavailableMessage,
  madeInHeader,
  unavailableRetryStarts,
  unavailableRetryWait,
} from "@bent/fitness-contracts";

/**
 * Keeps a page that shows one account from receiving or handing out that
 * account's data once another account signs in from another tab.
 *
 * The page names the account it shows with each request, and each answer
 * names the account the server answered for. The first answer for another
 * account, or account data that names none, locks the page until it
 * reloads: the account's views close, which drops the account's data held
 * in memory, and requests still running stop. Changes queued on this device
 * stay stored for their account and aren't sent.
 *
 * The server refuses a request while nobody is signed in, which also
 * happens for a moment while Clerk starts or refreshes its session. That
 * refusal fails the request without locking the page. It holds no account
 * data, and the request can run again once the account is signed in:
 * changes stay queued on this device until then. The refusal also asks
 * Clerk in this tab to check its session again, so a session that has
 * ended signs the page out: see `checkSignIn`.
 */

/** What a locked page says. */
export const accountSwitchedMessage =
  "You're signed in as a different account in another tab. Reload to continue.";
/** The response header that names the account an API route answered for. */
export const accountHeader = "X-Fitness-Account";

let shown: string | null = null;
let locked = false;
let stop = new AbortController();
const listeners = new Set<() => void>();

/** Marks `owner` as the account this page shows, until the returned call. */
export function showAccount(owner: string) {
  shown = owner;
  return () => {
    if (shown === owner) shown = null;
  };
}
/**
 * Marks `owner` as the account this page shows, and asks the server to
 * confirm it with `confirm` each time the tab comes back into view, until
 * the returned call. A confirmation the server answers for another account
 * locks the page, as any answer does.
 */
export function watchAccount(
  owner: string,
  confirm: (owner: string) => Promise<unknown>,
  view: Pick<
    Document,
    "visibilityState" | "addEventListener" | "removeEventListener"
  >,
) {
  const leave = showAccount(owner);
  const check = () => {
    if (view.visibilityState === "visible")
      void confirm(owner).catch(() => undefined);
  };
  view.addEventListener("visibilitychange", check);
  return () => {
    view.removeEventListener("visibilitychange", check);
    leave();
  };
}
/** The account this page shows, or null while it shows none. */
export function accountShown() {
  return shown;
}
export function accountLocked() {
  return locked;
}
export function subscribeAccountLock(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Locks the page until it reloads, and stops its running requests. */
function lockAccount() {
  if (locked) return;
  locked = true;
  shown = null;
  stop.abort();
  stop = new AbortController();
  for (const listener of listeners) listener();
}
/**
 * A signal that stops when either one does. It doesn't need
 * `AbortSignal.any`, which some supported browsers lack.
 */
export function linkSignals(
  first: AbortSignal | null | undefined,
  second: AbortSignal,
) {
  if (!first) return { signal: second, release: () => {} };
  const either = new AbortController();
  const abort = () => either.abort();
  if (first.aborted || second.aborted) either.abort();
  else {
    first.addEventListener("abort", abort, { once: true });
    second.addEventListener("abort", abort, { once: true });
  }
  return {
    signal: either.signal,
    release: () => {
      first.removeEventListener("abort", abort);
      second.removeEventListener("abort", abort);
    },
  };
}
/**
 * Runs `run` with a signal that stops when the page locks, as well as when
 * `signal` does. Everything `run` sends or reads stops with it, including a
 * download still arriving.
 */
export async function untilLocked<T>(
  signal: AbortSignal | null | undefined,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const { signal: stopping, release } = linkSignals(signal, stop.signal);
  try {
    return await run(stopping);
  } finally {
    release();
  }
}
/** Closes a reply the page won't read. */
export function discard(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}
/** Thrown for a request that may not send or an answer that may not show. */
export class AccountSwitched extends Error {
  constructor() {
    super(accountSwitchedMessage);
  }
}
/**
 * A request that never got an answer from Fitness, as when the device is
 * offline. It stays a `TypeError`, like the failed fetch it stands for.
 */
export class Unreachable extends TypeError {}
/** What a request refused while nobody is signed in fails with. */
export const signedOutMessage =
  "Fitness couldn't confirm you're signed in. Changes stay on this device. Try again, or sign in again if this keeps happening.";
/** Thrown for a request the server refused because nobody is signed in. */
export class SignedOut extends Error {
  constructor(message = signedOutMessage) {
    super(message);
  }
}
/**
 * Thrown for a request the server refused for nobody because it couldn't
 * confirm the account for a moment, as while Clerk limits Fitness's
 * requests.
 */
export class ServicesUnavailable extends SignedOut {
  constructor() {
    super(accountServicesUnavailableMessage);
  }
}
let signInCheck: (() => Promise<unknown>) | null = null;
let checking: Promise<void> | null = null;
/**
 * Sets how the page asks Clerk to check its session again, until the
 * returned call: see `checkSignIn`.
 */
export function checkSignInWith(check: () => Promise<unknown>) {
  signInCheck = check;
  return () => {
    if (signInCheck === check) signInCheck = null;
  };
}
/**
 * Asks Clerk in this tab to check its session again, as after the server
 * refused a request because nobody is signed in. Clerk signs the page out
 * when the session has ended. Refusals that arrive while a check runs share
 * it. Settles once the check has finished, whatever it found.
 */
export function checkSignIn(): Promise<void> {
  const check = signInCheck;
  if (!check) return Promise.resolve();
  checking ??= check()
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      checking = null;
    });
  return checking;
}
/** How long to wait before sending a refused request again. */
const refusedRetryMs = 1000;
/** Waits for `waiting`, or until `signal` aborts. */
function unlessAborted(waiting: Promise<unknown>, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      signal.removeEventListener("abort", done);
      resolve();
    };
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", done, { once: true });
    void waiting.then(done, done);
  });
}
type Resend = {
  /**
   * Whether a refusal because account services are unavailable runs again
   * for as long as `unavailableRetryWait` allows, as for an account's first
   * load.
   */
  whileUnavailable?: boolean;
  /** How long to wait before running a refused request once more. */
  retryMs?: number;
  /** Elapsed time, for `unavailableRetryWait`. */
  now?: () => number;
  /** Waits `ms` before a refused request runs again. */
  pause?: (ms: number) => Promise<void>;
};
/**
 * Runs `send`. When the server refuses it for nobody, waits for Clerk's
 * check of the session, then runs `send` once more after a short wait while
 * Clerk still reports the session `session` named before sending, as when
 * Fitness couldn't confirm the session for a moment. With
 * `whileUnavailable`, a refusal because account services are unavailable
 * runs again after each one, with the waits `unavailableRetryWait` sets. A
 * session that has ended signs the page out instead, and the refusal
 * stands. Once `signal` aborts, the refusal stands at once, even while
 * Clerk is still checking.
 */
export async function sendAfterSignInCheck<T>(
  send: () => Promise<T>,
  session: () => string | null,
  signal: AbortSignal,
  {
    whileUnavailable = false,
    retryMs = refusedRetryMs,
    // Elapsed time that clock corrections don't change.
    now = () => performance.now(),
    pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: Resend = {},
): Promise<T> {
  const before = session();
  const started = now();
  let resent = false;
  for (let runs = 1; ; runs++) {
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof SignedOut) || before === null) throw error;
      const unavailable =
        whileUnavailable && error instanceof ServicesUnavailable;
      // A refusal too late for another run stands without waiting for Clerk.
      if (
        unavailable
          ? unavailableRetryWait(runs, now() - started) === null
          : resent
      )
        throw error;
      if (!unavailable) resent = true;
      await unlessAborted(checkSignIn(), signal);
      if (signal.aborted || session() !== before) throw error;
      // Clerk's check can run long, so the wait is set again once it's done.
      const wait = unavailable
        ? unavailableRetryWait(runs, now() - started)
        : retryMs;
      if (wait === null) throw error;
      await unlessAborted(pause(wait), signal);
      if (signal.aborted || session() !== before) throw error;
      // The wait can run long too.
      if (unavailable && !unavailableRetryStarts(now() - started)) throw error;
    }
  }
}
/** Refuses a request made for `expected` once the page no longer shows it. */
export function checkBeforeSending(expected: string) {
  if (locked || shown !== expected) throw new AccountSwitched();
}
/**
 * Checks an answer to a request the page made for `expected`. An answer for
 * another account, or account data that names none (`null`), locks the
 * page. A refusal for nobody (`""`) fails the request without locking,
 * as `ServicesUnavailable` when the server says account services are
 * `unavailable` for a moment, and otherwise as `SignedOut`. An answer that
 * arrives after the page moved on to another account in this tab is
 * dropped. A refusal for nobody asks Clerk to check its session again: see
 * `checkSignIn`.
 */
export function checkAnswer(
  expected: string,
  answeredFor: string | null,
  unavailable = false,
) {
  if (locked || shown !== expected) throw new AccountSwitched();
  if (answeredFor === expected) return;
  if (answeredFor === "") {
    void checkSignIn();
    throw unavailable ? new ServicesUnavailable() : new SignedOut();
  }
  lockAccount();
  throw new AccountSwitched();
}
/**
 * Checks, on the server, that a confirmation about `owner` came from a page
 * that names `owner`. The function middleware has already matched the
 * account a page names with the one signed in, so a page that names none,
 * or another, can't confirm `owner`.
 */
export function checkConfirmation(
  pageAccount: string | null | undefined,
  owner: string,
) {
  if (pageAccount !== owner) throw new AccountSwitched();
}
/**
 * The server's refusal of a server function call made for another account
 * than the one signed in. Only a refusal carries `accountHeader`, naming the
 * signed-in account or, empty, nobody; answers name theirs in the
 * middleware's context.
 */
export function refusedForAccount(response: Response) {
  return response.headers.has(accountHeader);
}
/**
 * Fetches an API route for the account the page shows, and reads the reply
 * with `read`. The request names the account, and the reply must name it
 * too. The request and the reading stop if the page locks.
 */
export async function fetchForAccount<T>(
  owner: string,
  input: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
) {
  const headers = new Headers(init.headers);
  headers.set(madeInHeader, owner);
  return untilLocked(init.signal, async (signal) => {
    checkBeforeSending(owner);
    const response = await fetch(input, { ...init, headers, signal });
    const answeredFor = response.headers.get(accountHeader);
    try {
      // A failure that names no account, such as a server error, holds no
      // account data: it fails like any other request.
      if (answeredFor === null && !response.ok)
        throw new Error(`Fitness answered ${response.status}.`);
      checkAnswer(owner, answeredFor);
    } catch (error) {
      discard(response);
      throw error;
    }
    const value = await read(response);
    // The page may have locked, or moved to another account, while the
    // reply arrived.
    checkAnswer(owner, answeredFor);
    return value;
  });
}
