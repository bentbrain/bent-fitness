import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkConfirmation } from "../account-guard";

/**
 * Confirms that `owner` is the account signed in, for a page that names
 * `owner`: see `checkConfirmation`. A page calls this right before it hands
 * an account's data out, as a download.
 */
export const confirmAccount = createServerFn({ method: "GET" })
  .validator(z.object({ owner: z.string().min(1) }))
  .handler(({ data, context }) => {
    checkConfirmation(context.pageAccount, data.owner);
    return null;
  });
/** Asks the server to confirm `owner` is signed in, as `confirmAccount`. */
export const confirmOwner = (owner: string) =>
  confirmAccount({ data: { owner } });
