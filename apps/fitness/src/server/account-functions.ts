import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { auth } from "@clerk/tanstack-react-start/server";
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

export const pendingDeletionOwner = createServerFn({ method: "GET" }).handler(
  async () => {
    if (
      !process.env.DATABASE_URL ||
      !process.env.CLERK_SECRET_KEY ||
      !process.env.VITE_CLERK_PUBLISHABLE_KEY
    )
      return null;
    const { userId } = await auth();
    return userId && (await hasPendingDeletion(userId)) ? userId : null;
  },
);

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
