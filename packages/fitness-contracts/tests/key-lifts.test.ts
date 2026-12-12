import { describe, expect, test } from "bun:test";
import { appContract } from "../src/app";
import { defaultSettings } from "../src/domain";
import type { Entity, RecordEntry, Workout } from "../src/domain";
import { keyLifts, keyLiftsCopy } from "../src/key-lifts";
import { searchGroups } from "../src/search";

// Synthetic plan from Monday 5 Oct 2026, with Strength A's exercises.
const settings = defaultSettings("2026-10-05", "UTC");
const routine = settings.routines[0];
if (!routine) throw new Error("Missing routine");
const [first, second, third, fourth] = routine.exercises;
if (!first || !second || !third || !fourth)
  throw new Error("Missing exercises");
const today = "2026-11-27";

let counter = 0;
const record = (data: Entity): RecordEntry => ({
  id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`,
  revision: 1,
  data,
  updatedAt: "2026-11-01T00:00:00.000Z",
});

/** A finished Strength A session with every set of the given exercises done. */
function workout(
  date: string,
  prescriptions: (typeof routine.exercises)[number][],
): Workout {
  return {
    kind: "workout",
    date,
    routineId: routine.id,
    name: routine.name,
    startedAt: `${date}T08:00:00.000Z`,
    finishedAt: `${date}T09:00:00.000Z`,
    notes: "",
    restUntil: null,
    exercises: prescriptions.map((prescription) => ({
      prescription,
      sets: Array.from({ length: prescription.sets }, () => ({
        loadKg: 10,
        value: 10,
        right: null,
        done: true,
        skipped: false,
        rir: 2,
        controlled: true,
      })),
    })),
  };
}

const records = [
  record(workout("2026-11-02", [first, second, third, fourth])),
  record(workout("2026-11-20", [third, fourth])),
  record(workout("2026-11-25", [second])),
  record({
    kind: "run",
    date: "2026-11-24",
    minutes: 30,
    distanceKm: 5,
    notes: "",
  }),
];

describe("key lifts", () => {
  test("lists the three exercises done most recently, then the easy run pace", () => {
    // Exercises last done on the same day follow their names.
    const sameDay = [third.name, fourth.name].sort((a, b) =>
      a.localeCompare(b),
    );
    expect(keyLifts(settings, records, today).map(({ name }) => name)).toEqual([
      second.name,
      ...sameDay,
      "Easy run pace",
    ]);
  });

  test("the heading names trends, since the list holds any exercise and the run pace", () => {
    expect(keyLiftsCopy.title).toBe("Trends · 8 weeks");
    expect(keyLiftsCopy.title).not.toMatch(/lift/i);
    expect(keyLiftsCopy.empty).not.toMatch(/lift/i);
  });

  test("Search's Progress group shows the overview's key lifts in the same order", () => {
    const progress = searchGroups({
      settings,
      records,
      today,
      query: "",
      storedContract: appContract,
    }).find((group) => group.title === "Progress");
    const lifts = keyLifts(settings, records, today);
    expect(
      progress?.results.map(({ title, spoken }) => [title, spoken]),
    ).toEqual(lifts.map(({ name, spoken }) => [name, spoken]));
  });
});
