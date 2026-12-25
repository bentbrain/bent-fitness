import { expect, test } from "bun:test";
import { HealthPage, requiredContract } from "@bent/fitness-contracts";
import {
  trainingRecords,
  createWorkout,
  defaultSettings,
  workoutSchema,
  healthFoodSchema,
  healthFoods,
  nutrientTotals,
  totals,
  type RecordEntry,
} from "@bent/fitness-contracts/domain";
import { exportEntries, importChanges } from "../src/logic/health-exchange";

const date = "2026-01-02";
const updatedAt = date + "T04:00:00.000Z";
const start = Date.parse(updatedAt);
const timezone = "Australia/Brisbane";
const record = (data: RecordEntry["data"]): RecordEntry => ({ id: crypto.randomUUID(), revision: 2, data, updatedAt });
const meal = record({ kind: "meal", date, name: "Porridge", protein: 18, calories: 313 });
const run = record({ kind: "run", date, minutes: 22, distanceKm: 4, notes: "Private note" });
const weight = record({ kind: "weight", date, kg: 78.43 });
test("exports recorded amounts only and keeps a stable ID across edits", () => {
  const entries = exportEntries([meal, weight, run], [], ["writeFood"], timezone);
  expect(entries).toEqual([
    {
      direction: "writeFood",
      id: meal.id,
      date,
      name: "Porridge",
      values: { calories: 313, protein: 18 },
      start,
      revision: 2,
    },
  ]);
  if (meal.data.kind !== "meal") throw Error();
  const edit = { ...meal, revision: 3, data: { ...meal.data, carbs: 35, fibre: 0 } };
  expect(exportEntries([edit], [], ["writeFood"], timezone)[0]).toMatchObject({
    id: meal.id,
    revision: 3,
    values: { calories: 313, protein: 18, carbs: 35, fibre: 0 },
  });
  expect(exportEntries([], [], ["writeFood"], timezone)).toEqual([]);
});
test("exports manual results without private notes or matched Health entries", () => {
  const directions = ["writeWeight", "writeRun"] as const;
  expect(exportEntries([weight, run], [run.id, weight.id], [...directions], timezone)).toEqual([]);
  const entries = exportEntries([weight, run], [], [...directions], timezone);
  expect(entries[0]).toMatchObject({ values: { kg: 78.43 } });
  expect(entries[1]).toMatchObject({ km: 4, seconds: 1320, start: start - 1320000 });
  expect(JSON.stringify(entries)).not.toContain("Private");
});
test("walks stay out of the runs saved to Health", () => {
  const walk = record({ kind: "run", activity: "walk", date, minutes: 30, distanceKm: 3, notes: "" });
  expect(exportEntries([walk], [], ["writeRun"], timezone)).toEqual([]);
});
const page = (sample: object) =>
  JSON.stringify({ added: [{ id: crypto.randomUUID(), start, ...sample }], removed: [], anchor: "next", more: false });
test("partial nutrient entries are grouped, counted once and never sent back", () => {
  const group = crypto.randomUUID();
  const protein = importChanges(page({ group, amount: 11 }), "protein", timezone);
  const fibre = importChanges(page({ group, amount: 3 }), "fibre", timezone);
  const imported = [...protein.added, ...fibre.added].map(({ data }) => record(data));
  expect(healthFoods(imported, date)).toMatchObject([
    { name: "Apple Health", amounts: { protein: 11, fibre: 3 }, summary: "11 g protein · 3 g fibre" },
  ]);
  expect(totals([meal, ...imported], date)).toEqual({ calories: 313, protein: 29 });
  expect(nutrientTotals(imported, date)).toMatchObject({
    meals: 1,
    fibre: { grams: 3, recorded: 1 },
    fat: { recorded: 0 },
  });
  expect(exportEntries(imported, [], ["writeFood"], timezone)).toEqual([]);
  expect(HealthPage.safeParse({ owner: "synthetic", timezone, added: protein.added, removed: [] }).success).toBe(true);
  expect(importChanges(page({ group, amount: 33 }), "protein", timezone, start - 1).future).toBe(true);
  expect(importChanges(page({ group, amount: -2 }), "fat", timezone).skipped).toBe(1);
});
test("strength summaries carry actual duration without making up exercises", () => {
  const result = importChanges(page({ duration: 1500, end: start + 1600000 }), "strength", timezone);
  const removed = [crypto.randomUUID()];
  expect(
    importChanges(JSON.stringify({ added: [], removed, anchor: "next", more: false }), "strength", timezone).removed,
  ).toEqual(removed);
  expect(result.added).toMatchObject([{ data: { kind: "workout", date, healthDuration: 1500, exercises: [] } }]);
  expect(HealthPage.safeParse({ owner: "synthetic", timezone, added: result.added, removed: [] }).success).toBe(true);
  expect(
    exportEntries(
      result.added.map(({ data }) => record(data)),
      [],
      ["writeStrength"],
      timezone,
    ),
  ).toEqual([]);
});

test("only timed sessions with completed sets export and corrections can remove them", () => {
  const settings = defaultSettings(date, timezone);
  const workout = createWorkout(settings, settings.routines[0]!, date, false, []);
  workout.startedAt = updatedAt;
  workout.finishedAt = new Date(start + 1800000).toISOString();
  const original = record(workout);
  const send = (entries: RecordEntry[]) => exportEntries(entries, [], ["writeStrength"], timezone);
  expect(send([original])).toEqual([]);
  workout.exercises[0]!.sets[0]!.done = true;
  const watch = (offset: number) =>
    record(
      importChanges(
        page({ start: start + offset, end: start + offset + 1800000, duration: 1800 }),
        "strength",
        timezone,
      ).added[0]!.data,
    );
  const matching = watch(90000);
  const separate = watch(1700000);
  expect(trainingRecords([matching, original, separate])).toEqual([original, separate]);
  expect(trainingRecords([matching])).toEqual([matching]);
  expect(send([original])).toEqual([
    { direction: "writeStrength", id: original.id, revision: 2, date, start, seconds: 1800 },
  ]);
  expect(
    send([
      original,
      record({ kind: "workoutCorrection", workoutId: original.id, reason: "Duplicate", replacement: null }),
    ]),
  ).toEqual([]);
  expect(send([record({ ...workout, date: "2026-01-01" })])).toEqual([]);
  expect(send([record({ ...workout, finishedAt: null })])).toEqual([]);
});
test("new records require contract 20 and preserve the normal workout and meal rules", () => {
  const food = { kind: "healthFood", date, group: crypto.randomUUID() };
  expect(healthFoodSchema.safeParse(food).success).toBe(false);
  expect(healthFoodSchema.safeParse({ ...food, protein: 0, carbs: 0 }).success).toBe(false);
  expect(requiredContract(healthFoodSchema.parse({ ...food, carbs: 0 }))).toBe(20);
  const summary = importChanges(page({ duration: 1500, end: start + 1600000 }), "strength", timezone).added[0]!.data;
  expect(requiredContract(summary)).toBe(20);
  expect(workoutSchema.safeParse({ ...summary, healthDuration: undefined }).success).toBe(false);
  expect(workoutSchema.safeParse({ ...summary, finishedAt: null }).success).toBe(false);
});
