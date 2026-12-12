/**
 * Draws the History page in the page that imports this module, with no
 * account: two finished Strength A workouts four days apart, with heavier,
 * longer and shorter results in the second, and one Strength B workout.
 * The second Strength A opens first, as it does after Finish.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createWorkout } from "@bent/fitness-contracts/domain";
import type { Routine, Workout } from "@bent/fitness-contracts/domain";
import { AccountContext } from "../src/components/account-context";
import { History } from "../src/components/history";
import { useSync } from "../src/sync";
import {
  date,
  harnessContainer,
  memoryTransport,
  owner,
  settings,
  workoutId,
} from "./synthetic-workout";

/** Each exercise's load and reps or seconds, by exercise ID. */
type Results = Record<string, { kg: number; value: number }>;

/** A routine's workout on `day`, every set done with `results`. */
function finished(
  routine: Routine,
  day: string,
  minutes: number,
  results: Results,
): Workout {
  const started = createWorkout(settings, routine, day, false, []);
  const startedAt = `${day}T07:00:00.000Z`;
  return {
    ...started,
    startedAt,
    finishedAt: new Date(
      Date.parse(startedAt) + minutes * 60_000,
    ).toISOString(),
    exercises: started.exercises.map((exercise) => {
      const result = results[exercise.prescription.id];
      return {
        ...exercise,
        sets: exercise.sets.map((set) => ({
          ...set,
          loadKg: result?.kg ?? set.loadKg,
          value: result?.value ?? set.value,
          right: exercise.prescription.side
            ? (result?.value ?? set.value)
            : null,
          done: true,
          skipped: false,
        })),
      };
    }),
  };
}

const [strengthA, strengthB] = settings.routines;
if (!strengthA || !strengthB)
  throw new Error("The starting settings need two routines.");

const transport = memoryTransport(
  finished(strengthA, date, 46.5, {
    squat: { kg: 22, value: 10 },
    bench: { kg: 16, value: 10 },
    row: { kg: 14, value: 12 },
    rdl: { kg: 18, value: 8 },
    raise: { kg: 6, value: 14 },
    plank: { kg: 0, value: 45 },
  }),
  [
    {
      id: "00000000-0000-4000-8000-0000000000e1",
      revision: 1,
      updatedAt: "2026-01-01T07:50:00.000Z",
      data: finished(strengthA, "2026-01-01", 50, {
        squat: { kg: 20, value: 10 },
        bench: { kg: 16, value: 8 },
        row: { kg: 14, value: 12 },
        rdl: { kg: 20, value: 8 },
        raise: { kg: 6, value: 12 },
        plank: { kg: 0, value: 40 },
      }),
    },
    {
      id: "00000000-0000-4000-8000-0000000000e2",
      revision: 1,
      updatedAt: "2026-01-03T07:38:00.000Z",
      data: finished(strengthB, "2026-01-03", 38, {}),
    },
  ],
);

function Account() {
  const sync = useSync(owner, transport);
  const [setInputPending] = useState(() => () => undefined);
  if (!sync.ready) return null;
  return (
    <AccountContext.Provider
      value={{ sync, settings, date, today: date, owner, setInputPending }}
    >
      {/* The app's content column on a page with navigation. */}
      <main
        data-slot="content"
        className="mx-auto w-full max-w-page min-w-0 pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8 lg:pb-16"
      >
        <History />
      </main>
    </AccountContext.Provider>
  );
}

const history = createMemoryHistory({ initialEntries: ["/"] });
// Finish opens History with the workout it completed.
history.replace("/history", { fitnessCompletedWorkout: workoutId });
const router = createRouter({
  routeTree: createRootRoute({ component: Account }),
  history,
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
