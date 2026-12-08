import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { auth } from "@clerk/tanstack-react-start/server";
import { activeAccount } from "./session";
import {
  deleteFitnessAccount,
  hasPendingDeletion,
  recoverDeletion,
} from "./account-deletion";

const deletionOwner = z.string().startsWith("user_").max(255);
const deletionState = z.string().regex(/^[a-f0-9]{48}$/);

export const deleteAccount = createServerFn({ method: "POST" })
  .validator(
    z.strictObject({
      owner: deletionOwner,
      state: deletionState,
      confirmation: z.literal("DELETE"),
    }),
  )
  .handler(({ data }) => deleteFitnessAccount(data.owner, data.state));

/**
 * `owner`, when that account is signed in and its deletion is under way.
 * Fitness answers only about the account the page asks for, so a page
 * showing one account learns nothing of another signed in elsewhere.
 */
export const pendingDeletionOwner = createServerFn({ method: "GET" })
  .validator(z.object({ owner: deletionOwner }))
  .handler(async ({ data }) => {
    if (
      !process.env.DATABASE_URL ||
      !process.env.CLERK_SECRET_KEY ||
      !process.env.VITE_CLERK_PUBLISHABLE_KEY
    )
      return null;
    const userId = await activeAccount();
    return userId === data.owner && (await hasPendingDeletion(userId))
      ? userId
      : null;
  });

/**
 * A deletion's result, for the link that requested it. The link alone shows
 * it while signed out, as after the account is gone. A browser signed in to
 * another account gets nothing.
 */
export const deletionReceipt = createServerFn({ method: "GET" })
  .validator(z.object({ owner: deletionOwner, state: deletionState }))
  .handler(async ({ data }) => {
    if (!process.env.DATABASE_URL) return null;
    const signedIn =
      process.env.CLERK_SECRET_KEY && process.env.VITE_CLERK_PUBLISHABLE_KEY
        ? (await auth()).userId
        : null;
    if (signedIn && signedIn !== data.owner) return null;
    return recoverDeletion(data.owner, data.state);
  });
