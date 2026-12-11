import { expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type { Exercise, RecordEntry, Settings, Workout } from "../src/domain";
import { exerciseHistory, strengthSeries } from "../src/progress";

const settings = defaultSettings("2026-11-02", "UTC");
const [routine] = settings.routines;
if (!routine) throw new Error("Expected a routine.");
const strength = routine;

const exercise = (overrides: Partial<Exercise> = {}) =>
  ({
    id: "custom-press",
    name: "Press",
    sets: 2,
    min: 8,
    max: 12,
    mode: "reps",
    side: false,
    rest: 90,
    ...overrides,
  }) satisfies Exercise;

type Set = Workout["exercises"][number]["sets"][number];
const set = (loadKg: number, value: number, more: Partial<Set> = {}): Set => ({
  loadKg,
  value,
  right: null,
  done: true,
  skipped: false,
  rir: 2,
  controlled: true,
  ...more,
});

let hour = 0;
/** A finished workout of one exercise on `date`. */
function session(date: string, p: Exercise, sets: Set[]): RecordEntry {
  const started = createWorkout(
    settings,
    { ...strength, exercises: [p] },
    date,
    false,
    [],
  );
  hour++;
  const finishedAt = `${date}T${String(hour % 24).padStart(2, "0")}:00:00.000Z`;
  const workout: Workout = {
    ...started,
    finishedAt,
    exercises: started.exercises.map((exercise) => ({ ...exercise, sets })),
  };
  return {
    id: crypto.randomUUID(),
    revision: 1,
    updatedAt: finishedAt,
    data: workout,
  };
}

const kg: Pick<Settings, "exerciseLinks" | "units"> = {
  exerciseLinks: undefined,
  units: "kg",
};

test("lists the latest three sessions, newest first, with the change from the one before", () => {
  const p = exercise();
  const records = [
    session("2026-11-02", p, [set(10, 8), set(10, 10)]),
    session("2026-11-05", p, [set(10, 12), set(10, 11)]),
    session("2026-11-09", p, [set(12, 8), set(12, 8)]),
    session("2026-11-12", p, [set(12, 8), set(12, 9, { done: false })]),
  ];
  const history = exerciseHistory(records, p, kg);
  expect(history.heading).toBe("Best set");
  expect(
    history.sessions.map(({ day, best, change }) => [day, best, change]),
  ).toEqual([
    ["Thu 12 Nov", "12 kg × 8", "No change"],
    ["Mon 9 Nov", "12 kg × 8", "+2 kg"],
    // The session before the three shown still sets the change.
    ["Thu 5 Nov", "10 kg × 12", "+2 reps"],
  ]);
  expect(history.sessions[1]?.spoken).toBe(
    "Mon 9 Nov: best set 12 kg × 8, +2 kg since Thu 5 Nov",
  );
  expect(history.sessions[0]?.spoken).toBe(
    "Thu 12 Nov: best set 12 kg × 8, no change since Mon 9 Nov",
  );
  // The sessions are the ones Progress charts for the exercise.
  const [series] = strengthSeries(records);
  expect(history.sessions.map((s) => s.key)).toEqual(
    (series?.points ?? [])
      .slice(-3)
      .reverse()
      .map((point) => point.workoutId ?? ""),
  );
});

test("says when a session is the first, and is empty with nothing completed", () => {
  const p = exercise();
  expect(exerciseHistory([], p, kg).sessions).toEqual([]);
  const skipped = session("2026-11-02", p, [
    set(10, 8, { done: false, skipped: true }),
  ]);
  expect(exerciseHistory([skipped], p, kg).sessions).toEqual([]);
  const first = exerciseHistory(
    [skipped, session("2026-11-03", p, [set(10, 8)])],
    p,
    kg,
  ).sessions;
  expect(
    first.map(({ best, change, spoken }) => [best, change, spoken]),
  ).toEqual([
    [
      "10 kg × 8",
      "First session",
      "Tue 3 Nov: best set 10 kg × 8, first session",
    ],
  ]);
});

test("uses corrected results and leaves removed workouts out", () => {
  const p = exercise();
  const kept = session("2026-11-02", p, [set(10, 8)]);
  const removed = session("2026-11-04", p, [set(30, 8)]);
  const corrected = session("2026-11-06", p, [set(10, 9)]);
  if (corrected.data.kind !== "workout") throw new Error("Expected a workout.");
  const replacement: Workout = {
    ...corrected.data,
    exercises: corrected.data.exercises.map((exercise) => ({
      ...exercise,
      sets: [set(11, 9)],
    })),
  };
  const correction = (
    workoutId: string,
    data: Workout | null,
  ): RecordEntry => ({
    id: crypto.randomUUID(),
    revision: 1,
    updatedAt: "2026-11-07T00:00:00.000Z",
    data: {
      kind: "workoutCorrection",
      workoutId,
      replacement: data,
      reason: "Fixed",
    },
  });
  const records = [
    kept,
    removed,
    corrected,
    correction(removed.id, null),
    correction(corrected.id, replacement),
  ];
  expect(
    exerciseHistory(records, p, kg).sessions.map(({ best, change }) => [
      best,
      change,
    ]),
  ).toEqual([
    ["11 kg × 9", "+1 kg"],
    ["10 kg × 8", "First session"],
  ]);
});

test("a custom exercise switched to a catalogue entry shares its history", () => {
  const custom = exercise({ id: "custom-squat", name: "My squat" });
  const squat = exercise({ id: "squat", name: "Goblet squat" });
  const links = { "custom-squat": "squat" };
  const records = [
    session("2026-11-02", custom, [set(16, 10)]),
    session("2026-11-05", squat, [set(18, 10)]),
  ];
  const linked: typeof kg = { exerciseLinks: links, units: "kg" };
  for (const p of [custom, squat])
    expect(
      exerciseHistory(records, p, linked).sessions.map((s) => s.best),
    ).toEqual(["18 kg × 10", "16 kg × 10"]);
  // Without the link each keeps its own.
  expect(exerciseHistory(records, custom, kg).sessions).toHaveLength(1);
});

test("follows units, sides, bands and holds as Progress does", () => {
  const press = exercise();
  expect(
    exerciseHistory(
      [
        session("2026-11-02", press, [set(10, 8)]),
        session("2026-11-03", press, [set(12.5, 8)]),
      ],
      press,
      { exerciseLinks: undefined, units: "lb" },
    ).sessions.map(({ best, change }) => [best, change]),
  ).toEqual([
    ["27.56 lb × 8", "+5.51 lb"],
    ["22.05 lb × 8", "First session"],
  ]);

  // Sided sets count the weaker side.
  const lunge = exercise({ id: "custom-lunge", side: true });
  expect(
    exerciseHistory(
      [session("2026-11-02", lunge, [set(8, 10, { right: 9 })])],
      lunge,
      kg,
    ).sessions[0]?.best,
  ).toBe("8 kg × 9 each side");

  // Bands record no weight, so they rank by reps.
  const band = exercise({ id: "custom-band", load: "band" });
  expect(
    exerciseHistory(
      [
        session("2026-11-02", band, [set(0, 10)]),
        session("2026-11-03", band, [set(5, 9), set(0, 12)]),
      ],
      band,
      kg,
    ).sessions.map(({ best, change }) => [best, change]),
  ).toEqual([
    ["12 reps", "+2 reps"],
    ["10 reps", "First session"],
  ]);

  // Holds record seconds, and a hold recorded with another load type keeps
  // the same history.
  const hold = exercise({
    id: "custom-hold",
    mode: "seconds",
    min: 20,
    max: 40,
  });
  const held = exerciseHistory(
    [
      session("2026-11-02", hold, [set(0, 30)]),
      session("2026-11-03", { ...hold, load: "bodyweight" }, [set(0, 35)]),
    ],
    hold,
    kg,
  );
  expect(held.heading).toBe("Longest hold");
  expect(held.sessions.map(({ best, change }) => [best, change])).toEqual([
    ["35 s", "+5 s"],
    ["30 s", "First session"],
  ]);
  expect(held.sessions[0]?.spoken).toBe(
    "Tue 3 Nov: longest hold 35 s, +5 s since Mon 2 Nov",
  );

  // A weighed exercise recorded another way keeps its own history.
  const bar = exercise({ load: "barbell" });
  expect(
    exerciseHistory([session("2026-11-02", press, [set(10, 8)])], bar, kg)
      .sessions,
  ).toEqual([]);
});
