import { createFileRoute } from "@tanstack/react-router";
import {
  exportOtherAccountMessage,
  madeInHeader,
} from "@bent/fitness-contracts";
import { requireOwner } from "../server/auth";
import { browserExport } from "../server/export";
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        let owner: string;
        try {
          owner = await requireOwner();
        } catch {
          return new Response(
            "Sign in with your Fitness account to export your data.",
            { status: 403, headers: { "Cache-Control": "no-store" } },
          );
        }
        // Settings names the account it opened in, so an export started
        // before another account signed in never downloads that account.
        const madeIn = request.headers.get(madeInHeader);
        if (madeIn !== null && madeIn !== owner)
          return new Response(exportOtherAccountMessage, {
            status: 409,
            headers: { "Cache-Control": "no-store" },
          });
        return await browserExport(owner);
      },
    },
  },
});
