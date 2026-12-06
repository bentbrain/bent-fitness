import { createFileRoute } from "@tanstack/react-router";
import { handleRunDetailsRead } from "../server/app-api";
export const Route = createFileRoute("/api/app/run-details/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => handleRunDetailsRead(request, params.id),
    },
  },
});
