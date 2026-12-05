import { createFileRoute } from "@tanstack/react-router";
import { ProgressSkeleton } from "../components/skeletons";
import { ProgressScreen } from "../components/progress-screen";
export const Route = createFileRoute("/_app/progress")({
  head: () => ({ meta: [{ title: "Progress · Fitness · bent.build" }] }),
  pendingComponent: ProgressSkeleton,
  component: ProgressScreen,
});
