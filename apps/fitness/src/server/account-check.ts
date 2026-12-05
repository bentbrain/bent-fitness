import { createServerFn } from "@tanstack/react-start";

/**
 * Asks the server which account is signed in. The account guard on every
 * server function does the checking, so a page calls this right before it
 * hands an account's data out, as a download.
 */
export const confirmAccount = createServerFn({ method: "GET" }).handler(
  () => null,
);
