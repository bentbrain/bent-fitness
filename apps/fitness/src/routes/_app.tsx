import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthenticatedApp } from "../components/app";
export const Route = createFileRoute("/_app")({
  validateSearch: (search: Record<string, unknown>): { date?: string } => {
    const date = z.iso.date().safeParse(search.date);
    return { date: date.success ? date.data : undefined };
  },
  // The account, and whether its deletion is under way, are read in the
  // browser once Clerk confirms who is signed in there.
  component: AuthenticatedApp,
});
