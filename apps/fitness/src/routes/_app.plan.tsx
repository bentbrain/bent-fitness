import { regularSessionId } from "@bent/fitness-contracts/domain";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

// Saved workout links open the chosen session in Week, including on a cold load.
export const Route = createFileRoute("/_app/plan")({
  validateSearch: (search: Record<string, unknown>) => ({
    routineId: z.uuid().optional().catch(undefined).parse(search.routineId),
    sessionId: z.uuid().optional().catch(undefined).parse(search.sessionId),
  }),
  beforeLoad: ({ search: { date, routineId, sessionId } }) => {
    throw redirect({
      to: "/",
      replace: true,
      // A date-only plan link targets the regular session, even after completion.
      search: {
        date,
        routineId,
        sessionId: sessionId ?? (routineId ? undefined : regularSessionId),
      },
    });
  },
});
