import { describe, expect, test } from "bun:test";
import {
  addDays,
  completedActivity,
  defaultSettings,
  isWalk,
  regularSessionId,
  runSchema,
  walkContract,
} from "../src/domain";
import type { Entity, RecordEntry } from "../src/domain";
import { appContract, requiredContract } from "../src/app";
import { easyRuns } from "../src/key-lifts";
import { activityWords, editedRunLink, runSessions } from "../src/week";

type Run = Extract<Entity, { kind: "run" }>;
const settings = defaultSettings("2026-11-02", "UTC");
const monday = "2026-12-07";
// The default week plans a run on Tuesday and none on Thursday.
const tuesday = addDays(monday, 1);
const thursday = addDays(monday, 3);
const run = (extra: Partial<Run> = {}): Run => ({
  kind: "run",
  date: tuesday,
  minutes: 30,
  distanceKm: 5,
  notes: "",
  ...extra,
});
const walk = (extra: Partial<Run> = {}) => run({ activity: "walk", ...extra });
const record = (data: Entity): RecordEntry => ({
  id: crypto.randomUUID(),
  revision: 1,
  data,
  updatedAt: "2026-12-08T00:00:00.000Z",
});

describe("records contract 21", () => {
  test("stores a walk as a run outside the plan", () => {
    expect(appContract).toBeGreaterThanOrEqual(walkContract);
    expect(requiredContract(runSchema.parse(walk()))).toBe(walkContract);
    expect(requiredContract(run())).toBeLessThan(walkContract);
    expect(isWalk(walk())).toBe(true);
    expect(isWalk(run())).toBe(false);
    for (const link of [
      { planSessionId: regularSessionId },
      { unplanned: true as const },
    ])
      expect(runSchema.safeParse(walk(link)).success).toBe(false);
  });

  test("a walk completes nothing and stays out of run pace", () => {
    const recorded = record(walk());
    expect(completedActivity([recorded]).size).toBe(0);
    expect(easyRuns(settings, [recorded])).toEqual([]);
    expect(runSessions(settings, [recorded]).get(recorded.id)).toEqual({
      name: "Walk",
      structured: false,
    });
    // The same activity as a run counts for the day.
    const changed = record(run());
    expect(completedActivity([changed]).has(tuesday)).toBe(true);
    expect(easyRuns(settings, [changed])).toHaveLength(1);
  });

  test("a walk changed to a run links to that day's planned run", () => {
    const link = (previous: Run, date: string, activity: "run" | "walk") =>
      editedRunLink(settings, [], appContract, previous, { date, activity });
    expect(link(walk(), tuesday, "run")).toEqual({
      planSessionId: regularSessionId,
    });
    // Thursday plans no run, so the run is an added one.
    const added = link(walk({ date: thursday }), thursday, "run");
    expect(added.activity).toBeUndefined();
    expect(added.planSessionId).not.toBe(regularSessionId);
    expect(runSchema.safeParse(run({ date: thursday, ...added })).success).toBe(
      true,
    );
    // A run changed to a walk gives up its planned run.
    const planned = run({ planSessionId: regularSessionId });
    expect(link(planned, tuesday, "walk")).toEqual({ activity: "walk" });
    // An edit that keeps the run keeps its link while the date stays.
    expect(link(planned, tuesday, "run")).toEqual({
      planSessionId: regularSessionId,
    });
    expect(link(planned, thursday, "run")).toEqual({});
    expect(link(run({ unplanned: true }), tuesday, "run")).toEqual({
      unplanned: true,
    });
  });

  test("names the activity", () => {
    expect(activityWords(walk()).edit).toBe("Edit walk");
    expect(activityWords(run()).edit).toBe("Edit run");
    expect(activityWords(undefined).noun).toBe("run");
  });
});
