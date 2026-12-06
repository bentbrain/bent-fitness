import { createFileRoute } from "@tanstack/react-router";
import { WeekSkeleton } from "../components/skeletons";
import { WeekScreen } from "../components/week";
export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: "Week · Fitness · bent.build" }] }),
  pendingComponent: WeekSkeleton,
  component: WeekScreen,
});
