import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type { Entity, RecordEntry } from "../src/domain";
import { resultKindOf, weeklySessions } from "../src/progress";

// Synthetic plan from Monday 23 Nov 2026: strength on Monday, Wednesday and
// Friday, taking turns through Strength A and B, and runs on Tuesday and
// Saturday.
const monday = "2026-11-23";
const settings = defaultSettings(monday, "UTC");
const routineA = settings.routines[0]!;
const routineB = settings.routines[1]!;

let counter = 0;
function record(data: Entity): RecordEntry {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    revision: 1,
    data,
    updatedAt: "2026-11-23T08:00:00.000Z",
  };
}
function finishedWorkout(date: string, routine = routineA) {
  const workout = createWorkout(settings, routine, date, true, []);
  return {
    ...workout,
    startedAt: `${date}T08:00:00.000Z`,
    finishedAt: `${date}T09:00:00.000Z`,
  };
}
const run = (date: string): Extract<Entity, { kind: "run" }> => ({
  kind: "run",
  date,
  minutes: 30,
  distanceKm: 5,
  notes: "",
});

describe("recorded session colours", () => {
  test("runs are Run and workouts take their routine's slot", () => {
    expect(resultKindOf(settings, run(monday))).toBe("run");
    expect(resultKindOf(settings, finishedWorkout(monday))).toBe("a");
    expect(resultKindOf(settings, finishedWorkout(monday, routineB))).toBe("b");
  });

  test("a workout whose routine was renamed keeps its slot by ID, and one whose routine is gone is Other", () => {
    expect(
      resultKindOf(settings, { ...finishedWorkout(monday), name: "Renamed" }),
    ).toBe("a");
    expect(
      resultKindOf(settings, {
        ...finishedWorkout(monday, routineB),
        routineId: "00000000-0000-4000-8000-00000000ffff",
      }),
    ).toBe("b");
    expect(
      resultKindOf(settings, {
        ...finishedWorkout(monday),
        routineId: "00000000-0000-4000-8000-00000000fffe",
        name: "Mobility",
      }),
    ).toBe("other");
  });
});

describe("sessions per week", () => {
  const today = "2026-12-02";
  const removed = record(finishedWorkout("2026-11-27"));
  const records = [
    record(finishedWorkout("2026-11-25", routineB)),
    record(finishedWorkout("2026-11-23")),
    record(run("2026-11-24")),
    removed,
    record({
      kind: "workoutCorrection",
      workoutId: removed.id,
      replacement: null,
      reason: "Removed from history",
    }),
    record(finishedWorkout("2026-11-30", routineB)),
    record(run("2026-12-01")),
    // Started today and not finished, so it is still planned.
    record({ ...finishedWorkout(today), finishedAt: null }),
  ];

  test("past weeks stack their done sessions in the order they were recorded", () => {
    const weeks = weeklySessions(settings, records, today, 3);
    expect(weeks.map((week) => week.monday)).toEqual([
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
    ]);
    expect(weeks[0]?.blocks).toEqual([]);
    // The removed Friday workout doesn't count, and nothing past is planned.
    expect(weeks[1]?.blocks).toEqual([
      { kind: "a", state: "done" },
      { kind: "run", state: "done" },
      { kind: "b", state: "done" },
    ]);
  });

  test("the current week adds the sessions still planned from today", () => {
    const current = weeklySessions(settings, records, today, 1)[0];
    expect(current?.blocks).toEqual([
      { kind: "b", state: "done" },
      { kind: "run", state: "done" },
      { kind: "a", state: "planned" },
      { kind: "b", state: "planned" },
      { kind: "run", state: "planned" },
    ]);
  });

  test("a session done today is no longer planned", () => {
    const current = weeklySessions(
      settings,
      [...records, record(finishedWorkout("2026-12-04", routineB))],
      "2026-12-04",
      1,
    )[0];
    // Wednesday's Strength A went unrecorded and past days plan nothing.
    expect(current?.blocks).toEqual([
      { kind: "b", state: "done" },
      { kind: "run", state: "done" },
      { kind: "b", state: "done" },
      { kind: "run", state: "planned" },
    ]);
  });
});
