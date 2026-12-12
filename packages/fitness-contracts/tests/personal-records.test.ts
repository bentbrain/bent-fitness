import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type {
  Entity,
  Exercise,
  RecordEntry,
  Settings,
  Workout,
} from "../src/domain";
import { runPaces } from "../src/key-lifts";
import { runRecords, strengthRecord } from "../src/personal-records";
import { strengthSeries } from "../src/progress";

// Synthetic plan from Monday 2 Nov 2026.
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

let counter = 0;
const nextId = () =>
  `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const entry = (data: Entity, updatedAt = "2026-11-01T00:00:00.000Z") => ({
  id: nextId(),
  revision: 1,
  updatedAt,
  data,
});

/** A finished workout of one exercise on `date`. */
function session(date: string, p: Exercise, sets: Set[]): RecordEntry {
  const started = createWorkout(
    settings,
    { ...strength, exercises: [p] },
    date,
    false,
    [],
  );
  const finishedAt = `${date}T09:00:00.000Z`;
  return entry(
    {
      ...started,
      finishedAt,
      exercises: started.exercises.map((item) => ({ ...item, sets })),
    },
    finishedAt,
  );
}

/** The record of the one strength series among `records`. */
function recordOf(records: RecordEntry[], units: Settings["units"] = "kg") {
  const [series] = strengthSeries(records, settings.exerciseLinks);
  if (!series) return null;
  return strengthRecord(series, units);
}

describe("strength records", () => {
  test("the heaviest completed set is the record, whenever it was done", () => {
    const press = exercise();
    const record = recordOf([
      session("2026-11-02", press, [set(20, 10)]),
      session("2026-11-05", press, [set(25, 6), set(22.5, 10)]),
      session("2026-11-09", press, [set(22.5, 12)]),
    ]);
    expect(record?.point.date).toBe("2026-11-05");
    expect(record?.text).toBe("25 kg × 6");
    expect(record?.day).toBe("Thu 5 Nov");
    expect(record?.spoken).toBe("Record, 25 kg × 6 on Thu 5 Nov");
  });

  test("more reps at the same load beat fewer, and the first session to reach the best keeps it", () => {
    const press = exercise();
    const records = [
      session("2026-11-02", press, [set(20, 8)]),
      session("2026-11-05", press, [set(20, 10)]),
      session("2026-11-09", press, [set(20, 10)]),
    ];
    expect(recordOf(records)?.point.date).toBe("2026-11-05");
  });

  test("timed holds rank by seconds, bands by reps and sided exercises by the weaker side", () => {
    const plank = exercise({
      id: "custom-plank",
      name: "Plank",
      mode: "seconds",
      load: "bodyweight",
    });
    expect(
      recordOf([
        session("2026-11-02", plank, [set(5, 30)]),
        session("2026-11-05", plank, [set(0, 45)]),
      ])?.text,
    ).toBe("45 s");
    const band = exercise({ id: "custom-band", load: "band" });
    expect(
      recordOf([
        session("2026-11-02", band, [set(0, 12)]),
        session("2026-11-05", band, [set(10, 10)]),
      ])?.text,
    ).toBe("12 reps");
    const row = exercise({ id: "custom-row", name: "Row", side: true });
    expect(
      recordOf([
        session("2026-11-02", row, [set(20, 10, { right: 8 })]),
        session("2026-11-05", row, [set(20, 9, { right: 9 })]),
      ])?.text,
    ).toBe("20 kg × 9 each side");
  });

  test("shows the record in the chosen units", () => {
    const press = exercise();
    expect(
      recordOf([session("2026-11-02", press, [set(20, 10)])], "lb")?.text,
    ).toBe("44.09 lb × 10");
  });

  test("a corrected or removed workout no longer sets the record", () => {
    const press = exercise();
    const best = session("2026-11-05", press, [set(30, 5)]);
    const records = [session("2026-11-02", press, [set(20, 10)]), best];
    expect(recordOf(records)?.text).toBe("30 kg × 5");
    if (best.data.kind !== "workout") throw new Error("Expected a workout.");
    const corrected: Workout = {
      ...best.data,
      exercises: best.data.exercises.map((item) => ({
        ...item,
        sets: [set(22.5, 5)],
      })),
    };
    const correction = (replacement: Workout | null) =>
      entry({
        kind: "workoutCorrection",
        workoutId: best.id,
        replacement,
        reason: "Fixed",
      });
    expect(recordOf([...records, correction(corrected)])?.text).toBe(
      "22.5 kg × 5",
    );
    expect(recordOf([...records, correction(null)])?.text).toBe("20 kg × 10");
  });

  test("a series without sessions has no record", () => {
    expect(
      strengthRecord(
        { mode: "reps", load: "dumbbell", side: false, points: [] },
        "kg",
      ),
    ).toBeNull();
  });
});

const run = (
  date: string,
  distanceKm: number,
  minutes: number,
  more: Partial<Extract<Entity, { kind: "run" }>> = {},
) => entry({ kind: "run", date, distanceKm, minutes, notes: "", ...more });

describe("run records", () => {
  test("the fastest average pace in each distance range, shortest range first", () => {
    const records = [
      run("2026-11-03", 5, 30),
      run("2026-11-05", 8, 44),
      run("2026-11-07", 3, 16.5),
      run("2026-11-10", 6.2, 32 + 14 / 60),
      run("2026-11-14", 12, 72),
      run("2026-11-21", 21.1, 126.6),
    ];
    expect(runRecords(settings, records)).toEqual([
      {
        key: "1-5",
        range: "1–5 km",
        id: records[2]!.id,
        date: "2026-11-07",
        pace: "5:30 /km",
        detail: "3 km in 16:30 · Sat 7 Nov",
        spoken:
          "1 to 5 kilometres: 5:30 per kilometre, 3 kilometres in 16 minutes 30 seconds on Sat 7 Nov",
      },
      {
        key: "5-10",
        range: "5–10 km",
        id: records[3]!.id,
        date: "2026-11-10",
        pace: "5:12 /km",
        detail: "6.2 km in 32:14 · Tue 10 Nov",
        spoken:
          "5 to 10 kilometres: 5:12 per kilometre, 6.2 kilometres in 32 minutes 14 seconds on Tue 10 Nov",
      },
      {
        key: "10-21",
        range: "10–21.1 km",
        id: records[4]!.id,
        date: "2026-11-14",
        pace: "6:00 /km",
        detail: "12 km in 1:12:00 · Sat 14 Nov",
        spoken:
          "10 to 21.1 kilometres: 6:00 per kilometre, 12 kilometres in 1 hour 12 minutes on Sat 14 Nov",
      },
      {
        key: "21+",
        range: "21.1 km and longer",
        id: records[5]!.id,
        date: "2026-11-21",
        pace: "6:00 /km",
        detail: "21.1 km in 2:06:36 · Sat 21 Nov",
        spoken:
          "21.1 kilometres and longer: 6:00 per kilometre, 21.1 kilometres in 2 hours 6 minutes 36 seconds on Sat 21 Nov",
      },
    ]);
  });

  test("runs with set steps, runs under 1 km and runs without a distance set no record", () => {
    const records = [
      run("2026-11-03", 5, 30),
      run("2026-11-04", 6, 24, {
        planSessionId: nextId(),
        planned: { name: "Intervals", structured: true },
      }),
      run("2026-11-05", 0.4, 1.2),
      run("2026-11-06", 0, 20),
    ];
    expect(
      runRecords(settings, records).map(({ key, date }) => [key, date]),
    ).toEqual([["5-10", "2026-11-03"]]);
  });

  test("a run counts in the range its shown distance falls in, and the first run at a pace keeps the record", () => {
    const records = [
      run("2026-11-03", 4.996, 25),
      run("2026-11-05", 5, 25),
      run("2026-11-07", 7, 35),
    ];
    expect(
      runRecords(settings, records).map(({ key, date, detail }) => [
        key,
        date,
        detail,
      ]),
    ).toEqual([["5-10", "2026-11-03", "5 km in 25:00 · Tue 3 Nov"]]);
  });

  test("no runs, no records", () => {
    expect(runRecords(settings, [])).toEqual([]);
  });

  test("easy run pace still keeps to the weeks Progress looks back over", () => {
    const records = [run("2026-01-05", 5, 30), run("2026-11-03", 5, 28)];
    expect(
      runPaces(settings, records, "2026-11-27").map(({ date }) => date),
    ).toEqual(["2026-11-03"]);
    expect(runRecords(settings, records).map(({ date }) => date)).toEqual([
      "2026-11-03",
    ]);
  });
});
