import { describe, expect, test } from "bun:test";
import { addDays, completedActivity, exercises } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry, Settings, Workout } from "@bent/fitness-contracts/domain";
import { runSessions } from "@bent/fitness-contracts/week";
import { dailyWeights } from "@bent/fitness-contracts/progress";
import type { StrengthSeries } from "@bent/fitness-contracts/progress";
import { defaultSettings } from "@bent/fitness-contracts/domain";
import {
  applyText,
  changeSet,
  commitTyped,
  correctionInputLayout,
  fieldKey,
  fieldText,
  setKeys,
  without,
} from "../src/screens/progress/correction-inputs";
import {
  correctionStatus,
  correctionText,
  correctionsByWorkout,
  editStatus,
  finishedOriginals,
  groupByMonth,
  historyFacts,
  historyResultParams,
  runWithDetails,
  historySessions,
  openCorrection,
  otherCorrection,
  removalFor,
  removedWorkouts,
  sessionAdded,
  sessionLabel,
  setState,
  workoutSeconds,
} from "../src/screens/progress/history";
import { keyLifts, runPaceLift, runPaces } from "@bent/fitness-contracts/key-lifts";
import { createNotice } from "../src/screens/progress/notice";
import {
  bodyChart,
  chartScale,
  daysBetween,
  parseWeighIn,
  pointText,
  replacedWeighIn,
  shownWeight,
  strengthChange,
  strengthLabels,
  strengthSummary,
  trendText,
  weighInLabels,
  weighInOn,
  weightChange,
  weightLimits,
} from "../src/screens/progress/summary";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let revision = 0;
const entry = (n: number, data: Entity, updatedAt = "2026-11-01T00:00:00.000Z"): RecordEntry => ({
  id: id(n),
  revision: ++revision,
  data,
  updatedAt,
});

const found = exercises.find((e) => e.id === "squat");
if (!found) throw new Error("Missing exercise fixtures");
const squat = found;

function workout(date: string, loadKg = 10, finished = true, value = 10): Workout {
  return {
    kind: "workout",
    date,
    routineId: id(900),
    name: "Strength A",
    startedAt: `${date}T08:00:00.000Z`,
    finishedAt: finished ? `${date}T09:00:00.000Z` : null,
    notes: "",
    restUntil: null,
    exercises: [
      {
        prescription: squat,
        sets: Array.from({ length: squat.sets }, () => ({
          loadKg,
          value,
          right: null,
          done: true,
          skipped: false,
          rir: 2,
          controlled: true,
        })),
      },
    ],
  };
}
const run = (date: string): Entity => ({ kind: "run", date, minutes: 30, distanceKm: 5, notes: "" });
const weight = (date: string, kg: number): Entity => ({ kind: "weight", date, kg });

