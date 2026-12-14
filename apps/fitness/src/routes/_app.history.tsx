import { createFileRoute } from "@tanstack/react-router";
import { HistorySkeleton } from "../components/skeletons";
import { HistoryScreen } from "../components/app";
export const Route = createFileRoute("/_app/history")({
  head: () => ({ meta: [{ title: "History · byo.fitness" }] }),
  pendingComponent: HistorySkeleton,
  component: HistoryScreen,
});
