import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasPendingDeletion } from "./account-deletion";
import { requireOwner } from "./auth";
import { forPage, pageContract, requirePageFor } from "./contract";
import { loadRunDetails } from "./store";

/**
 * One of the signed-in account's runs with the details Apple Health
 * recorded, for the run results page. Only a page that names the signed-in
 * account reads them: see requirePageFor. A run without stored details, a
 * removed run and another account's run all read as `null`.
 */
export const readRunDetails = createServerFn({ method: "GET" })
  .validator(
    z.object({ id: z.uuid(), contract: z.number().int().positive() }).strict(),
  )
  .handler(async ({ data, context }) => {
    const owner = await requireOwner();
    requirePageFor(owner, context.pageAccount);
    if (await hasPendingDeletion(owner)) return { deleting: true as const };
    const found = await forPage(() =>
      loadRunDetails(owner, data.id, pageContract(data.contract)),
    );
    return { found };
  });
