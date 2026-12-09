import { createFileRoute } from "@tanstack/react-router";
import { isChoosableDay } from "@bent/fitness-contracts/date-nav";
import { AuthenticatedApp } from "../components/app";
import { accountForPage } from "../server/stream-account";
export const Route = createFileRoute("/_app")({
  // A date the date card can't show, such as one before 1900, opens today.
  validateSearch: (search: Record<string, unknown>): { date?: string } => ({
    date: isChoosableDay(search.date) ? search.date : undefined,
  }),
  // The server starts reading the signed-in account's records and streams
  // them after the frame and the page's skeleton, without waiting for them.
  // The browser shows them once Clerk there confirms the session the server
  // read them for, and otherwise reads the account itself: see
  // AccountStream.
  loader: () => accountForPage(),
  component: AuthenticatedApp,
});
