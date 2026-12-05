import { madeInHeader } from "@bent/fitness-contracts";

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
 * happens for a moment while Clerk starts in a tab that just loaded. The
 * page sends such a request again a few times, and locks only if nobody is
 * signed in after that. Until then, the page sends nothing new and shows no
 * answer that arrives, so no download or export starts. An answer for
 * another account still locks the page at once.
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
/** Pauses for `ms`, or until `signal` stops. */
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stopped = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stopped);
      resolve();
    }, ms);
    if (signal.aborted) stopped();
    else signal.addEventListener("abort", stopped, { once: true });
  });
}
/** How long the page waits before each time it sends a request again. */
export const nobodyRetryDelays = [500, 1500, 3000];
/** Requests still checking whether anybody is signed in. */
let doubting = 0;
const settledWaiters = new Set<() => void>();
function doubtEnded() {
  doubting--;
  if (doubting > 0) return;
  for (const settle of settledWaiters) settle();
  settledWaiters.clear();
}
/** Waits until no request is checking whether anybody is signed in. */
function untilSettled(signal: AbortSignal) {
  if (doubting === 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const settle = () => {
      signal.removeEventListener("abort", stopped);
      resolve();
    };
    const stopped = () => {
      settledWaiters.delete(settle);
      reject(new DOMException("Aborted", "AbortError"));
    };
    settledWaiters.add(settle);
    if (signal.aborted) stopped();
    else signal.addEventListener("abort", stopped, { once: true });
  });
}
/**
 * Sends a request the page makes for `expected`, and sends it again after
 * a pause while the server answers that nobody is signed in. Each answer
 * that names nobody came from a refusal made before the request ran, so
 * sending it again is safe. While any request does this, other requests
 * wait to send.
 */
export async function sendForAccount(
  expected: string,
  signal: AbortSignal,
  send: (signal: AbortSignal) => Promise<Response>,
) {
  checkBeforeSending(expected);
  await untilSettled(signal);
  checkBeforeSending(expected);
  const first = await send(signal);
  if (first.headers.get(accountHeader) !== "") return first;
  doubting++;
  try {
    // The latest answer, or null when sending it again failed.
    let latest: Response | null = first;
    for (const delay of nobodyRetryDelays) {
      if (latest) discard(latest);
      await pause(delay, signal);
      checkBeforeSending(expected);
      try {
        latest = await send(signal);
      } catch (error) {
        if (signal.aborted) throw error;
        latest = null;
        continue;
      }
      if (latest.headers.get(accountHeader) !== "") break;
    }
    // The check ends with an answer for another account, with nobody still
    // signed in, or, after the server found nobody, with no answer at all.
    // Each locks the page before any request that waited goes on.
    const answeredFor = latest ? latest.headers.get(accountHeader) : "";
    if (answeredFor !== null && answeredFor !== expected) {
      if (latest) discard(latest);
      checkAnswer(expected, answeredFor || null);
    }
    if (!latest) throw new AccountSwitched();
    return latest;
  } finally {
    doubtEnded();
  }
}
/**
 * Waits until no request is checking whether anybody is signed in. It
 * fails if the page locks.
 */
export function identitySettled() {
  return untilLocked(null, untilSettled);
}
/**
 * Accepts an answer to a request made for `expected`. An answer for another
 * account locks the page at once. Any other answer waits while a request
 * checks whether anybody is signed in, and is then checked again.
 */
export async function acceptAnswer(
  expected: string,
  answeredFor: string | null,
  signal: AbortSignal,
) {
  checkAnswer(expected, answeredFor);
  await untilSettled(signal);
  checkAnswer(expected, answeredFor);
}
/** Thrown for a request that may not send or an answer that may not show. */
export class AccountSwitched extends Error {
  constructor() {
    super(accountSwitchedMessage);
  }
}
/** Refuses a request made for `expected` once the page no longer shows it. */
export function checkBeforeSending(expected: string) {
  if (locked || shown !== expected) throw new AccountSwitched();
}
/**
 * Checks an answer to a request the page made for `expected`. An answer for
 * another account, or for none, locks the page. An answer that arrives
 * after the page moved on to another account in this tab is dropped.
 */
export function checkAnswer(expected: string, answeredFor: string | null) {
  if (locked || shown !== expected) throw new AccountSwitched();
  if (answeredFor !== expected) {
    lockAccount();
    throw new AccountSwitched();
  }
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
    const response = await sendForAccount(owner, signal, (stopping) =>
      fetch(input, { ...init, headers, signal: stopping }),
    );
    const answeredFor = response.headers.get(accountHeader);
    try {
      // A failure that names no account, such as a server error, holds no
      // account data: it fails like any other request.
      if (answeredFor === null && !response.ok)
        throw new Error(`Fitness answered ${response.status}.`);
      await acceptAnswer(owner, answeredFor || null, signal);
    } catch (error) {
      discard(response);
      throw error;
    }
    const value = await read(response);
    // The reply may finish arriving while a request checks whether anybody
    // is signed in: it waits for that, and for the page to still show its
    // account.
    await acceptAnswer(owner, answeredFor || null, signal);
    return value;
  });
}
