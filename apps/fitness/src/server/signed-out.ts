import { auth } from "@clerk/tanstack-react-start/server";
import { accountHeader } from "../account-guard";
import { OwnerAccessError } from "./auth";

/**
 * An API route's answer when it can't find the account to answer for. When
 * the browser has no account with Fitness access, it names the account
 * signed in, or none, in `accountHeader`, so a page that showed another
 * account locks, and a page whose own account is still signed in checks
 * again: see account-guard.
 */
export async function signedOut(error: unknown, message: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (error instanceof OwnerAccessError)
    headers.set(accountHeader, (await auth()).userId ?? "");
  return new Response(message, { status: 403, headers });
}
