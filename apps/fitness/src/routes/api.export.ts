import { createFileRoute } from "@tanstack/react-router";
import {
  exportOtherAccountMessage,
  madeInHeader,
} from "@bent/fitness-contracts";
import { accountHeader } from "../account-guard";
import { requireOwner } from "../server/auth";
import { signedOut } from "../server/signed-out";
import { browserExport } from "../server/export";
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        let owner: string;
        try {
          owner = await requireOwner();
        } catch (error) {
          return await signedOut(
            error,
            "Sign in with your byo.fitness account to export your data.",
          );
        }
        // Settings names the account it opened in, so an export started
        // before another account signed in never downloads that account.
        // Pages from earlier releases name none and reload first.
        const madeIn = request.headers.get(madeInHeader);
        if (madeIn !== owner)
          return new Response(
            madeIn === null
              ? "Reload this page, then export your data again."
              : exportOtherAccountMessage,
            {
              status: 409,
              headers: { "Cache-Control": "no-store", [accountHeader]: owner },
            },
          );
        // The reply names its account, which the page checks: see
        // account-guard.
        const response = await browserExport(owner);
        response.headers.set(accountHeader, owner);
        return response;
      },
    },
  },
});
