import { createFileRoute } from "@tanstack/react-router";
import { BodySkeleton } from "../components/skeletons";
import { BodyScreen } from "../components/app";
export const Route = createFileRoute("/_app/body")({
  head: () => ({ meta: [{ title: "Body · Fitness · bent.build" }] }),
  pendingComponent: BodySkeleton,
  component: BodyScreen,
});
