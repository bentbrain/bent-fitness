/**
 * Signing in on the website from the iPhone app. The signed-in app asks
 * Fitness for a one-time sign-in ticket for its own account, then opens one
 * of `signInHandoffPaths` with the ticket in the URL fragment. The website
 * takes the ticket out of the address before anything else reads it, and
 * signs in with it only while no account is signed in in that browser.
 */
import { z } from "zod";

/**
 * The website pages the app opens signed in. Each names its account in an
 * `owner` query parameter, so a browser signed in to another account shows
 * the account switch screen instead.
 */
export const signInHandoffPaths = [
  "/proposal",
  "/account",
  "/delete-account",
  "/setup-assistant",
] as const;
export type SignInHandoffPath = (typeof signInHandoffPaths)[number];

/** Whether `path`, without a trailing slash, is a page the app opens signed in. */
export function isSignInHandoffPath(path: string): path is SignInHandoffPath {
  return (signInHandoffPaths as readonly string[]).includes(path);
}

/** How long a ticket can be redeemed for, in seconds. */
export const signInTicketSeconds = 60;

/** `POST /api/app/sign-in-ticket`: the page the ticket opens. */
export const SignInTicketRequest = z
  .object({ target: z.enum(signInHandoffPaths) })
  .strict();
export type SignInTicketRequest = z.infer<typeof SignInTicketRequest>;

/**
 * A ticket as Clerk issues them: URL-safe characters only, so it reads back
 * from the fragment exactly as it was written.
 */
const ticketPattern = /^[A-Za-z0-9._~-]{16,4096}$/;

/** The reply: the ticket and when it stops working, in epoch milliseconds. */
export const SignInTicketReply = z.object({
  ticket: z.string().regex(ticketPattern),
  expiresAt: z.number().int().positive(),
});
export type SignInTicketReply = z.infer<typeof SignInTicketReply>;

/** The fragment parameter that carries the ticket. */
export const signInTicketParam = "fitness_ticket";

/**
 * `url` with `ticket` in its fragment. Browsers never send a fragment to
 * the server or in a `Referer` header.
 */
export function withSignInTicket(url: URL, ticket: string) {
  if (!ticketPattern.test(ticket)) return url;
  const next = new URL(url);
  next.hash = new URLSearchParams({ [signInTicketParam]: ticket }).toString();
  return next;
}

/**
 * The ticket in a page's fragment, and the fragment without it. A fragment
 * that holds no ticket, or an unusable one, gives `ticket: null`; the
 * ticket is still removed.
 */
export function takeSignInTicket(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (!params.has(signInTicketParam)) return { ticket: null, hash };
  const values = params.getAll(signInTicketParam);
  params.delete(signInTicketParam);
  const rest = params.toString();
  const value = values.length === 1 ? values[0] : undefined;
  return {
    ticket: value && ticketPattern.test(value) ? value : null,
    hash: rest ? `#${rest}` : "",
  };
}

/**
 * Why signing in with a ticket didn't finish: Clerk refused the ticket, the
 * sign-in couldn't run, or the account needs its second factor.
 */
export type SignInHandoffFailure = "expired" | "unavailable" | "verify";

/** What the website shows while it signs in with a ticket, and when that fails. */
export const signInHandoffCopy = {
  checking: "Loading account…",
  signingIn: "Signing you in…",
  expired: "Your sign-in from the app has expired. Sign in to continue.",
  unavailable:
    "Fitness couldn't sign you in from the app. Check your connection, or sign in to continue.",
  verify: "Sign in to continue. Your account asks for its second factor.",
} satisfies Record<SignInHandoffFailure | "checking" | "signingIn", string>;
