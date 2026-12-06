import { createFileRoute } from "@tanstack/react-router";
import { RunResults, RunResultsSkeleton } from "../components/run-results";
export const Route = createFileRoute("/_app/run-results/$id")({
  head: () => ({ meta: [{ title: "Run results · Fitness · bent.build" }] }),
  pendingComponent: RunResultsSkeleton,
  component: Screen,
});
function Screen() {
  const { id } = Route.useParams();
  return <RunResults key={id} runId={id} />;
}