describe("progress summary", () => {
  test("formats weights", () => {
    expect(shownWeight(80, "kg")).toBe("80.0 kg");
    expect(shownWeight(80, "lb")).toBe("176.4 lb");
  });

  test("summarises strength by load or by reps", () => {
    const byLoad: StrengthSeries = {
      key: "squat:reps:single",
      name: "Goblet squat",
      mode: "reps",
      side: false,
      load: "dumbbell",
      points: [
        { date: "2026-11-02", loadKg: 10, value: 10 },
        { date: "2026-11-09", loadKg: 12.5, value: 8 },
      ],
    };
    const summary = strengthSummary(byLoad, "kg");
    expect(summary?.measure).toBe("Heaviest completed set, kg per dumbbell");
    expect(summary?.change).toBe("+2.5 kg");
    expect(summary?.values).toEqual([10, 12.5]);
    expect(summary?.chip).toBe("Reps · Per dumbbell");

    const [first] = byLoad.points;
    if (!first) throw new Error("The series has a first point.");
    const byReps: StrengthSeries = { ...byLoad, points: [first, { date: "2026-11-09", loadKg: 10, value: 12 }] };
    expect(strengthSummary(byReps, "kg")?.measure).toBe("Reps at 10 kg per dumbbell");
    expect(strengthSummary({ ...byReps, load: "barbell" }, "kg")).toMatchObject({
      measure: "Reps at 10 kg on the bar",
      chip: "Reps · Whole bar",
    });
    expect(strengthSummary(byReps, "kg")?.change).toBe("+2 reps");

    const hold: StrengthSeries = {
      key: "plank:seconds:single",
      name: "Forearm plank",
      mode: "seconds",
      side: true,
      load: "bodyweight",
      points: [
        { date: "2026-11-02", loadKg: 0, value: 30 },
        { date: "2026-11-09", loadKg: 0, value: 30 },
      ],
    };
    expect(strengthSummary(hold, "kg")?.change).toBe("No change");
    expect(strengthSummary(hold, "kg")?.chip).toBe("Timed · each side");
    expect(pointText({ date: "2026-11-02", loadKg: 0, value: 30 }, hold, "kg")).toBe("30 s each side");
    expect(strengthSummary({ ...hold, points: [] }, "kg")).toBeNull();
  });

  test("describes the weight trend", () => {
    expect(trendText({ change: null, comparedCount: 0 }, "kg")).toBe(
      "Record more than 7 weigh-ins to compare averages.",
    );
    expect(trendText({ change: -0.5, comparedCount: 1 }, "kg")).toBe("−0.5 kg compared with the 1 weigh-in before.");
    expect(trendText({ change: 0, comparedCount: 7 }, "kg")).toBe("±0.0 kg compared with the 7 weigh-ins before.");
  });

  test("key lifts show the latest best set, the change over 8 weeks and the run pace", () => {
    const settings = defaultSettings("2026-10-05", "UTC");
    const routine = settings.routines[1];
    if (!routine) throw new Error("Missing routine");
    const records = [
      entry(1, { ...workout("2026-09-01", 4), routineId: routine.id }),
      entry(2, { ...workout("2026-11-02", 10), routineId: routine.id }),
      entry(3, { ...workout("2026-11-20", 16), routineId: routine.id }),
      entry(4, { kind: "run", date: "2026-11-03", minutes: 32, distanceKm: 5, notes: "" }),
      entry(5, { kind: "run", date: "2026-11-25", minutes: 30, distanceKm: 5, notes: "" }),
    ];
    const lifts = keyLifts(settings, records, "2026-11-27");
    // The September session is outside the 8 weeks.
    expect(lifts[0]).toMatchObject({
      name: squat.name,
      kind: "b",
      value: "16 kg",
      change: { text: "↑6", better: true },
      values: [10, 16],
      spoken: `${squat.name}, 16 kilograms, up 6 kilograms in 8 weeks`,
    });
    // Faster is better, and the sparkline draws faster higher.
    expect(lifts[1]).toEqual({
      key: "run-pace",
      name: "Easy run pace",
      kind: "run",
      value: "6:00 /km",
      change: { text: "↓0:24", better: true },
      values: [-384, -360],
      spoken: "Easy run pace, 6:00 per kilometre, down 0:24 per kilometre in 8 weeks",
    });
    expect(runPaceLift(settings, [entry(6, run("2026-08-01"))], "2026-11-27")).toBeNull();
  });

  test("runs on the same day without a recorded time follow the order they were last saved", () => {
    const run = (minutes: number) => ({ kind: "run", date: "2026-11-25", minutes, distanceKm: 5, notes: "" }) as const;
    const later = entry(8, run(25), "2026-11-25T18:00:00.000Z");
    const earlier = entry(9, run(30), "2026-11-25T07:00:00.000Z");
    const settings = defaultSettings("2026-10-05", "UTC");
    expect(runPaces(settings, [later, earlier], "2026-11-27").map(({ id }) => id)).toEqual([earlier.id, later.id]);
  });

  test("editing an earlier run keeps it before a later run on the same day", () => {
    // 6:00 then 5:00 per km, recorded in that order: pace improved. Editing
    // the 6:00 run's notes saves it last but keeps its place.
    const run = (minutes: number, recordedAt: string) =>
      ({ kind: "run", date: "2026-11-25", minutes, distanceKm: 5, notes: "", recordedAt }) as const;
    const slow = entry(8, { ...run(30, "2026-11-25T06:00:00.000Z"), notes: "Windy" }, "2026-11-25T21:00:00.000Z");
    const fast = entry(9, run(25, "2026-11-25T18:00:00.000Z"), "2026-11-25T18:00:00.000Z");
    const settings = defaultSettings("2026-10-05", "UTC");
    expect(runPaces(settings, [fast, slow], "2026-11-27").map(({ id }) => id)).toEqual([slow.id, fast.id]);
    expect(runPaceLift(settings, [fast, slow], "2026-11-27")).toMatchObject({
      value: "5:00 /km",
      change: { text: "↓1:00", better: true },
    });
    // The Runs tab lists the later run first.
    expect(
      historySessions([slow, fast])
        .filter(({ data }) => data.kind === "run")
        .map(({ id }) => id),
    ).toEqual([fast.id, slow.id]);
  });

  test("run pace leaves out runs with set steps", () => {
    // Saturday 21 Nov is a run day; its dated plan has set steps.
    const threshold = {
      name: "Threshold: 3 x 8 min",
      steps: [{ name: "Threshold", metric: "time" as const, target: 480 }],
    };
    const settings: Settings = {
      ...defaultSettings("2026-10-05", "UTC"),
      dayPlans: { "2026-11-21": { type: "run", routine: null, run: threshold } },
    };
    const easy = entry(10, run("2026-11-17"));
    const hard = entry(11, run("2026-11-21"));
    expect(runPaces(settings, [easy, hard], "2026-11-27").map(({ id }) => id)).toEqual([easy.id]);
  });

  test("scales charts to their range", () => {
    const scale = chartScale([80, 82], 0.5);
    expect(scale.shift(80)).toBe(0.5);
    expect(scale.shift(82)).toBe(2.5);
    expect(scale.top).toBe(3);
    expect(daysBetween("2026-11-01", "2026-11-08")).toBe(7);
  });

  test("builds the bodyweight chart from the latest weigh-in per date", () => {
    const records = [
      entry(10, weight("2026-11-01", 80)),
      entry(11, weight("2026-11-02", 81)),
      entry(12, weight("2026-11-02", 82)),
      entry(13, weight("2026-11-03", 79)),
    ];
    const chart = bodyChart(dailyWeights(records));
    expect(chart.points.map((p) => p.kg)).toEqual([80, 82, 79]);
    expect(chart.trend.map((p) => p.kg)).toEqual([80, 81, 241 / 3]);
    expect(chart.trend.map((p) => p.count)).toEqual([1, 2, 3]);
    expect(chart.lowest).toBe(79);
    expect(chart.highest).toBe(82);
    expect(chart.average).toBe(241 / 3);
    expect(weighInOn(records, "2026-11-02")?.kg).toBe(82);
    expect(replacedWeighIn(records, "2026-11-02")).toBe(id(11));
    expect(bodyChart([]).average).toBeNull();
  });

  test("the bodyweight chart's first weigh-in averages the ones before it", () => {
    const daily = Array.from({ length: 61 }, (_, i) => ({
      id: id(i),
      date: addDays("2026-01-01", i),
      kg: 80 + (i % 2),
    }));
    const latest = bodyChart(daily);
    expect(latest.points).toHaveLength(60);
    // 2 Jan averages 1 Jan (80) and 2 Jan (81).
    expect(latest.trend[0]).toEqual({ date: "2026-01-02", kg: 80.5, count: 2 });
    expect(weighInLabels(latest.points, "kg", latest.trend)[0]?.detail).toBe("81.0 kg\nAverage of 2: 80.5 kg");
    expect(bodyChart(daily.slice(1)).trend[0]?.count).toBe(1);
    const month = bodyChart(daily, "4w");
    expect(month.points).toHaveLength(28);
    expect(month.trend[0]?.count).toBe(7);
    expect(bodyChart(daily, "all").points).toHaveLength(61);
    expect(month.average).toBe(latest.average);
  });

  test("checks typed weigh-ins", () => {
    expect(weightLimits("kg")).toEqual({ min: 20, max: 500 });
    expect(weightLimits("lb")).toEqual({ min: 44.1, max: 1102.3 });
    expect(parseWeighIn("2026-11-02", "", "kg")).toEqual({ error: "Enter a valid date and weight." });
    expect(parseWeighIn("2026-11-02", "12", "kg")).toEqual({ error: "Enter a weight from 20 to 500 kg." });
    expect(parseWeighIn("", "80", "kg")).toEqual({ error: "Enter a valid date and weight." });
    expect(parseWeighIn("2026-11-02", "80,5", "kg")).toEqual({
      data: { kind: "weight", date: "2026-11-02", kg: 80.5 },
    });
    const pounds = parseWeighIn("2026-11-02", "176.4", "lb");
    expect("data" in pounds && Math.round(pounds.data.kg * 10) / 10).toBe(80);
  });
});

