import { createFileRoute } from "@tanstack/react-router";
import { handleSignInTicket } from "../server/app-api";
export const Route = createFileRoute("/api/app/sign-in-ticket")({
  server: {
    handlers: {
      POST: ({ request }) => handleSignInTicket(request),
    },
  },
});
