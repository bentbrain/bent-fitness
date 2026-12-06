import { createFileRoute } from "@tanstack/react-router";
import { ScheduleSkeleton } from "../components/skeletons";
import { ScheduleScreen } from "../components/app";
export const Route = createFileRoute("/_app/schedule")({
  head: () => ({ meta: [{ title: "Repeating week · Fitness · bent.build" }] }),
  pendingComponent: ScheduleSkeleton,
  component: ScheduleScreen,
});