describe("chart popovers", () => {
  const goblet: StrengthSeries = {
    key: "squat:reps:0",
    name: "Goblet squat",
    mode: "reps",
    side: false,
    load: "dumbbell",
    points: [
      { date: "2026-11-02", loadKg: 10, value: 8 },
      { date: "2026-11-04", loadKg: 12, value: 8 },
      { date: "2026-11-06", loadKg: 12, value: 10 },
      { date: "2026-11-09", loadKg: 12, value: 9 },
    ],
  };

  test("each session shows its best set and the change since the one before", () => {
    expect(strengthLabels(goblet, "kg")).toEqual([
      { title: "Mon 2 Nov", detail: "10 kg × 8\nFirst in this chart" },
      { title: "Wed 4 Nov", detail: "12 kg × 8\n+2 kg since Mon 2 Nov" },
      { title: "Fri 6 Nov", detail: "12 kg × 10\n+2 reps since Wed 4 Nov" },
      { title: "Mon 9 Nov", detail: "12 kg × 9\n−1 rep since Fri 6 Nov" },
    ]);
    expect(strengthLabels(goblet, "lb")[1]?.detail).toBe("26.46 lb × 8\n+4.41 lb since Mon 2 Nov");
  });

  test("timed and sided exercises say so, and an unchanged session says no change", () => {
    const plank: StrengthSeries = {
      key: "plank:seconds:0",
      name: "Plank",
      mode: "seconds",
      side: false,
      load: "bodyweight",
      points: [
        { date: "2026-11-02", loadKg: 0, value: 30 },
        { date: "2026-11-04", loadKg: 0, value: 45 },
        { date: "2026-11-06", loadKg: 0, value: 45 },
      ],
    };
    expect(strengthLabels(plank, "kg").map((label) => label.detail)).toEqual([
      "30 s\nFirst in this chart",
      "45 s\n+15 s since Mon 2 Nov",
      "45 s\nNo change since Wed 4 Nov",
    ]);
    expect(strengthLabels({ ...goblet, side: true }, "kg")[0]?.detail).toBe("10 kg × 8 each side\nFirst in this chart");
    expect(
      strengthChange(
        { date: "2026-11-02", loadKg: 12, value: 8 },
        { date: "2026-11-04", loadKg: 10, value: 12 },
        goblet,
        "kg",
      ),
    ).toBe("−2 kg");
  });

  test("each weigh-in shows its value, its average when charted and the change", () => {
    const points = [
      { date: "2026-11-02", kg: 80.5 },
      { date: "2026-11-03", kg: 80.25 },
      { date: "2026-11-05", kg: 81.2 },
    ];
    expect(
      weighInLabels(points, "kg", [
        { kg: 80.5, count: 1 },
        { kg: 80.375, count: 2 },
        { kg: 80.65, count: 3 },
      ]),
    ).toEqual([
      { title: "Mon 2 Nov", detail: "80.5 kg\nAverage of 1: 80.5 kg" },
      { title: "Tue 3 Nov", detail: "80.3 kg\nAverage of 2: 80.4 kg\n−0.3 kg since Mon 2 Nov" },
      { title: "Thu 5 Nov", detail: "81.2 kg\nAverage of 3: 80.7 kg\n+1.0 kg since Tue 3 Nov" },
    ]);
    expect(weighInLabels(points, "lb").map((label) => label.detail)).toEqual([
      "177.5 lb",
      "176.9 lb\n−0.6 lb since Mon 2 Nov",
      "179.0 lb\n+2.1 lb since Tue 3 Nov",
    ]);
    // The count comes with the average, so a chart's first weigh-in can
    // count the ones before it.
    const many = Array.from({ length: 9 }, (_, i) => ({ date: `2026-11-1${i}`, kg: 80 }));
    expect(
      weighInLabels(
        many,
        "kg",
        many.map(() => ({ kg: 80, count: 7 })),
      ).map((label) => label.detail.split("\n")[1]),
    ).toEqual(many.map(() => "Average of 7: 80.0 kg"));
  });

  test("weight changes carry a sign, and one that rounds away is no change", () => {
    expect(weightChange(0.44, "kg")).toBe("+0.4 kg");
    expect(weightChange(-1.25, "kg")).toBe("−1.3 kg");
    expect(weightChange(0.02, "kg")).toBe("No change");
    expect(weightChange(1, "lb")).toBe("+2.2 lb");
  });
});

