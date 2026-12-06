import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useClerk, useSignIn } from "@clerk/tanstack-react-start";
import { is4xxError, is429Error } from "@clerk/shared/error";
import {
  isSignInHandoffPath,
  signInHandoffCopy,
  takeSignInTicket,
} from "@bent/fitness-contracts/sign-in-handoff";
import type { SignInHandoffFailure } from "@bent/fitness-contracts/sign-in-handoff";
import { useSessionCheck } from "./components/session-check";
import { Alert, AlertDescription } from "./components/ui/alert";
import { PublicPage, PublicText } from "./components/ui/public-page";

/**
 * The sign-in ticket the iPhone app put in this page's fragment, until the
 * page uses it or sets it aside.
 */
let captured: string | null = null;
const listeners = new Set<() => void>();
/**
 * How long the page waits, from receiving a ticket, for Clerk to load and
 * sign in before it shows its usual sign-in.
 */
let redeemWaitMs = 15_000;
/**
 * The page's clock for the wait, in milliseconds since it started loading.
 * It never goes backwards, unlike the time of day, and the head script
 * reads the same one.
 */
const now = () => performance.now();
/** When, on `now`'s clock, the page stops waiting for the captured ticket. */
let deadline = 0;
/** Keeps `value`, received at `receivedAt`, or forgets the ticket. */
function setCaptured(value: string | null, receivedAt = now()) {
  captured = value;
  if (value !== null) deadline = receivedAt + redeemWaitMs;
  for (const listener of listeners) listener();
}
/** Changes how long the page waits for Clerk, for tests. */
export function setRedeemWaitForTests(ms = 15_000) {
  redeemWaitMs = ms;
}

/** Where the head script leaves a fragment that held a ticket. */
export const stashKey = "__fitnessSignInHandoff";

/**
 * Runs first in the page's head, before any other script: moves a fragment
 * that holds a ticket out of the address and into `stashKey` as
 * `{hash, at}`, with the time the page received it, which
 * `captureSignInTicket` reads and removes. It is fixed text that names
 * `signInTicketParam` and `stashKey` itself; tests keep the names in step.
 */
export const stripSignInTicketScript =
  '(function(){try{var h=location.hash;if(!/[#&]fitness_ticket=/.test(h))return;history.replaceState(history.state,"",location.pathname+location.search);Object.defineProperty(window,"__fitnessSignInHandoff",{value:{hash:h,at:performance.now()},configurable:true})}catch(e){}})();';

/** What the head script set aside, if it set aside a fragment. */
function stashed(page: object) {
  const value: unknown = Reflect.get(page, stashKey);
  Reflect.deleteProperty(page, stashKey);
  if (typeof value !== "object" || value === null) return null;
  const hash: unknown = Reflect.get(value, "hash");
  const at: unknown = Reflect.get(value, "at");
  if (
    typeof hash !== "string" ||
    typeof at !== "number" ||
    !Number.isFinite(at)
  )
    return null;
  // The wait never starts later than now.
  return { hash, at: Math.min(at, now()) };
}

/**
 * Takes a sign-in ticket the head script set aside, or one still in the
 * address, and puts the rest of the fragment back. Keeps the ticket only on
 * a page the app opens signed in; on any other page it is discarded. The
 * page's wait starts when the head script received the ticket. Runs once in
 * the browser, before the router starts.
 */
export function captureSignInTicket(page: {
  location: { hash: string; pathname: string; search: string };
  history: {
    state: unknown;
    replaceState(state: unknown, unused: string, url: string): void;
  };
}) {
  const set = stashed(page);
  const source = set?.hash ?? page.location.hash;
  const { ticket, hash } = takeSignInTicket(source);
  if (hash === source) return;
  const { pathname, search } = page.location;
  page.history.replaceState(page.history.state, "", pathname + search + hash);
  setCaptured(handoffPage(pathname, search) ? ticket : null, set?.at);
}

/** Forgets any captured ticket, for tests. */
export function forgetSignInTicketForTests() {
  setCaptured(null);
}

/** What signing in with a ticket came to. */
export type HandoffOutcome = "signedIn" | "skipped" | SignInHandoffFailure;

/** The parts of Clerk's sign-in that redeem a ticket. */
export type TicketSignIn = {
  ticket(params: { ticket: string }): Promise<{ error: unknown }>;
  readonly status: string | null;
  finalize(): Promise<{ error: unknown }>;
  reset(): Promise<{ error: unknown }>;
};

/** A refusal of the ticket itself: expired, used or revoked. */
function refused(error: unknown) {
  return is4xxError(error) && !is429Error(error);
}

/** The sessions signed in in this browser, read live from Clerk. */
export type BrowserSessions = {
  /** The active account, or null. */
  active(): string | null;
  /** Every signed-in session, active or not. */
  signedIn(): readonly unknown[];
};

