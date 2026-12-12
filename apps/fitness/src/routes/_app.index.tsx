import { planRoutine } from "@bent/fitness-contracts/week";
import { useAccount } from "../components/account-context";
import { PlanScreen } from "../components/activity-pages";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { WeekSkeleton } from "../components/skeletons";
import { WeekScreen } from "../components/week";
export const Route = createFileRoute("/_app/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { routineId?: string; sessionId?: string } => ({
    routineId: z.uuid().optional().catch(undefined).parse(search.routineId),
    sessionId: z.uuid().optional().catch(undefined).parse(search.sessionId),
  }),
  head: () => ({ meta: [{ title: "Week · Fitness · bent.build" }] }),
  pendingComponent: WeekSkeleton,
  component: Screen,
});

function Screen() {
  const { routineId, sessionId } = Route.useSearch();
  const { settings, date } = useAccount();
  // A link to a standalone routine has no matching card in the day's agenda.
  if (routineId || sessionId) {
    const scheduled = planRoutine(settings, date, undefined, sessionId);
    if (!scheduled || (routineId && scheduled.routine.id !== routineId))
      return (
        <PlanScreen
          key={`${date}:${routineId}:${sessionId}`}
          date={date}
          routineId={routineId ?? ""}
          sessionId={sessionId}
        />
      );
  }
  return <WeekScreen />;
}