describe("history", () => {
  test("opening the same result again sends a fresh focus request", () => {
    const first = historyResultParams(id(20));
    const repeated = historyResultParams(id(20));
    expect(first.recordId).toBe(repeated.recordId);
    expect(first.focusRequest).toBeDefined();
    expect(first.focusRequest).not.toBe(repeated.focusRequest);
    expect(historyResultParams().focusRequest).toBeUndefined();
  });

  test("only a run with stored details opens its results screen", () => {
    const plain = entry(30, run("2026-11-03"));
    const detailed = entry(31, {
      kind: "run",
      date: "2026-11-04",
      minutes: 30,
      distanceKm: 5,
      notes: "",
      details: { version: 3, movingSeconds: 1800 },
    });
    const lifted = entry(32, workout("2026-11-05"));
    const records = [plain, detailed, lifted];
    expect(runWithDetails(records, detailed.id)).toBe(detailed.id);
    expect(runWithDetails(records, plain.id)).toBeUndefined();
    expect(runWithDetails(records, lifted.id)).toBeUndefined();
    expect(runWithDetails(records, undefined)).toBeUndefined();
  });

  const original = entry(20, workout("2026-11-02"), "2026-11-02T09:00:00.000Z");
  const second = entry(21, workout("2026-11-02"), "2026-11-02T18:00:00.000Z");
  const easy = entry(22, run("2026-11-03"));
  const removedOne = entry(23, workout("2026-10-30"));
  const removal = entry(24, {
    kind: "workoutCorrection",
    workoutId: id(23),
    replacement: null,
    reason: "Removed from history",
  });
  const fix = entry(25, {
    kind: "workoutCorrection",
    workoutId: id(20),
    replacement: { ...workout("2026-11-01", 12), finishedAt: "2026-11-02T09:00:00.000Z" },
    reason: "Wrong weight",
  });
  const records = [original, second, easy, removedOne, removal, fix];

  test("groups corrected sessions by date, newest first", () => {
    const sessions = historySessions(records);
    expect(sessions.map((s) => s.id)).toEqual([id(22), id(21), id(20)]);
    expect(sessions.find((s) => s.id === id(20))?.data.date).toBe("2026-11-01");
    expect(groupByMonth(sessions, "2026-12-01").map((g) => [g.label, g.sessions.length])).toEqual([["November", 3]]);
    expect(
      groupByMonth([...sessions, entry(30, run("2025-12-30")) as never], "2026-12-01").map((g) => g.label),
    ).toEqual(["November", "December 2025"]);
    const runs = runSessions(defaultSettings("2026-10-05", "UTC"), records);
    expect(sessions[0] && sessionLabel(sessions[0], runs)).toBe("Easy run on Tue 3 Nov 2026");
  });

  test("rows show sets or distance, and mark added sessions", () => {
    const partial = workout("2026-11-02");
    const [first] = partial.exercises;
    if (!first) throw new Error("Missing exercise");
    const sets = first.sets.map((set, index) =>
      index === 0 ? { ...set, done: false, skipped: true } : index === 1 ? { ...set, done: false } : set,
    );
    expect(historyFacts({ ...partial, exercises: [{ ...first, sets }] })).toEqual({
      kind: "sets",
      done: sets.length - 2,
      total: sets.length,
    });
    expect(sets.map(setState).slice(0, 3)).toEqual(["skipped", "notRecorded", "done"]);
    expect(historyFacts({ kind: "run", date: "2026-11-03", minutes: 31.5, distanceKm: 5.234, notes: "" })).toEqual({
      kind: "run",
      km: 5.23,
      seconds: 1890,
    });
    expect(workoutSeconds(partial)).toBe(3600);
    expect(workoutSeconds({ ...partial, finishedAt: null })).toBeUndefined();
  });

  test("a session is added unless it fills a planned slot, as Week shows it", () => {
    // Plan from Monday 23 Nov 2026: runs on Tuesday and Saturday, nothing on Thursday.
    const plan = defaultSettings("2026-11-23", "UTC");
    const run = (n: number, date: string, recordedAt: string) =>
      entry(n, { kind: "run", date, minutes: 30, distanceKm: 5, notes: "", recordedAt });
    // The run History lists first on a day fills its planned run.
    const planned = run(400, "2026-12-01", "2026-12-01T18:00:00.000Z");
    const restDay = run(401, "2026-12-03", "2026-12-03T07:00:00.000Z");
    const extra = run(402, "2026-12-01", "2026-12-01T07:00:00.000Z");
    const sessions = [planned, restDay, extra];
    const activity = completedActivity(sessions);
    const added = (session: RecordEntry) => {
      const found = historySessions(sessions).find(({ id }) => id === session.id);
      if (!found) throw new Error("Missing session");
      return sessionAdded(plan, activity, found, "2026-12-04");
    };
    expect(added(planned)).toBe(false);
    expect(added(restDay)).toBe(true);
    expect(added(extra)).toBe(true);
  });

  test("lists removed workouts and builds removals", () => {
    expect(removedWorkouts(records).map((r) => r.original.id)).toEqual([id(23)]);
    const corrections = correctionsByWorkout(records);
    expect(corrections.get(id(20))?.id).toBe(id(25));
    const originals = finishedOriginals(records);
    const first = originals.get(id(20));
    if (!first) throw new Error("Missing original");
    const change = removalFor(first, corrections.get(id(20)));
    expect(change).toEqual({
      data: { kind: "workoutCorrection", workoutId: id(20), replacement: null, reason: "Removed from history" },
      id: id(25),
      revision: fix.revision,
    });
    const fresh = removalFor({ ...second, data: workout("2026-11-02") }, undefined);
    expect(fresh.id).toBeUndefined();
    expect(fresh.revision).toBe(0);
  });

  test("opens corrections from the saved correction or the original", () => {
    const first = finishedOriginals(records).get(id(20));
    if (!first) throw new Error("Missing original");
    const corrections = correctionsByWorkout(records);
    const opened = openCorrection(first, corrections.get(id(20)), () => id(99));
    expect(opened.version).toEqual({
      id: id(25),
      revision: fix.revision,
      data: fix.data.kind === "workoutCorrection" ? fix.data : null,
    });
    expect(opened.workout.date).toBe("2026-11-01");
    expect(opened.workout.finishedAt).toBeNull();
    expect(opened.reason).toBe("Wrong weight");
    const blank = openCorrection(first, undefined, () => id(99));
    expect(blank.version).toEqual({ id: id(99), revision: 0, data: null });
    expect(blank.workout.date).toBe("2026-11-02");
    expect(blank.reason).toBe("");
  });

  test("detects corrections changed or removed elsewhere", () => {
    const saved = fix.data.kind === "workoutCorrection" ? fix.data : null;
    const opened = { id: id(25), revision: fix.revision, data: saved };
    expect(correctionStatus(opened, { revision: fix.revision, data: saved }, undefined)).toBe("current");
    expect(correctionStatus(opened, { revision: fix.revision + 1, data: saved }, undefined)).toBe("changed");
    expect(correctionStatus(opened, { revision: fix.revision + 1, data: null }, undefined)).toBe("removed");
    expect(correctionStatus(opened, { revision: fix.revision, data: saved }, { id: id(30) })).toBe("changed");
    const fresh = { id: id(31), revision: 0, data: null };
    expect(correctionStatus(fresh, { revision: 0, data: null }, undefined)).toBe("current");
    expect(correctionStatus(fresh, { revision: 1, data: saved }, undefined)).toBe("changed");
    expect(editStatus(undefined, undefined)).toBe("current");
    expect(otherCorrection(records, id(20), id(31))?.id).toBe(id(25));
    expect(otherCorrection(records, id(20), id(25))).toBeUndefined();
    expect(correctionText(saved ?? undefined)).toBe("Sun 1 Nov 2026 · Wrong weight");
    expect(correctionText({ kind: "workoutCorrection", workoutId: id(20), replacement: null, reason: "x" })).toBe(
      "removed from History",
    );
  });
});

