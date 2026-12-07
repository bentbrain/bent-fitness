import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RunResults, RunResultsSkeleton } from "../components/run-results";
import type { RunResultsFrom } from "../components/run-results";
export const Route = createFileRoute("/_app/run-results/$id")({
  head: () => ({ meta: [{ title: "Run results · Fitness · bent.build" }] }),
  pendingComponent: RunResultsSkeleton,
  validateSearch: (
    search: Record<string, unknown>,
  ): { from?: RunResultsFrom } => ({
    from: z
      .enum(["progress", "week"])
      .optional()
      .catch(undefined)
      .parse(search.from),
  }),
  component: Screen,
});
function Screen() {
  const { id } = Route.useParams();
  const { from } = Route.useSearch();
  return <RunResults key={id} runId={id} from={from} />;
}
