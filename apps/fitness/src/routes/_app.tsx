import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthenticatedApp } from "../components/app";
import { accountForPage } from "../server/stream-account";
export const Route = createFileRoute("/_app")({
  validateSearch: (search: Record<string, unknown>): { date?: string } => {
    const date = z.iso.date().safeParse(search.date);
    return { date: date.success ? date.data : undefined };
  },
  // The server starts reading the signed-in account's records and streams
  // them after the frame and the page's skeleton, without waiting for them.
  // The browser shows them once Clerk there confirms the session the server
  // read them for, and otherwise reads the account itself: see
  // AccountStream.
  loader: () => accountForPage(),
  component: AuthenticatedApp,
});
