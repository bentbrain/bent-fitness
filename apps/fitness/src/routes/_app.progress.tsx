import { createFileRoute } from "@tanstack/react-router";
import { ProgressSkeleton } from "../components/skeletons";
import { z } from "zod";
import { ProgressScreen } from "../components/progress-screen";
import type { ProgressView } from "../components/progress-screen";
export const Route = createFileRoute("/_app/progress")({
  head: () => ({ meta: [{ title: "Progress · Fitness · bent.build" }] }),
  pendingComponent: ProgressSkeleton,
  validateSearch: (
    search: Record<string, unknown>,
  ): { view?: ProgressView } => ({
    view: z
      .enum(["strength", "runs"])
      .optional()
      .catch(undefined)
      .parse(search.view),
  }),
  component: Screen,
});
function Screen() {
  const { view } = Route.useSearch();
  return <ProgressScreen view={view} />;
}
