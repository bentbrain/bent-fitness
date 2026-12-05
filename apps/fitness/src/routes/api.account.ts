import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@clerk/tanstack-react-start/server";
import { accountHeader } from "../account-guard";
import { sessionsConfigured } from "../server/sessions";

/**
 * Names the account signed in to this browser in `accountHeader`, or none
 * when nobody is. A page that shows an account asks here when the server
 * refused one of its requests because nobody was signed in: see
 * account-guard.
 */
export const Route = createFileRoute("/api/account")({
  server: {
    handlers: {
      GET: async () => {
        const signedIn = sessionsConfigured()
          ? ((await auth()).userId ?? "")
          : "";
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store", [accountHeader]: signedIn },
        });
      },
    },
  },
});
