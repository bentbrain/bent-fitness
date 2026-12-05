import { createFileRoute } from "@tanstack/react-router";
import { HistorySkeleton } from "../components/skeletons";
import { HistoryScreen } from "../components/app";
export const Route = createFileRoute("/_app/history")({
  head: () => ({ meta: [{ title: "History · Fitness · bent.build" }] }),
  pendingComponent: HistorySkeleton,
  component: HistoryScreen,
});
