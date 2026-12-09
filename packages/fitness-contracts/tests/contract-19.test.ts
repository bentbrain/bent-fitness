import { describe, expect, test } from "bun:test";
import {
  defaultSettings,
  recordPlanChange,
  routineHistoryContract,
  routinesOn,
  scheduledFromStart,
  settingsSchema,
} from "../src/domain";
import type { RecordEntry, Routine, Settings } from "../src/domain";
import { appContract, requiredContract } from "../src/app";
import { weeklyPlan } from "../src/progress";
import { dayInfo } from "../src/week";

const today = "2026-12-09"; // a Wednesday
// Monday to Sunday: strength, run, strength, rest, strength, run, rest.
// Strength days take turns through Strength A and Strength B from the
// start date, so last Friday was A and this Monday B.
const lastFriday = "2026-12-04";
const monday = "2026-12-07";
const nextMonday = "2026-12-14";
const before: Settings = defaultSettings("2026-11-02", "UTC");
const [strengthA, strengthB] = before.routines as [Routine, Routine];
const strengthC: Routine = {
  id: "00000000-0000-4000-8000-00000000000c",
  name: "Strength C",
  exercises: strengthA.exercises,
};
const renamedB: Routine = { ...strengthB, name: "Strength B, heavier" };
const changes: [string, Routine[]][] = [
  ["edited", [strengthA, renamedB]],
  ["removed", [strengthA]],
  ["reordered", [strengthB, strengthA]],
  ["added", [strengthA, strengthB, strengthC]],
];
const routineOn = (settings: Settings, date: string) =>
  scheduledFromStart(settings, date).routine?.name;

