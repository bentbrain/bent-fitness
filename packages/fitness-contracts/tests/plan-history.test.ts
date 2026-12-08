import { describe, expect, test } from "bun:test";
import {
  defaultSettings,
  maximumPlanHistory,
  planHistoryContract,
  recordPlanChange,
  recordedTime,
  repeatingWeekOn,
  scheduledSessionsFromStart,
  settingsSchema,
  withRecordedAt,
  withSaveHistory,
} from "../src/domain";
import type { Entity, RecordEntry, Settings } from "../src/domain";
import { appContract, requiredContract } from "../src/app";
import { weeklyPlan } from "../src/progress";

const today = "2026-12-09"; // a Wednesday
const lastThursday = "2026-12-03";
const nextThursday = "2026-12-10";
const before: Settings = {
  ...defaultSettings("2026-11-02", "UTC"),
  // Monday to Sunday: strength, run, strength, rest, strength, run, rest.
};
/** The same plan with Thursday as a run day. */
const withThursdayRun: Settings = {
  ...before,
  schedule: before.schedule.map((day, i) => (i === 3 ? "run" : day)),
};
const types = (settings: Settings, date: string) =>
  scheduledSessionsFromStart(settings, date).map(({ type }) => type);

describe("plan history", () => {
  test("records contract 16 declares the plan history", () => {
    expect(planHistoryContract).toBe(16);
    expect(appContract).toBe(planHistoryContract);
  });

  test("adding a run day keeps last week's sessions", () => {
    // Without history the new week rewrites last Thursday.
    expect(types(withThursdayRun, lastThursday)).toEqual(["run"]);
    const saved = recordPlanChange(before, withThursdayRun, 16, today);
    expect(saved.planHistory).toEqual([
      { until: "2026-12-08", schedule: before.schedule },
    ]);
    expect(types(saved, lastThursday)).toEqual([]);
    // Today and later follow the new week.
    expect(types(saved, today)).toEqual(["strength"]);
    expect(types(saved, nextThursday)).toEqual(["run"]);
    expect(repeatingWeekOn(saved, "2026-12-08").schedule).toEqual(
      before.schedule,
    );
    expect(repeatingWeekOn(saved, today).schedule).toEqual(
      withThursdayRun.schedule,
    );
    expect(requiredContract(saved)).toBe(16);
    expect(settingsSchema.parse(saved)).toEqual(saved);
  });

  test("weeklyPlan counts past weeks from the plan that applied then", () => {
    const saved = recordPlanChange(before, withThursdayRun, 16, today);
    const records: RecordEntry[] = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        revision: 1,
        data: saved,
        updatedAt: "2026-12-09T08:00:00.000Z",
      },
    ];
    const [past, current] = weeklyPlan(saved, records, today, 2);
    expect(past?.totals.planned).toBe(5);
    expect(past?.days[3]?.sessions).toEqual([]);
    expect(current?.totals.planned).toBe(6);
    const [rewritten] = weeklyPlan(withThursdayRun, records, today, 2);
    expect(rewritten?.totals.planned).toBe(6);
  });

  test("a plan without history has always followed its current week", () => {
    expect(before.planHistory).toBeUndefined();
    expect(repeatingWeekOn(before, "2026-11-05")).toBe(before);
    expect(types(before, lastThursday)).toEqual([]);
  });

  test("Fitness keeps no history until it stores records contract 16", () => {
    const saved = recordPlanChange(before, withThursdayRun, 15, today);
    expect(saved.planHistory).toBeUndefined();
    expect(requiredContract(saved)).toBeLessThan(16);
    // A save can't add history to a contract 15 record either.
    const sent = { ...withThursdayRun, planHistory: [] as never };
    expect(recordPlanChange(before, sent, 15, today)).not.toHaveProperty(
      "planHistory",
    );
  });

  test("history continues the saved one, whatever the save sends", () => {
    const first = recordPlanChange(before, withThursdayRun, 16, today);
    const rewritten: Settings = {
      ...first,
      calories: 2500,
      planHistory: [{ until: "2026-11-10", schedule: Array(7).fill("rest") }],
    };
    expect(recordPlanChange(first, rewritten, 16, today).planHistory).toEqual(
      first.planHistory,
    );
    const dropped: Settings = { ...first, calories: 2500 };
    delete dropped.planHistory;
    expect(recordPlanChange(first, dropped, 16, today).planHistory).toEqual(
      first.planHistory,
    );
  });

  test("a second change on the same day replaces only the current week", () => {
    const first = recordPlanChange(before, withThursdayRun, 16, today);
    const second = recordPlanChange(
      first,
      { ...first, schedule: before.schedule.map(() => "run" as const) },
      16,
      today,
    );
    expect(second.planHistory).toEqual(first.planHistory);
    // The next day keeps the week that applied today.
    const third = recordPlanChange(second, first, 16, nextThursday);
    expect(third.planHistory).toEqual([
      ...first.planHistory!,
      { until: today, schedule: second.schedule },
    ]);
    expect(types(third, today)).toEqual(["run"]);
    expect(types(third, lastThursday)).toEqual([]);
    expect(types(third, nextThursday)).toEqual(["run"]);
  });

  test("weekly runs are part of the week a change keeps", () => {
    const hills = {
      name: "Hills",
      steps: [{ name: "Climb", metric: "time" as const, target: 60 }],
    };
    const planned = settingsSchema.parse({
      ...before,
      weeklyRuns: { Tuesday: hills },
    });
    expect(scheduledSessionsFromStart(planned, "2026-12-01")[0]?.run).toEqual(
      hills,
    );
    const saved = recordPlanChange(planned, before, 16, today);
    expect(saved.planHistory?.[0]?.weeklyRuns).toEqual({ Tuesday: hills });
    // Last Tuesday keeps its hill run; next Tuesday is an easy run.
    expect(scheduledSessionsFromStart(saved, "2026-12-01")[0]?.run).toEqual(
      hills,
    );
    expect(
      scheduledSessionsFromStart(saved, "2026-12-15")[0]?.run,
    ).toBeUndefined();
  });

  test("a change before the plan starts keeps no history", () => {
    const starting = { ...before, startDate: today };
    const saved = recordPlanChange(
      starting,
      { ...withThursdayRun, startDate: today },
      16,
      today,
    );
    expect(saved.planHistory).toBeUndefined();
  });

  test("other changes keep no history", () => {
    const saved = recordPlanChange(
      before,
      { ...before, calories: 2600 },
      16,
      today,
    );
    expect(saved.planHistory).toBeUndefined();
    expect(recordPlanChange(null, withThursdayRun, 16, today)).toEqual(
      withThursdayRun,
    );
  });

  test("the oldest weeks go first once history is full", () => {
    const full: Settings = {
      ...before,
      planHistory: Array.from({ length: maximumPlanHistory }, (_, i) => ({
        until: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
        schedule: before.schedule,
      })),
    };
    const saved = recordPlanChange(
      full,
      { ...withThursdayRun, planHistory: full.planHistory },
      16,
      today,
    );
    expect(saved.planHistory).toHaveLength(maximumPlanHistory);
    expect(saved.planHistory?.[0]?.until).toBe("2020-01-02");
    expect(saved.planHistory?.at(-1)?.until).toBe("2026-12-08");
    expect(settingsSchema.safeParse(saved).success).toBe(true);
  });

  test("settings list earlier weeks oldest first, one for each date", () => {
    const entry = { until: "2026-11-10", schedule: before.schedule };
    expect(
      settingsSchema.safeParse({ ...before, planHistory: [entry, entry] })
        .success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({
        ...before,
        planHistory: [{ ...entry, until: "2026-11-20" }, entry],
      }).success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({ ...before, planHistory: [] }).success,
    ).toBe(false);
  });
});

