import { isSignInHandoffPath, withSignInTicket } from "@bent/fitness-contracts/sign-in-handoff";
import type { SignInHandoffPath } from "@bent/fitness-contracts/sign-in-handoff";

/** How long the app waits for a ticket before it opens the page without one. */
const ticketWaitMs = 4000;

export type SignedInPageDeps = {
  /** The account signed in now and its sign-in generation, or null. */
  signedIn(): { owner: string; generation: number } | null;
  /** Whether the sign-in from `generation` is still the current one. */
  current(generation: number): boolean;
  /** A new single-use ticket for the signed-in account, under `generation`. */
  requestTicket(target: SignInHandoffPath, generation: number): Promise<{ ticket: string }>;
  waitMs?: number;
  /** A clock that never goes backwards, in milliseconds. */
  now?: () => number;
};

/**
 * The address to open for `url`, a Fitness page that names `owner`. While
 * `owner` is signed in, the app asks Fitness for a new ticket right now and
 * puts it in the fragment, so the page opens signed in. Tickets are never
 * kept: each page asks for its own. When no ticket comes in time, or the
 * sign-in changed meanwhile, the page opens as it is and asks to sign in. A
 * ticket counts as in time only if it arrives before the wait runs out,
 * even when the timer has yet to fire.
 */
export async function signedInPage(url: URL, owner: string, deps: SignedInPageDeps): Promise<string> {
  const target = url.pathname;
  const account = deps.signedIn();
  if (!isSignInHandoffPath(target) || !account || account.owner !== owner) return url.href;
  const now = deps.now ?? (() => performance.now());
  const waitMs = deps.waitMs ?? ticketWaitMs;
  const deadline = now() + waitMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { ticket } = await Promise.race([
      deps.requestTicket(target, account.generation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timed out")), waitMs);
      }),
    ]);
    if (now() >= deadline) return url.href;
    const still = deps.signedIn();
    if (!deps.current(account.generation) || still?.owner !== owner) return url.href;
    return withSignInTicket(url, ticket).href;
  } catch {
    return url.href;
  } finally {
    clearTimeout(timer);
  }
}