describe("correction inputs", () => {
  const draft: Workout = { ...workout("2026-11-02"), finishedAt: null };

  test("four inputs pair up below 360 points and stay narrow in one row from 360", () => {
    expect(correctionInputLayout(4, 320, false)).toBe("paired");
    expect(correctionInputLayout(4, 359, false)).toBe("paired");
    expect(correctionInputLayout(4, 360, false)).toBe("dense");
    expect(correctionInputLayout(4, 390, false)).toBe("dense");
    expect(correctionInputLayout(3, 320, false)).toBe("row");
    expect(correctionInputLayout(3, 390, false)).toBe("row");
    expect(correctionInputLayout(4, 390, true)).toBe("paired");
    expect(correctionInputLayout(3, 390, true)).toBe("paired");
  });

  test("shows typed text or the saved value", () => {
    const key = fieldKey(0, 0, "loadKg");
    expect(fieldText(draft, {}, key, "kg")).toBe("10");
    expect(fieldText(draft, {}, key, "lb")).toBe("22.05");
    expect(fieldText(draft, { [key]: { text: "20", units: "kg" } }, key, "lb")).toBe("44.09");
    expect(fieldText(draft, {}, "notes", "kg")).toBe("");
    expect(setKeys(1, 2)).toEqual(["1:2:loadKg", "1:2:value", "1:2:right", "1:2:rir"]);
  });

  test("validates typed values like the workout editor", () => {
    expect(applyText(draft, "0:0:value", "", "kg")).toBe("Enter reps as a number of 0 or more.");
    expect(applyText(draft, "0:0:value", "8.5", "kg")).toBe("Enter reps as a whole number.");
    expect(applyText(draft, "0:0:rir", "11", "kg")).toBe("Enter reps left as a whole number from 0 to 10.");
    expect(applyText(draft, "0:0:loadKg", "1001", "kg")).toBe("Enter a weight up to 1000 kg.");
    expect(applyText(draft, "0:0:value", "601", "kg")).toBe("Enter reps up to 600.");
    expect(applyText(draft, "9:0:value", "8", "kg")).toBeNull();
    const next = applyText(draft, "0:1:loadKg", "12,5", "kg");
    expect(typeof next === "object" && next?.exercises[0]?.sets[1]?.loadKg).toBe(12.5);
  });

  test("commits typed values and set actions", () => {
    const typed = {
      "0:0:value": { text: "12", units: "kg" as const },
      "0:1:value": { text: "abc", units: "kg" as const },
    };
    const blocked = commitTyped(draft, typed);
    expect(blocked).toEqual({ status: "invalid", errors: { "0:1:value": "Enter reps as a number of 0 or more." } });

    const one = commitTyped(draft, typed, { keys: setKeys(0, 0) });
    expect(one.status === "saved" && one.workout.exercises[0]?.sets[0]?.value).toBe(12);
    expect(one.status === "saved" && one.done).toEqual(["0:0:value"]);

    const skipped = commitTyped(draft, typed, {
      keys: setKeys(0, 1),
      dropInvalid: true,
      change: (w) => changeSet(w, 0, 1, { skipped: true, done: false }),
    });
    expect(skipped.status === "saved" && skipped.workout.exercises[0]?.sets[1]?.skipped).toBe(true);
    expect(skipped.status === "saved" && skipped.done).toEqual(["0:1:value"]);

    const zero = commitTyped(draft, { "0:0:value": { text: "0", units: "kg" } });
    expect(zero).toEqual({ status: "problem", message: "Enter a result for each completed set and both sides." });
    expect(without({ a: 1, b: 2 }, ["a"])).toEqual({ b: 2 });
  });
});

describe("history notice", () => {
  test("makes each message a new notice, repeats included, so History shows and announces it again", () => {
    const notice = createNotice();
    let calls = 0;
    const stop = notice.subscribe(() => calls++);
    notice.set("Restored Upper A.");
    const first = notice.get();
    expect(notice.get()).toBe(first);
    notice.set("Restored Upper A.");
    expect(notice.get()?.message).toBe("Restored Upper A.");
    expect(notice.get()).not.toBe(first);
    expect(calls).toBe(2);
    notice.set("Workout completed", "workout-a");
    notice.set("Workout completed", "workout-b");
    expect(notice.get()).toEqual({ message: "Workout completed", workoutId: "workout-b" });
    expect(calls).toBe(4);
    notice.set("");
    notice.set("");
    expect(notice.get()).toBeNull();
    expect(calls).toBe(5);
    stop();
    notice.set("Removed Upper A.");
    expect(calls).toBe(5);
  });
});
