import { accountHeader } from "../account-guard";
import { OwnerAccessError } from "./auth";

/**
 * An API route's answer when it can't find the account to answer for. When
 * nobody with Fitness access is signed in, it names no account in
 * `accountHeader`, so a page that showed an account learns that: see
 * account-guard.
 */
export function signedOut(error: unknown, message: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (error instanceof OwnerAccessError) headers.set(accountHeader, "");
  return new Response(message, { status: 403, headers });
}
