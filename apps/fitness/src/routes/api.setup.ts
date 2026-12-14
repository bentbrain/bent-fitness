import { createFileRoute } from "@tanstack/react-router";
import {
  assistantSetupEndpoint,
  configurationReady,
  publicSignupEnabled,
} from "../server/config";

export const Route = createFileRoute("/api/setup")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          {
            publicSignup: configurationReady() && publicSignupEnabled(),
            assistantSetup: assistantSetupEndpoint() !== null,
            // The connector URL the iPhone app's assistant setup shows.
            assistantEndpoint: assistantSetupEndpoint(),
          },
          {
            headers: {
              "Cache-Control":
                "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
            },
          },
        ),
    },
  },
});
