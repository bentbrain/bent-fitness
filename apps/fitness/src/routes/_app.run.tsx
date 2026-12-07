import { createFileRoute } from "@tanstack/react-router";
import { DetailSkeleton } from "../components/skeletons";
import { z } from "zod";
import { RunScreen } from "../components/activity-pages";
import type { RunEditFrom } from "../components/activity-pages";
import type { RunResultsFrom } from "../components/run-results";
export const Route = createFileRoute("/_app/run")({
  head: () => ({ meta: [{ title: "Run · Fitness · bent.build" }] }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    runId?: string;
    editPlan?: boolean;
    sessionId?: string;
    addSession?: boolean;
    from?: RunEditFrom;
    resultsFrom?: RunResultsFrom;
  } => ({
    sessionId: z.uuid().optional().catch(undefined).parse(search.sessionId),
    addSession: search.addSession === true ? true : undefined,
    runId: z.string().uuid().optional().catch(undefined).parse(search.runId),
    editPlan: search.editPlan === true ? true : undefined,
    from: z
      .enum(["history", "results"])
      .optional()
      .catch(undefined)
      .parse(search.from),
    resultsFrom: z
      .enum(["progress", "week"])
      .optional()
      .catch(undefined)
      .parse(search.resultsFrom),
  }),
  pendingComponent: DetailSkeleton,
  component: Screen,
});
function Screen() {
  const { date, runId, editPlan, sessionId, addSession, from, resultsFrom } =
    Route.useSearch();
  return (
    <RunScreen
      key={`${date}:${runId}:${editPlan}:${sessionId}:${addSession}`}
      date={date ?? ""}
      runId={runId}
      editPlan={editPlan}
      sessionId={sessionId}
      addSession={addSession}
      from={from}
      resultsFrom={resultsFrom}
    />
  );
}
