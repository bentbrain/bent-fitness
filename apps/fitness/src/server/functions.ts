import { accountDeletingMessage } from "../account-deleting";
import { hasPendingDeletion } from "./account-deletion";
import { createServerFn } from "@tanstack/react-start";
import { requireOwner } from "./auth";
import {
  forPage,
  pageContract,
  pageLoad,
  pageSave,
  requirePageFor,
  requireQueuedFor,
} from "./contract";
import { z } from "zod";
import { ownRecordsVersion, readOwnRecords } from "./own-records";
import { saveRecord } from "./store";
import {
  accountServicesConfigured,
  assistantSetupEndpoint,
  configurationReady,
  publicSignupEnabled,
  testFlightInvite,
} from "./config";
/**
 * Whether account services are configured, and whether assistants can
 * connect to a public endpoint and sign in with plan access, so the
 * welcome page offers assistant setup.
 */
export const readiness = createServerFn({ method: "GET" }).handler(() => {
  return {
    ready: configurationReady(),
    accountServices: accountServicesConfigured(),
    assistantEndpoint: assistantSetupEndpoint(),
    publicSignup: publicSignupEnabled(),
    betaOpen: testFlightInvite() !== null,
  };
});

/** Thrown for records of an account whose deletion is under way. */
class AccountDeleting extends Error {
  constructor() {
    super(accountDeletingMessage);
  }
}
/**
 * The owner's records and the records contract Fitness stores, which the
 * page uses to offer only exercises Fitness can save. Only a page that names
 * the signed-in account reads them: see requirePageFor.
 */
export const load = createServerFn({ method: "GET" })
  .validator(pageLoad)
  .handler(async ({ data, context }) => {
    const owner = await requireOwner();
    // The page is checked first, and the answer names its account, so a
    // page that shows another account, or none, learns nothing about this
    // one, such as a pending deletion.
    requirePageFor(owner, context.pageAccount);
    return readOwnRecords(owner, data?.contract);
  });
/**
 * Whether the records a page's server streamed are still the signed-in
 * account's records, from their version, so the page can open from them as
 * from a load. Only a page that names the signed-in account asks: see
 * requirePageFor.
 */
export const streamedCurrent = createServerFn({ method: "GET" })
  .validator(
    z
      .object({
        version: z.string().max(200),
        contract: z.number().int().positive(),
      })
      .strict(),
  )
  .handler(async ({ data, context }) => {
    const owner = await requireOwner();
    requirePageFor(owner, context.pageAccount);
    return (await ownRecordsVersion(owner, data.contract)) === data.version;
  });
export const save = createServerFn({ method: "POST" })
  .validator(pageSave)
  .handler(async ({ data }) => {
    const owner = await requireOwner();
    // A save queued for another account is refused before anything about
    // the signed-in account is checked.
    requireQueuedFor(owner, data.owner);
    if (await hasPendingDeletion(owner)) throw new AccountDeleting();
    return forPage(() =>
      saveRecord(owner, data.request, pageContract(data.contract)),
    );
  });
