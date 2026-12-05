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
 * happens for a moment while Clerk starts in a tab that just loaded. Such
 * an answer starts the page's own check of which account is signed in: it
 * asks the server a few times, and ends only when the server names the
 * account the page shows, or by locking the page. While it runs, the page
 * sends nothing, shows no answer that arrives and hides the account's
 * views, so no download or export starts. An answer for another account
 * still locks the page at once.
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
  if (checkingFor !== owner) endCheck();
  shown = owner;
  return () => {
    if (shown !== owner) return;
    shown = null;
    endCheck();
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
/** How long the page waits before each time it asks which account is signed in. */
export const nobodyRetryDelays = [500, 1500, 3000];
/** Where the page asks which account is signed in: see routes/api.account. */
export const accountCheckPath = "/api/account";
/** How long the page waits for each answer to that question. */
export const accountCheckTimeout = { ms: 5000 };
/** The running check of which account is signed in, or null. */
let checking: Promise<void> | null = null;
/** The account the running check is for, and what ends it early. */
let checkingFor: string | null = null;
let checkEnd = new AbortController();
const checkListeners = new Set<() => void>();
/**
 * Ends the running check without locking, because the account it was for
 * left this tab. Requests waiting on it go on, and those made for that
 * account are refused because the page no longer shows it.
 */
function endCheck() {
  if (!checking) return;
  checkEnd.abort();
  checking = null;
  checkingFor = null;
  for (const listener of checkListeners) listener();
}
/** Whether the page is checking which account is signed in. */
export function accountChecking() {
  return checking !== null;
}
export function subscribeAccountCheck(listener: () => void) {
  checkListeners.add(listener);
  return () => void checkListeners.delete(listener);
}
/**
 * Asks the server which account is signed in: its id, "" for nobody, or
 * null when there's no answer in time.
 */
async function signedInAccount(signal: AbortSignal) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), accountCheckTimeout.ms);
  const { signal: asking, release } = linkSignals(signal, deadline.signal);
  try {
    const response = await fetch(accountCheckPath, {
      cache: "no-store",
      signal: asking,
    });
    discard(response);
    return response.ok ? response.headers.get(accountHeader) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    release();
  }
}
/**
 * Starts checking whether `account`, the account this page shows, is still
 * the one signed in, unless a check is running. The check belongs to the
 * page, not to the request that started it, so stopping that request
 * doesn't stop it. It asks after each pause in `nobodyRetryDelays`, and
 * ends when the server names `account`. It also ends, without locking, as
 * soon as this tab stops showing `account`: the next account's requests
 * start their own check if they need one. An answer for another account
 * locks the page at once, and nobody, no answer or a failure at the last
 * ask locks it too.
 */
function startCheck(account: string) {
  if (checking || locked || shown !== account) return;
  const ending = new AbortController();
  checkEnd = ending;
  checkingFor = account;
  const { signal: stopping, release } = linkSignals(ending.signal, stop.signal);
  checking = (async () => {
    try {
      for (const delay of nobodyRetryDelays) {
        await pause(delay, stopping);
        if (shown !== account) return;
        const answer = await signedInAccount(stopping);
        if (shown !== account || answer === account) return;
        if (answer) return lockAccount();
      }
      lockAccount();
    } catch {
      // The page locked, or the account left this tab.
    } finally {
      release();
      // Unless endCheck ended it, or another check began since.
      if (checkEnd === ending && checking) {
        checking = null;
        checkingFor = null;
        for (const listener of checkListeners) listener();
      }
    }
  })();
  for (const listener of checkListeners) listener();
}
/** `work`, or a failure when `signal` stops first. */
function orStop<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const stopped = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal.aborted) return stopped();
    signal.addEventListener("abort", stopped, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", stopped));
  });
}
/**
 * Waits until no check of which account is signed in is running, however
 * many start meanwhile. It fails if the page locks, or `signal` stops.
 * A check can start again while the caller resumes, so callers test
 * `checking` once more in the moment they go on.
 */
async function untilChecked(signal: AbortSignal) {
  try {
    while (checking) await orStop(checking, signal);
  } catch (error) {
    // The check locked the page, which stopped the wait.
    if (locked) throw new AccountSwitched();
    throw error;
  }
  if (locked) throw new AccountSwitched();
}
/**
 * Sends a request the page makes for `expected`. An answer that names
 * nobody came from a refusal made before the request ran: it starts the
 * page's check, and once the check confirms the account, the request is
 * sent once more. Every send waits while a check runs.
 */
export async function sendForAccount(
  expected: string,
  signal: AbortSignal,
  send: (signal: AbortSignal) => Promise<Response>,
) {
  for (let again = false; ; again = true) {
    do await untilChecked(signal);
    while (checking);
    checkBeforeSending(expected);
    const response = await send(signal);
    if (again || response.headers.get(accountHeader) !== "") return response;
    discard(response);
    // A refusal for an account this tab no longer shows is dropped.
    checkBeforeSending(expected);
    startCheck(expected);
  }
}
/**
 * Waits until no check of which account is signed in is running. It fails
 * if the page locks.
 */
export function identitySettled() {
  return untilLocked(null, async (signal) => {
    do await untilChecked(signal);
    while (checking);
  });
}
/**
 * Accepts an answer to a request made for `expected`. An answer for another
 * account locks the page at once. Any other answer waits while the page
 * checks which account is signed in, and is then checked again.
 */
export async function acceptAnswer(
  expected: string,
  answeredFor: string | null,
  signal: AbortSignal,
) {
  checkAnswer(expected, answeredFor);
  do await untilChecked(signal);
  while (checking);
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
    // The reply may finish arriving while the page checks which account is
    // signed in: it waits for that, and for the page to still show its
    // account.
    await acceptAnswer(owner, answeredFor || null, signal);
    return value;
  });
}
