import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type { Entity, Exercise, RecordEntry, Workout } from "../src/domain";
import { weeklyReview, weeklyReviewCopy } from "../src/weekly-review";

// Synthetic plan from Monday 2 Nov 2026: strength on Monday, Wednesday and
// Friday, runs on Tuesday and Saturday. Today is Wednesday 18 Nov, so last
// week runs from Monday 9 to Sunday 15 Nov.
const settings = defaultSettings("2026-11-02", "UTC");
const today = "2026-11-18";
const [routine] = settings.routines;
if (!routine) throw new Error("Expected a routine.");
const strength = routine;

const press = {
  id: "custom-press",
  name: "Press",
  sets: 1,
  min: 8,
  max: 12,
  mode: "reps",
  side: false,
  rest: 90,
} satisfies Exercise;

type Set = Workout["exercises"][number]["sets"][number];
const set = (loadKg: number, value: number): Set => ({
  loadKg,
  value,
  right: null,
  done: true,
  skipped: false,
  rir: 2,
  controlled: true,
});

let counter = 0;
const entry = (data: Entity, updatedAt = "2026-11-01T00:00:00.000Z") => ({
  id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`,
  revision: 1,
  updatedAt,
  data,
});

/** A finished workout of the press on `date`. */
function workout(date: string, loadKg: number, value: number): RecordEntry {
  const started = createWorkout(
    settings,
    { ...strength, exercises: [press] },
    date,
    false,
    [],
  );
  const finishedAt = `${date}T09:00:00.000Z`;
  return entry(
    {
      ...started,
      finishedAt,
      exercises: started.exercises.map((item) => ({
        ...item,
        sets: [set(loadKg, value)],
      })),
    },
    finishedAt,
  );
}

const run = (date: string, distanceKm: number, minutes: number) =>
  entry({ kind: "run", date, distanceKm, minutes, notes: "" });
const meal = (date: string, calories: number, protein: number) =>
  entry({ kind: "meal", date, name: "Meal", calories, protein });
const weighIn = (date: string, kg: number) =>
  entry({ kind: "weight", date, kg });

const pressRecord = workout("2026-11-09", 22.5, 10);
const records: RecordEntry[] = [
  workout("2026-11-02", 20, 10),
  run("2026-11-03", 5, 30),
  weighIn("2026-11-04", 81),
  weighIn("2026-11-06", 80.6),
  // Last week: a heavier press, a faster 5 km and a first 3 km run.
  pressRecord,
  run("2026-11-10", 5, 28),
  workout("2026-11-11", 20, 8),
  // Thursday is a rest day, so this run is added.
  run("2026-11-12", 3, 15),
  run("2026-11-14", 6, 36),
  meal("2026-11-09", 500, 30),
  meal("2026-11-09", 700, 40),
  meal("2026-11-11", 900, 50),
  meal("2026-11-15", 2100, 90),
  weighIn("2026-11-10", 80.4),
  weighIn("2026-11-13", 80),
  // This week counts toward neither.
  meal("2026-11-16", 3000, 150),
  weighIn("2026-11-16", 79),
  workout("2026-11-16", 30, 10),
];

const values = (review: ReturnType<typeof weeklyReview>) =>
  review.rows.map(({ label, value, notes }) => [
    label,
    value,
    notes.map(({ text, tone }) => `${text} (${tone})`),
  ]);

describe("weekly review", () => {
  test("reviews the last completed week: training, food, bodyweight and records", () => {
    const review = weeklyReview(settings, records, today);
    expect(review.monday).toBe("2026-11-09");
    expect(review.heading).toBe("Last week · 9 – 15 Nov");
    expect(review.empty).toBe(false);
    expect(values(review)).toEqual([
      [
        "Training",
        "4 of 5 planned done",
        ["1 not recorded (missed)", "1 added (muted)"],
      ],
      [
        "Food",
        "Logged on 3 of 7 days",
        ["Logged days average 1,400 kcal and 70 g protein (muted)"],
      ],
      [
        "Bodyweight",
        "80.2 kg average",
        ["2 weigh-ins (muted)", "−0.6 kg from the week before (muted)"],
      ],
      ["Records", "2 new records", []],
    ]);
    expect(
      review.records.map(({ name, value, day }) => [name, value, day]),
    ).toEqual([
      ["Press", "22.5 kg × 10", "Mon 9 Nov"],
      ["5–10 km run", "5:36 /km", "Tue 10 Nov"],
    ]);
    expect(review.rows[0]?.spoken).toBe(
      "Training: 4 of 5 planned done, 1 not recorded, 1 added",
    );
    expect(review.records[1]?.spoken).toBe(
      "Run of 5 to 10 kilometres: 5:36 per kilometre, 5 kilometres in 28 minutes on Tue 10 Nov",
    );
  });

  test("a met plan says so", () => {
    const review = weeklyReview(
      settings,
      [...records, workout("2026-11-13", 20, 10)],
      today,
    );
    expect(values(review)[0]).toEqual([
      "Training",
      "5 of 5 planned done",
      ["Plan met (done)", "1 added (muted)"],
    ]);
  });

  test("a corrected workout counts as corrected, and a tie keeps the earlier record", () => {
    if (pressRecord.data.kind !== "workout")
      throw new Error("Expected a workout.");
    const corrected = entry({
      kind: "workoutCorrection",
      workoutId: pressRecord.id,
      replacement: {
        ...pressRecord.data,
        exercises: pressRecord.data.exercises.map((item) => ({
          ...item,
          sets: [set(20, 10)],
        })),
      },
      reason: "Fixed the weight",
    });
    const review = weeklyReview(settings, [...records, corrected], today);
    expect(review.records.map(({ name }) => name)).toEqual(["5–10 km run"]);
  });

  test("a first session sets no record", () => {
    const review = weeklyReview(
      settings,
      [workout("2026-11-09", 22.5, 10), run("2026-11-10", 5, 28)],
      today,
    );
    expect(review.records).toEqual([]);
    expect(values(review)[3]).toEqual(["Records", "No new records", []]);
  });

  test("days without meals are left out of the averages, and a week without weigh-ins compares nothing", () => {
    const review = weeklyReview(
      settings,
      [meal("2026-11-12", 1800, 100), weighIn("2026-11-12", 80)],
      today,
    );
    expect(values(review).slice(1, 3)).toEqual([
      [
        "Food",
        "Logged on 1 of 7 days",
        ["Logged days average 1,800 kcal and 100 g protein (muted)"],
      ],
      ["Bodyweight", "80.0 kg average", ["1 weigh-in (muted)"]],
    ]);
  });

  test("weights follow the account's units", () => {
    const review = weeklyReview({ ...settings, units: "lb" }, records, today);
    expect(values(review)[2]).toEqual([
      "Bodyweight",
      "176.8 lb average",
      ["2 weigh-ins (muted)", "−1.3 lb from the week before (muted)"],
    ]);
  });

  test("a week with nothing planned or recorded is empty", () => {
    // The plan starts this week.
    const review = weeklyReview(
      { ...settings, startDate: "2026-11-16" },
      [],
      today,
    );
    expect(review.empty).toBe(true);
    expect(values(review)).toEqual([
      ["Training", "No sessions planned or recorded", []],
      ["Food", "No meals logged", []],
      ["Bodyweight", "No weigh-ins", []],
      ["Records", "No new records", []],
    ]);
    expect(weeklyReviewCopy.empty).toBe("Nothing planned or recorded.");
  });

  test("planned sessions without results are not recorded", () => {
    const review = weeklyReview(settings, [], today);
    expect(review.empty).toBe(false);
    expect(values(review)[0]).toEqual([
      "Training",
      "0 of 5 planned done",
      ["5 not recorded (missed)"],
    ]);
  });

  test("sessions before the plan start count as done with none planned", () => {
    const review = weeklyReview(
      settings,
      [run("2026-10-28", 5, 30)],
      "2026-11-04",
    );
    expect(review.heading).toBe("Last week · 26 Oct – 1 Nov");
    expect(review.empty).toBe(false);
    expect(values(review)[0]).toEqual([
      "Training",
      "1 session done",
      ["None planned (muted)"],
    ]);
  });

  test("a session in this week is never counted as not recorded last week", () => {
    // Today is Monday, so last week has ended and this week's sessions
    // are still to go.
    const review = weeklyReview(settings, records, "2026-11-16");
    expect(review.monday).toBe("2026-11-09");
    expect(values(review)[0]?.[1]).toBe("4 of 5 planned done");
  });
});