describe("recorded runs", () => {
  const run = (notes = ""): Extract<Entity, { kind: "run" }> => ({
    kind: "run",
    date: "2026-12-08",
    minutes: 30,
    distanceKm: 5,
    notes,
  });
  const at = new Date("2026-12-08T09:00:00.000Z");

  test("a new run keeps the time it was first recorded", () => {
    const saved = withRecordedAt(run(), null, 16, at);
    expect(saved.recordedAt).toBe("2026-12-08T09:00:00.000Z");
    expect(requiredContract(saved)).toBe(16);
    // A run that arrives with its own time, such as from Apple Health, keeps it.
    const health = { ...run(), recordedAt: "2026-12-08T06:10:00.000Z" };
    expect(withRecordedAt(health, null, 16, at).recordedAt).toBe(
      "2026-12-08T06:10:00.000Z",
    );
  });

  test("an edit keeps the recorded time", () => {
    const first = withRecordedAt(run(), null, 16, at);
    const later = new Date("2026-12-08T20:00:00.000Z");
    const edited = withRecordedAt(
      { ...run("Felt easy"), recordedAt: later.toISOString() },
      first,
      16,
      later,
    );
    expect(edited.recordedAt).toBe(first.recordedAt);
    expect(edited.notes).toBe("Felt easy");
  });

  test("a run saved before contract 16 keeps its place when edited", () => {
    const edited = withRecordedAt(
      run("Felt easy"),
      run(),
      16,
      new Date("2026-12-08T20:00:00.000Z"),
      "2026-12-08T07:30:00.000Z",
    );
    expect(edited.recordedAt).toBe("2026-12-08T07:30:00.000Z");
  });

  test("Fitness keeps no recorded time until it stores records contract 16", () => {
    const saved = withRecordedAt(
      { ...run(), recordedAt: at.toISOString() },
      null,
      15,
      at,
    );
    expect(saved).not.toHaveProperty("recordedAt");
    expect(requiredContract(saved)).toBeLessThan(16);
  });

  test("withSaveHistory applies the run and settings rules", () => {
    expect(withSaveHistory(run(), null, 16, at)).toEqual({
      ...run(),
      recordedAt: at.toISOString(),
    });
    const settings = withSaveHistory(
      withThursdayRun,
      before,
      16,
      new Date(`${today}T10:00:00.000Z`),
    );
    expect(settings.kind === "settings" && settings.planHistory).toEqual([
      { until: "2026-12-08", schedule: before.schedule },
    ]);
    const weight: Entity = { kind: "weight", date: today, kg: 70 };
    expect(withSaveHistory(weight, null, 16, at)).toBe(weight);
  });

  test("runs on one date order by when they were recorded, not last saved", () => {
    // Two runs recorded at 6:00 and 5:00 per km, in that order. Editing the
    // first one's notes later doesn't move it after the second.
    const slow: RecordEntry = {
      id: "00000000-0000-4000-8000-000000000002",
      revision: 2,
      data: { ...run("Edited"), recordedAt: "2026-12-08T06:00:00.000Z" },
      updatedAt: "2026-12-08T21:00:00.000Z",
    };
    const fast: RecordEntry = {
      id: "00000000-0000-4000-8000-000000000003",
      revision: 1,
      data: { ...run(), recordedAt: "2026-12-08T18:00:00.000Z" },
      updatedAt: "2026-12-08T18:00:00.000Z",
    };
    const ordered = [fast, slow].sort((a, b) =>
      recordedTime(a).localeCompare(recordedTime(b)),
    );
    expect(ordered.map(({ id }) => id)).toEqual([slow.id, fast.id]);
    // A run without a recorded time keeps the order of its last save.
    const legacy: RecordEntry = {
      ...slow,
      data: run(),
      updatedAt: "2026-12-08T19:00:00.000Z",
    };
    expect(recordedTime(legacy)).toBe("2026-12-08T19:00:00.000Z");
  });
});
