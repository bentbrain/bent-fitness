import { accountHeader } from "../account-guard";
import { OwnerAccessError } from "./auth";
import { activeAccount, SessionUnconfirmed } from "./session";

/**
 * An API route's answer when it can't find the account to answer for. When
 * the browser has no account with Fitness access, it names the account
 * signed in, or none, in `accountHeader`, so a page that showed another
 * account locks, and a page refused for nobody fails that request: see
 * account-guard. A session Clerk can't confirm right now is refused for
 * nobody too, and the page can retry.
 */
export async function signedOut(error: unknown, message: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (error instanceof SessionUnconfirmed) {
    headers.set(accountHeader, "");
    return new Response(error.message, { status: 503, headers });
  }
  if (error instanceof OwnerAccessError)
    headers.set(accountHeader, (await activeAccount().catch(() => null)) ?? "");
  return new Response(message, { status: 403, headers });
}