describe("records contract 19", () => {
  test("declares the routines of earlier weeks", () => {
    expect(routineHistoryContract).toBe(19);
    expect(appContract).toBeGreaterThanOrEqual(routineHistoryContract);
    expect(routineOn(before, lastFriday)).toBe("Strength A");
    expect(routineOn(before, monday)).toBe("Strength B");
  });

  for (const [change, routines] of changes)
    test(`a past strength day keeps its routine when a routine is ${change}`, () => {
      const after: Settings = { ...before, routines };
      const saved = recordPlanChange(before, after, 19, today);
      expect(saved.planHistory).toEqual([
        {
          until: "2026-12-08",
          schedule: before.schedule,
          routines: before.routines,
        },
      ]);
      expect(saved.planChangedOn).toBe(today);
      expect(routineOn(saved, lastFriday)).toBe("Strength A");
      expect(routineOn(saved, monday)).toBe("Strength B");
      expect(routinesOn(saved, monday)).toEqual(before.routines);
      // Today and later take turns through the routines as they are now.
      expect(routinesOn(saved, today)).toEqual(routines);
      expect(routinesOn(saved, nextMonday)).toEqual(routines);
      expect(requiredContract(saved)).toBe(19);
      expect(settingsSchema.parse(saved)).toEqual(saved);
    });

  for (const [change, routines] of changes)
    test(`until Fitness stores 19, a ${change} routine changes past strength days as before`, () => {
      const after: Settings = { ...before, routines };
      const saved = recordPlanChange(before, after, 18, today);
      expect(saved.planHistory).toBeUndefined();
      expect(saved.planChangedOn).toBeUndefined();
      expect(scheduledFromStart(saved, monday)).toEqual(
        scheduledFromStart(after, monday),
      );
      expect(requiredContract(saved)).toBeLessThan(19);
    });

  test("Week and Progress show a missed strength day with the routine it had", () => {
    const after: Settings = { ...before, routines: [strengthA, renamedB] };
    const records = (settings: Settings): RecordEntry[] => [
      {
        id: "00000000-0000-4000-8000-000000000001",
        revision: 1,
        data: settings,
        updatedAt: "2026-12-09T08:00:00.000Z",
      },
    ];
    const kept = recordPlanChange(before, after, 19, today);
    const info = dayInfo(kept, new Map(), monday, today);
    expect(info.state).toBe("missed");
    expect(info.name).toBe("Strength B");
    const [lastWeek, thisWeek] = weeklyPlan(kept, records(kept), today, 2);
    expect(lastWeek?.days[4]?.sessions.map(({ name }) => name)).toEqual([
      "Strength A",
    ]);
    expect(thisWeek?.days[0]?.sessions.map(({ name }) => name)).toEqual([
      "Strength B",
    ]);
    expect(thisWeek?.days[4]?.sessions.map(({ name }) => name)).toEqual([
      "Strength B, heavier",
    ]);
    // Before 19, the same edit renames the missed day.
    const rewritten = recordPlanChange(before, after, 18, today);
    expect(dayInfo(rewritten, new Map(), monday, today).name).toBe(
      "Strength B, heavier",
    );
  });

  test("a week kept before 19 takes the routines of the next week that lists them", () => {
    // A run day added on 23 November, while Fitness stored 18.
    const withRun: Settings = {
      ...before,
      schedule: before.schedule.map((day, i) => (i === 3 ? "run" : day)),
    };
    const earlier = recordPlanChange(before, withRun, 18, "2026-11-23");
    expect(earlier.planHistory?.[0]).not.toHaveProperty("routines");
    expect(routinesOn(earlier, "2026-11-16")).toEqual(before.routines);
    // Removing Strength B once Fitness stores 19 keeps both routines for
    // every earlier date, the week kept before 19 included.
    const saved = recordPlanChange(
      earlier,
      { ...withRun, routines: [strengthA] },
      19,
      today,
    );
    expect(saved.planHistory?.map(({ until }) => until)).toEqual([
      "2026-11-22",
      "2026-12-08",
    ]);
    expect(routinesOn(saved, "2026-11-16")).toEqual(before.routines);
    expect(routineOn(saved, "2026-11-16")).toBe(
      routineOn(earlier, "2026-11-16"),
    );
    expect(routineOn(saved, monday)).toBe("Strength B");
    expect(routinesOn(saved, nextMonday)).toEqual([strengthA]);
  });

  test("a routine change on the day of a week kept before 19 keeps earlier routines", () => {
    // A run day added this morning, while Fitness stored 18, then Strength
    // B removed the same day once it stores 19.
    const withRun: Settings = {
      ...before,
      schedule: before.schedule.map((day, i) => (i === 3 ? "run" : day)),
    };
    const earlier = recordPlanChange(before, withRun, 18, today);
    expect(earlier.planHistory?.[0]).not.toHaveProperty("routines");
    const saved = recordPlanChange(
      earlier,
      { ...earlier, routines: [strengthA] },
      19,
      today,
    );
    expect(saved.planHistory).toEqual([
      {
        until: "2026-12-08",
        schedule: before.schedule,
        routines: before.routines,
      },
    ]);
    expect(saved.planChangedOn).toBe(today);
    expect(routineOn(saved, monday)).toBe("Strength B");
    expect(routinesOn(saved, today)).toEqual([strengthA]);
    // A later change the same day leaves that week as it is.
    const again = recordPlanChange(
      saved,
      { ...saved, routines: [strengthB] },
      19,
      today,
    );
    expect(again.planHistory).toEqual(saved.planHistory);
  });

  test("a second change on the same day replaces only the current routines", () => {
    const first = recordPlanChange(
      before,
      { ...before, routines: [strengthA, renamedB] },
      19,
      today,
    );
    const second = recordPlanChange(
      first,
      { ...first, routines: [strengthA] },
      19,
      today,
    );
    expect(second.planHistory).toEqual(first.planHistory);
    expect(routineOn(second, monday)).toBe("Strength B");
    expect(routinesOn(second, today)).toEqual([strengthA]);
  });

  test("other changes keep the routines without another week", () => {
    const saved = recordPlanChange(
      before,
      { ...before, calories: 2500 },
      19,
      today,
    );
    expect(saved.planHistory).toBeUndefined();
    // A change to the week alone keeps the routines that applied with it.
    const withRun: Settings = {
      ...before,
      schedule: before.schedule.map((day, i) => (i === 3 ? "run" : day)),
    };
    expect(recordPlanChange(before, withRun, 19, today).planHistory).toEqual([
      {
        until: "2026-12-08",
        schedule: before.schedule,
        routines: before.routines,
      },
    ]);
  });

  test("the routines continue the saved history, whatever the save sends", () => {
    const kept = recordPlanChange(
      before,
      { ...before, routines: [strengthA] },
      19,
      today,
    );
    const sent: Settings = {
      ...kept,
      calories: 2500,
      planHistory: kept.planHistory?.map((week) => ({
        ...week,
        routines: [strengthC],
      })),
    };
    expect(recordPlanChange(kept, sent, 19, today).planHistory).toEqual(
      kept.planHistory,
    );
    // A save that leaves the routines out of the history keeps them too.
    const dropped: Settings = {
      ...kept,
      calories: 2500,
      planHistory: kept.planHistory?.map(({ until, schedule }) => ({
        until,
        schedule,
      })),
    };
    expect(recordPlanChange(kept, dropped, 19, today).planHistory).toEqual(
      kept.planHistory,
    );
  });

  test("until Fitness stores 19, saves keep no routines in the history", () => {
    const kept = recordPlanChange(
      before,
      { ...before, routines: [strengthA] },
      19,
      today,
    );
    const saved = recordPlanChange(
      kept,
      { ...kept, calories: 2500 },
      18,
      today,
    );
    expect(saved.planHistory).toEqual([
      { until: "2026-12-08", schedule: before.schedule },
    ]);
    expect(requiredContract(saved)).toBe(16);
  });
});
