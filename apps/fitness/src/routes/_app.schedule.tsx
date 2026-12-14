import { createFileRoute } from "@tanstack/react-router";
import { ScheduleSkeleton } from "../components/skeletons";
import { ScheduleScreen } from "../components/app";
export const Route = createFileRoute("/_app/schedule")({
  head: () => ({ meta: [{ title: "Repeating week · byo.fitness" }] }),
  pendingComponent: ScheduleSkeleton,
  component: ScheduleScreen,
});