/**
 * Signs in with `ticket`, only while no account is signed in in this
 * browser: a ticket never replaces or adds to a signed-in account. When
 * Clerk answers the ticket only once `expired` holds, when the page has
 * stopped waiting and shows its own sign-in, the answer is ignored: the
 * ticket's session isn't made active and the page's sign-in is left alone.
 * `expired` is checked when the answer arrives, so a timer that fires late
 * can't let it through. Clerk refusing the ticket reads as `expired`. An account that needs its second factor
 * reads as `verify`, and the unfinished sign-in is cleared so the page's
 * own sign-in starts afresh. Anything else that stops the sign-in reads as
 * `unavailable`.
 */
export async function redeemSignInTicket(
  ticket: string,
  browser: BrowserSessions,
  signIn: TicketSignIn,
  expired: () => boolean,
): Promise<HandoffOutcome> {
  if (browser.active() !== null || browser.signedIn().length > 0)
    return "skipped";
  try {
    const attempt = await signIn.ticket({ ticket });
    // Right before the sign-in is made active or reset.
    if (expired()) return "unavailable";
    if (attempt.error)
      return refused(attempt.error) ? "expired" : "unavailable";
    if (signIn.status !== "complete") {
      const second = signIn.status === "needs_second_factor";
      await signIn.reset();
      return second ? "verify" : "unavailable";
    }
    const done = await signIn.finalize();
    return done.error ? "unavailable" : "signedIn";
  } catch (error) {
    return refused(error) ? "expired" : "unavailable";
  }
}

/**
 * Whether the page at `path` with query `search` is one the app opens
 * signed in: an allowed page that names its account.
 */
export function handoffPage(path: string, search: string) {
  const owner = new URLSearchParams(search).get("owner");
  return (
    isSignInHandoffPath(path.replace(/(.)\/+$/, "$1")) &&
    owner !== null &&
    owner.startsWith("user_")
  );
}

/**
 * Signs in with the ticket the app sent before the page shows. Until the
 * browser has checked for a ticket, a page the app opens shows a status
 * instead of its sign-in screen. A ticket on any other page, or one that
 * arrives while an account is signed in, is set aside unused, so the page's
 * own account check, such as the account switch screen, decides what shows.
 * When the ticket fails, the page shows its usual sign-in with the reason.
 */
export function SignInHandoff({
  path,
  search,
  children,
}: {
  /** The page's path and query, as the router has them. */
  path: string;
  search: string;
  children: ReactNode;
}) {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const check = useSessionCheck();
  const opened = handoffPage(path, search);
  // The server can't see the fragment, so it renders "unknown".
  const ticket = useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => captured,
    () => "unknown" as const,
  );
  const [redeeming, setRedeeming] = useState(false);
  const [failure, setFailure] = useState<SignInHandoffFailure | null>(null);

  useEffect(() => {
    if (ticket === null || ticket === "unknown") return;
    if (!opened) return setCaptured(null);
    // The page says itself that Clerk couldn't load.
    if (check === "failed") return setCaptured(null);
    // One wait covers Clerk loading and signing in. When it runs out, the
    // ticket is set aside and the page shows its usual sign-in.
    const until = deadline;
    const left = until - now();
    const giveUp = () => {
      setCaptured(null);
      setFailure("unavailable");
    };
    if (left <= 0) return giveUp();
    if (check !== "confirmed") {
      const waiting = setTimeout(giveUp, left);
      return () => clearTimeout(waiting);
    }
    // One attempt per ticket: it leaves the store before Clerk sees it.
    setCaptured(null);
    setRedeeming(true);
    const browser: BrowserSessions = {
      active: () => clerk.user?.id ?? null,
      signedIn: () => clerk.client?.signedInSessions ?? [],
    };
    // A stalled request shows the page's own sign-in once the wait runs
    // out; redemption then ignores Clerk's late answer.
    let settled = false;
    const timer = setTimeout(() => finish("unavailable"), left);
    function finish(outcome: HandoffOutcome) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setRedeeming(false);
      if (outcome !== "signedIn" && outcome !== "skipped") setFailure(outcome);
    }
    // The wait is over once the page shows its fallback or the clock says
    // so, whichever comes first.
    const expired = () => settled || now() >= until;
    void redeemSignInTicket(ticket, browser, signIn, expired).then(finish);
  }, [ticket, opened, check, clerk, signIn]);

  if (opened && (ticket !== null || redeeming))
    return (
      <PublicPage>
        <PublicText role="status">
          {ticket === "unknown"
            ? signInHandoffCopy.checking
            : signInHandoffCopy.signingIn}
        </PublicText>
      </PublicPage>
    );
  return (
    <>
      {failure && (
        <div className="mx-auto max-w-[720px] px-gutter pt-4">
          <Alert variant="missed" role="alert">
            <AlertDescription>
              <p>{signInHandoffCopy[failure]}</p>
            </AlertDescription>
          </Alert>
        </div>
      )}
      {children}
    </>
  );
}
