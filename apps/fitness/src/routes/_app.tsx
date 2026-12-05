import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { pendingDeletionOwner } from "../server/account-functions";
import { SignedOut } from "../account-guard";
import { AuthenticatedApp } from "../components/app";
export const Route = createFileRoute("/_app")({
  validateSearch: (search: Record<string, unknown>): { date?: string } => {
    const date = z.iso.date().safeParse(search.date);
    return { date: date.success ? date.data : undefined };
  },
  loader: async () => {
    let owner: string | null;
    try {
      owner = await pendingDeletionOwner();
    } catch (error) {
      // Nobody signed in has no deletion pending, so an open account's page
      // stays as it was: see account-guard.
      if (error instanceof SignedOut) return;
      throw error;
    }
    if (owner) throw redirect({ to: "/delete-account" });
  },
  component: AuthenticatedApp,
});
