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
function setCaptured(value: string | null) {
  captured = value;
  for (const listener of listeners) listener();
}

/** Where the head script leaves a fragment that held a ticket. */
export const stashKey = "__fitnessSignInHandoff";

/**
 * Runs first in the page's head, before any other script: moves a fragment
 * that holds a ticket out of the address and into `stashKey`, which
 * `captureSignInTicket` reads and removes. It is fixed text that names
 * `signInTicketParam` and `stashKey` itself; tests keep the names in step.
 */
export const stripSignInTicketScript =
  '(function(){try{var h=location.hash;if(!/[#&]fitness_ticket=/.test(h))return;history.replaceState(history.state,"",location.pathname+location.search);Object.defineProperty(window,"__fitnessSignInHandoff",{value:h,configurable:true})}catch(e){}})();';

/**
 * Takes a sign-in ticket the head script set aside, or one still in the
 * address, and puts the rest of the fragment back. Runs once in the
 * browser, before the router starts.
 */
export function captureSignInTicket(page: {
  location: { hash: string; pathname: string; search: string };
  history: {
    state: unknown;
    replaceState(state: unknown, unused: string, url: string): void;
  };
}) {
  const stashed: unknown = Reflect.get(page, stashKey);
  Reflect.deleteProperty(page, stashKey);
  const source = typeof stashed === "string" ? stashed : page.location.hash;
  const { ticket, hash } = takeSignInTicket(source);
  if (hash === source) return;
  page.history.replaceState(
    page.history.state,
    "",
    page.location.pathname + page.location.search + hash,
  );
  setCaptured(ticket);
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
  readonly createdSessionId: string | null;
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
  signedIn(): readonly { id: string }[];
  /** Ends one session and leaves the others signed in. */
  end(sessionId: string): Promise<unknown>;
};

/** How long the page waits for Clerk before it shows its usual sign-in. */
let redeemWaitMs = 15_000;
/** Changes how long the page waits for Clerk, for tests. */
export function setRedeemWaitForTests(ms = 15_000) {
  redeemWaitMs = ms;
}

/**
 * Signs in with `ticket`, only while no account is signed in in this
 * browser: a ticket never replaces or adds to a signed-in account. The
 * browser is checked again once Clerk accepts the ticket and once its
 * session is active, so an account that signed in meanwhile, in another
 * tab, stays and the ticket's session ends. Once `stopped` aborts, because
 * the page stopped waiting, the ticket's session never stays: it ends
 * whenever Clerk answers. Clerk refusing the ticket reads as `expired`. An
 * account that needs its second factor reads as `verify`, and the
 * unfinished sign-in is cleared so the page's own sign-in starts afresh.
 * Anything else that stops the sign-in reads as `unavailable`.
 */
export async function redeemSignInTicket(
  ticket: string,
  browser: BrowserSessions,
  signIn: TicketSignIn,
  stopped: AbortSignal,
): Promise<HandoffOutcome> {
  if (browser.active() !== null || browser.signedIn().length > 0)
    return "skipped";
  /** Whether a session other than `own` is signed in. */
  const others = (own: string) =>
    browser.signedIn().some((session) => session.id !== own);
  /** Ends the ticket's session, reporting whether it is gone. */
  const withdraw = async (own: string) => {
    await browser.end(own).catch(() => undefined);
    await signIn.reset().catch(() => undefined);
    return !browser.signedIn().some((session) => session.id === own);
  };
  try {
    const attempt = await signIn.ticket({ ticket });
    if (attempt.error)
      return refused(attempt.error) ? "expired" : "unavailable";
    const own = signIn.createdSessionId;
    if (signIn.status !== "complete" || own === null) {
      const second = signIn.status === "needs_second_factor";
      await signIn.reset();
      return second ? "verify" : "unavailable";
    }
    if (stopped.aborted) {
      await withdraw(own);
      return "unavailable";
    }
    // The ticket's session isn't active yet, so any active account is
    // another one.
    if (browser.active() !== null || others(own))
      return (await withdraw(own)) ? "skipped" : "unavailable";
    const done = await signIn.finalize();
    if (done.error) return "unavailable";
    // Activating the session refreshes Clerk's view of this browser, which
    // shows any account another tab signed in meanwhile.
    if (stopped.aborted) {
      await withdraw(own);
      return "unavailable";
    }
    if (others(own)) return (await withdraw(own)) ? "skipped" : "unavailable";
    return "signedIn";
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
    if (check !== "confirmed") return;
    // One attempt per ticket: it leaves the store before Clerk sees it.
    setCaptured(null);
    setRedeeming(true);
    const browser: BrowserSessions = {
      active: () => clerk.user?.id ?? null,
      signedIn: () => clerk.client?.signedInSessions ?? [],
      // Ending the active session reloads the page, which then shows
      // whichever account is still signed in.
      end: (sessionId) =>
        clerk.signOut({ sessionId, redirectUrl: path + search }),
    };
    // A stalled request shows the page's own sign-in, and the ticket's
    // session, if Clerk ever answers, ends.
    const stop = new AbortController();
    const timer = setTimeout(() => {
      stop.abort();
      finish("unavailable");
    }, redeemWaitMs);
    function finish(outcome: HandoffOutcome) {
      clearTimeout(timer);
      setRedeeming(false);
      if (outcome !== "signedIn" && outcome !== "skipped") setFailure(outcome);
    }
    void redeemSignInTicket(ticket, browser, signIn, stop.signal).then(
      (outcome) => {
        if (!stop.signal.aborted) finish(outcome);
      },
    );
  }, [ticket, opened, check, clerk, signIn, path, search]);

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
