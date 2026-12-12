/**
 * Draws the Progress page in the page that imports this module, with no
 * account: four Strength A workouts, the third corrected to a lighter squat,
 * one Strength B workout, easy runs across distance ranges beside an
 * interval run and a run under 1 km, meals on four days of last week and
 * weigh-ins across the last two weeks. The plan starts on 15 December. It
 * opens on the view named in the page's `view` search parameter.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { createWorkout } from "@bent/fitness-contracts/domain";
import type {
  Entity,
  RecordEntry,
  Routine,
  Workout,
} from "@bent/fitness-contracts/domain";
import { AccountContext } from "../src/components/account-context";
import { ProgressScreen } from "../src/components/progress-screen";
import type { ProgressView } from "../src/components/progress-screen";
import { useSync } from "../src/sync";
import {
  date,
  harnessContainer,
  memoryTransport,
  owner,
  settings,
} from "./synthetic-workout";

/** Each exercise's load and reps or seconds, by exercise ID. */
type Results = Record<string, { kg: number; value: number }>;

/** A routine's workout on `day`, every set done with `results`. */
function finished(routine: Routine, day: string, results: Results): Workout {
  const started = createWorkout(settings, routine, day, false, []);
  return {
    ...started,
    startedAt: `${day}T07:00:00.000Z`,
    finishedAt: `${day}T07:45:00.000Z`,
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

const [routineA, strengthB] = settings.routines;
if (!routineA || !strengthB)
  throw new Error("The starting settings need two routines.");

// Two presses set the same record on the same day. Only the names distinguish them.
const strengthA = {
  ...routineA,
  exercises: routineA.exercises.map((exercise) => {
    if (exercise.id === "bench")
      return {
        ...exercise,
        id: "machine-chest-press",
        name: "Machine chest press",
      };
    if (exercise.id === "rdl")
      return {
        ...exercise,
        id: "machine-shoulder-press",
        name: "Machine shoulder press",
      };
    return exercise;
  }),
};

let counter = 0;
const entry = (data: Entity): RecordEntry => ({
  id: `00000000-0000-4000-8000-0000000001${String(++counter).padStart(2, "0")}`,
  revision: 1,
  updatedAt: "2026-01-04T07:00:00.000Z",
  data,
});

const run = (
  day: string,
  distanceKm: number,
  minutes: number,
  more: Partial<Extract<Entity, { kind: "run" }>> = {},
) => entry({ kind: "run", date: day, distanceKm, minutes, notes: "", ...more });

const meal = (day: string, name: string, calories: number, protein: number) =>
  entry({ kind: "meal", date: day, name, calories, protein });

const weighIn = (day: string, kg: number) =>
  entry({ kind: "weight", date: day, kg });

/** The plan starts three weeks before today. */
const progressSettings = { ...settings, startDate: "2025-12-15" };

const heavier = entry(
  finished(strengthA, "2025-12-29", {
    squat: { kg: 26, value: 8 },
    "machine-chest-press": { kg: 22, value: 8 },
    row: { kg: 14, value: 10 },
    "machine-shoulder-press": { kg: 22, value: 8 },
    raise: { kg: 6, value: 12 },
    plank: { kg: 0, value: 50 },
  }),
);
if (heavier.data.kind !== "workout") throw new Error("Expected a workout.");

const transport = memoryTransport(
  finished(strengthA, date, {
    squat: { kg: 22, value: 10 },
    "machine-chest-press": { kg: 16, value: 10 },
    row: { kg: 14, value: 12 },
    "machine-shoulder-press": { kg: 20, value: 10 },
    raise: { kg: 6, value: 14 },
    plank: { kg: 0, value: 45 },
  }),
  [
    entry(
      finished(strengthA, "2025-12-15", {
        squat: { kg: 20, value: 10 },
        "machine-chest-press": { kg: 14, value: 10 },
        row: { kg: 12, value: 12 },
        "machine-shoulder-press": { kg: 18, value: 8 },
        raise: { kg: 5, value: 12 },
        plank: { kg: 0, value: 40 },
      }),
    ),
    entry(
      finished(strengthA, "2025-12-22", {
        squat: { kg: 24, value: 8 },
        "machine-chest-press": { kg: 16, value: 8 },
        row: { kg: 14, value: 10 },
        "machine-shoulder-press": { kg: 20, value: 8 },
        raise: { kg: 6, value: 12 },
        plank: { kg: 0, value: 60 },
      }),
    ),
    heavier,
    // The 26 kg squat was a typo for 22 kg.
    entry({
      kind: "workoutCorrection",
      workoutId: heavier.id,
      replacement: {
        ...heavier.data,
        exercises: heavier.data.exercises.map((exercise) =>
          exercise.prescription.id === "squat"
            ? {
                ...exercise,
                sets: exercise.sets.map((set) => ({ ...set, loadKg: 22 })),
              }
            : exercise,
        ),
      },
      reason: "Fixed the squat weight",
    }),
    entry(finished(strengthB, "2026-01-01", {})),
    run("2025-12-16", 5, 29),
    run("2025-12-20", 10.2, 59.5),
    run("2025-12-23", 3.2, 17.6),
    run("2025-12-27", 8, 44),
    run("2025-12-30", 6, 27, {
      planSessionId: "00000000-0000-4000-8000-0000000001ff",
      planned: { name: "Intervals: 6 × 400 m", structured: true },
    }),
    run("2026-01-02", 0.8, 3 + 20 / 60),
    run("2026-01-03", 6.2, 32 + 14 / 60),
    meal("2025-12-22", "Oats", 450, 20),
    meal("2025-12-29", "Oats", 450, 20),
    meal("2025-12-29", "Chicken and rice", 720, 52),
    meal("2025-12-30", "Eggs on toast", 520, 30),
    meal("2026-01-01", "Pasta", 880, 36),
    meal("2026-01-01", "Yoghurt", 210, 18),
    meal("2026-01-03", "Burrito", 940, 44),
    weighIn("2025-12-24", 80.6),
    weighIn("2025-12-27", 80.4),
    weighIn("2025-12-29", 80.2),
    weighIn("2026-01-02", 79.9),
    weighIn("2026-01-04", 80),
  ],
);

function Account() {
  const sync = useSync(owner, transport);
  const [setInputPending] = useState(() => () => undefined);
  const view = new URLSearchParams(useLocation().searchStr).get("view");
  if (!sync.ready) return null;
  return (
    <AccountContext.Provider
      value={{
        sync,
        settings: progressSettings,
        date,
        today: date,
        owner,
        setInputPending,
      }}
    >
      {/* The app's content column on a page with navigation. */}
      <main
        data-slot="content"
        className="mx-auto w-full max-w-page min-w-0 pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8 lg:pb-16"
      >
        <ProgressScreen
          view={
            view === "strength" || view === "runs"
              ? (view satisfies ProgressView)
              : "overview"
          }
        />
      </main>
    </AccountContext.Provider>
  );
}

const view = new URLSearchParams(window.location.search).get("view");
const router = createRouter({
  routeTree: createRootRoute({ component: Account }),
  history: createMemoryHistory({
    initialEntries: [`/progress${view ? `?view=${view}` : ""}`],
  }),
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
