import { describe, expect, test } from "bun:test";
import {
  addDays,
  defaultSettings,
  maximumExtraSessions,
  maximumPlanHistory,
  planHistoryContract,
  recordBodyLimit,
  recordPlanChange,
  recordedTime,
  reorganiseDays,
  repeatingWeekOn,
  scheduledSessionsFromStart,
  settingsSchema,
  withRecordedAt,
  withSaveHistory,
} from "../src/domain";
import type { Entity, Exercise, RecordEntry, Settings } from "../src/domain";
import { appContract, requiredContract } from "../src/app";
import { weeklyPlan } from "../src/progress";
import { movedWeekDays, regularSessionChange } from "../src/week";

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
    expect(appContract).toBeGreaterThanOrEqual(planHistoryContract);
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
    expect(saved.planChangedOn).toBeUndefined();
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

describe("plan history across a change", () => {
  // Strength on Monday and Wednesday, taking turns through A and B.
  const twoDays: Settings = {
    ...before,
    schedule: ["strength", "rest", "strength", "rest", "rest", "rest", "rest"],
  };
  const threeDays: Settings = {
    ...twoDays,
    schedule: [
      "strength",
      "strength",
      "strength",
      "rest",
      "rest",
      "rest",
      "rest",
    ],
  };
  const routineOn = (settings: Settings, date: string) =>
    scheduledSessionsFromStart(settings, date)[0]?.routine?.name;

  test("strength days keep taking turns after the week changes", () => {
    expect(routineOn(twoDays, "2026-12-07")).toBe("Strength A");
    expect(routineOn(twoDays, today)).toBe("Strength B");
    // On Wednesday, Tuesday becomes a strength day.
    const saved = recordPlanChange(twoDays, threeDays, 16, today);
    expect(routineOn(saved, "2026-12-07")).toBe("Strength A");
    expect(routineOn(saved, "2026-12-08")).toBeUndefined();
    expect(routineOn(saved, today)).toBe("Strength B");
    expect(routineOn(saved, "2026-12-14")).toBe("Strength A");
    expect(routineOn(saved, "2026-12-15")).toBe("Strength B");
    expect(routineOn(saved, "2026-12-16")).toBe("Strength A");
    // Without history, every date counts with the current week as before.
    expect(routineOn(threeDays, "2026-12-14")).toBe(
      routineOn({ ...saved, planHistory: undefined }, "2026-12-14"),
    );
    // Dates before the start date still count back from it.
    expect(routineOn(saved, "2026-10-26")).toBe(
      routineOn(twoDays, "2026-10-26"),
    );
  });

  const queued = { queued: true };
  const untils = (settings: Settings) =>
    settings.planHistory?.map(({ until }) => until);

  test("a change queued on an earlier day keeps the date it was made", () => {
    // Made offline on Monday, sent on Wednesday.
    const device = recordPlanChange(before, withThursdayRun, 16, "2026-12-07");
    expect(device.planChangedOn).toBe("2026-12-07");
    expect(requiredContract({ ...before, planChangedOn: today })).toBe(16);
    const saved = recordPlanChange(before, device, 16, today, queued);
    expect(untils(saved)).toEqual(["2026-12-06"]);
    expect(saved.planChangedOn).toBe("2026-12-07");
    // A second change queued on Tuesday follows it.
    const next = recordPlanChange(
      device,
      { ...device, schedule: before.schedule },
      16,
      "2026-12-08",
    );
    expect(untils(recordPlanChange(saved, next, 16, today, queued))).toEqual([
      "2026-12-06",
      "2026-12-07",
    ]);
    // A save that isn't from a device's queue, such as an accepted
    // assistant plan, takes effect today, whatever date it carries.
    expect(untils(recordPlanChange(before, device, 16, today))).toEqual([
      "2026-12-08",
    ]);
    expect(
      untils(
        recordPlanChange(
          saved,
          { ...saved, schedule: before.schedule },
          16,
          today,
        ),
      ),
    ).toEqual(["2026-12-06", "2026-12-08"]);
  });

  test("a run day added and removed offline on one day leaves past dates as they were", () => {
    // On Thursday, offline, a run is added to Thursday and removed again.
    const thursday = "2026-12-03";
    const added = recordPlanChange(before, withThursdayRun, 16, thursday);
    const removed = recordPlanChange(
      added,
      { ...added, schedule: before.schedule },
      16,
      thursday,
    );
    expect(untils(removed)).toEqual(["2026-12-02"]);
    // Both arrive on Monday.
    const monday = "2026-12-07";
    const first = recordPlanChange(before, added, 16, monday, queued);
    const second = recordPlanChange(first, removed, 16, monday, queued);
    expect(untils(second)).toEqual(["2026-12-02"]);
    expect(second.planChangedOn).toBe(thursday);
    for (const date of ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"])
      expect(types(second, date)).toEqual(types(before, date));
  });

  test("a queued change keeps its date when the device dropped the oldest week", () => {
    const full: Settings = {
      ...before,
      planHistory: Array.from({ length: maximumPlanHistory }, (_, i) => ({
        until: addDays("2020-01-01", i),
        schedule: before.schedule,
      })),
    };
    const device = recordPlanChange(full, withThursdayRun, 16, "2026-12-03");
    expect(device.planHistory).toHaveLength(maximumPlanHistory);
    const saved = recordPlanChange(full, device, 16, "2026-12-07", queued);
    expect(saved.planHistory?.at(-1)?.until).toBe("2026-12-02");
    expect(saved.planHistory?.[0]?.until).toBe("2020-01-02");
  });

  test("a queued date can't be after today or before the current week took effect", () => {
    const change = (planChangedOn: string, from: Settings = before) =>
      recordPlanChange(
        from,
        {
          ...from,
          schedule: withThursdayRun.schedule,
          planChangedOn,
        },
        16,
        today,
        queued,
      );
    expect(untils(change("2026-12-10"))).toEqual(["2026-12-08"]);
    // Before any date of the plan, the week it replaces would apply on no
    // date, so it would be lost.
    expect(untils(change("2026-10-01"))).toEqual(["2026-12-08"]);
    // Before the current week took effect.
    const kept = recordPlanChange(before, withThursdayRun, 16, "2026-12-07");
    const back = recordPlanChange(
      kept,
      { ...kept, schedule: before.schedule, planChangedOn: "2026-12-05" },
      16,
      today,
      queued,
    );
    expect(untils(back)).toEqual(["2026-12-06", "2026-12-08"]);
    expect(back.planChangedOn).toBe(today);
  });

  test("dropping the oldest weeks keeps the routines on the weeks that stay", () => {
    // A hundred weeks that alternate two and three strength days.
    const start = "2025-01-06"; // a Monday
    const full: Settings = {
      ...twoDays,
      startDate: start,
      planHistory: Array.from({ length: maximumPlanHistory }, (_, i) => ({
        until: addDays(start, 7 * (i + 1) - 1),
        schedule: (i % 2 ? threeDays : twoDays).schedule,
      })),
    };
    const changed = recordPlanChange(
      full,
      { ...full, schedule: threeDays.schedule },
      16,
      today,
    );
    expect(changed.planHistory).toHaveLength(maximumPlanHistory);
    expect(changed.planHistory?.[0]?.until).toBe(addDays(start, 13));
    expect(changed.droppedStrengthDays).toEqual({
      startDate: start,
      until: addDays(start, 6),
      count: 2,
    });
    expect(
      requiredContract({
        ...twoDays,
        droppedStrengthDays: changed.droppedStrengthDays,
      }),
    ).toBe(16);
    for (let day = 7; day < 700; day += 1) {
      const date = addDays(start, day);
      expect(routineOn(changed, date)).toBe(routineOn(full, date));
    }
    // From another start date the count no longer applies.
    const moved = { ...changed, startDate: addDays(start, 1) };
    expect(routineOn(moved, addDays(start, 15))).toBe(
      routineOn(
        { ...moved, droppedStrengthDays: undefined },
        addDays(start, 15),
      ),
    );
  });

  test("earlier weeks don't count toward the size an edit may reach", () => {
    // Long names in four-byte characters make each earlier week large.
    const wide = (length: number) => "\u{1D4E7}".repeat(length);
    const run = {
      name: wide(160),
      steps: Array.from({ length: 40 }, () => ({
        name: wide(80),
        metric: "time" as const,
        target: 60,
      })),
    };
    const weeklyRuns = Object.fromEntries(
      [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ].map((day) => [day, run]),
    );
    const settings = settingsSchema.parse({
      ...before,
      extraSessions: {
        [today]: [{ id: crypto.randomUUID(), type: "run", run }],
      },
    });
    const large: Settings = {
      ...settings,
      planHistory: Array.from({ length: maximumPlanHistory }, (_, i) => ({
        until: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
        schedule: before.schedule,
        weeklyRuns,
      })),
    };
    expect(
      new TextEncoder().encode(JSON.stringify(large)).length,
    ).toBeGreaterThan(recordBodyLimit);
    // An edit validates, and the save keeps the newest weeks that fit.
    expect(settingsSchema.safeParse({ ...large, calories: 2600 }).success).toBe(
      true,
    );
    const saved = recordPlanChange(
      large,
      { ...large, calories: 2600 },
      16,
      today,
    );
    expect(saved.planHistory?.length).toBeLessThan(maximumPlanHistory);
    expect(saved.planHistory?.at(-1)).toEqual(large.planHistory?.at(-1));
    expect(
      new TextEncoder().encode(JSON.stringify(saved)).length,
    ).toBeLessThanOrEqual(recordBodyLimit - 1024);
  });
});

describe("plan history at the edges of a plan", () => {
  const queued = { queued: true };
  const untils = (settings: Settings) =>
    settings.planHistory?.map(({ until }) => until);
  const bytes = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value)).length;

  test("a change queued on the plan's first day takes effect that day", () => {
    const monday = "2026-12-07";
    const starting: Settings = { ...before, startDate: monday };
    const device = recordPlanChange(
      starting,
      { ...starting, schedule: withThursdayRun.schedule },
      16,
      monday,
    );
    expect(device.planChangedOn).toBe(monday);
    const saved = recordPlanChange(starting, device, 16, today, queued);
    // The week it replaced applied on no date, so Fitness keeps none.
    expect(saved.planHistory).toBeUndefined();
    expect(saved.planChangedOn).toBe(monday);
    expect(types(saved, "2026-12-08")).toEqual(
      types(withThursdayRun, "2026-12-08"),
    );
    // The same holds when the change brings the start date forward to that
    // day.
    const upcoming: Settings = { ...before, startDate: nextThursday };
    const moved = recordPlanChange(
      upcoming,
      { ...withThursdayRun, startDate: monday, planChangedOn: monday },
      16,
      today,
      queued,
    );
    expect(moved.planHistory).toBeUndefined();
    expect(moved.planChangedOn).toBe(monday);
  });

  test("changes queued before and on the plan's first day keep their order", () => {
    const sunday = "2026-12-06";
    const monday = "2026-12-07";
    const starting: Settings = { ...before, startDate: monday };
    const week = (monday: Settings["schedule"][number]) =>
      [monday, ...before.schedule.slice(1)] as Settings["schedule"];
    // On Sunday Monday becomes a rest day, and on Monday a run day.
    const rested = recordPlanChange(
      starting,
      { ...starting, schedule: week("rest") },
      16,
      sunday,
    );
    expect(rested.planChangedOn).toBe(monday);
    const ran = recordPlanChange(
      rested,
      { ...rested, schedule: week("run") },
      16,
      monday,
    );
    // Both arrive on Wednesday.
    const first = recordPlanChange(starting, rested, 16, today, queued);
    const second = recordPlanChange(first, ran, 16, today, queued);
    expect(second.planHistory).toBeUndefined();
    expect(second.planChangedOn).toBe(monday);
    expect(types(second, monday)).toEqual(["run"]);
    expect(types(second, "2026-12-08")).toEqual(types(starting, "2026-12-08"));
  });

  test("a week set before the plan starts moves with an earlier start date", () => {
    const monday = "2026-12-07";
    const starting: Settings = { ...before, startDate: "2026-12-10" };
    const set = recordPlanChange(
      starting,
      { ...starting, schedule: withThursdayRun.schedule },
      16,
      monday,
    );
    expect(set.planChangedOn).toBe("2026-12-10");
    // The same day, the plan starts on Monday instead.
    const moved = recordPlanChange(
      set,
      { ...set, startDate: monday },
      16,
      monday,
    );
    expect(moved.planChangedOn).toBe(monday);
    // On Tuesday, Mondays become rest days. Monday keeps its strength session.
    const rested = recordPlanChange(
      moved,
      {
        ...moved,
        schedule: [
          "rest",
          ...withThursdayRun.schedule.slice(1),
        ] as Settings["schedule"],
      },
      16,
      "2026-12-08",
    );
    expect(untils(rested)).toEqual([monday]);
    expect(types(rested, monday)).toEqual(["strength"]);
    expect(settingsSchema.parse(rested)).toEqual(rested);
    // A kept week still covers its dates when the start date moves earlier.
    const kept: Settings = {
      ...before,
      startDate: "2026-12-01",
      planHistory: [{ until: "2026-11-15", schedule: before.schedule }],
      planChangedOn: "2026-11-16",
    };
    expect(
      recordPlanChange(kept, { ...kept, startDate: "2026-11-02" }, 16, today)
        .planChangedOn,
    ).toBe("2026-11-16");
  });

  test("dropping earlier weeks doesn't hide a move from the week's activity check", () => {
    const history: Settings = {
      ...before,
      planHistory: [
        { until: "2026-11-08", schedule: withThursdayRun.schedule },
        { until: "2026-11-15", schedule: before.schedule },
      ],
      planChangedOn: "2026-11-16",
    };
    const moved = reorganiseDays(history, today, nextThursday, today, []);
    const days = movedWeekDays(history, moved);
    expect(days).toContain(today);
    // The save drops the oldest week to make room.
    const trimmed: Settings = {
      ...moved,
      planHistory: moved.planHistory?.slice(1),
      droppedStrengthDays: {
        startDate: before.startDate,
        until: "2026-11-08",
        count: 4,
      },
    };
    expect(movedWeekDays(history, trimmed)).toEqual(days);
    // Resting a strength day stays a change to one regular session.
    const friday = "2026-12-11";
    const restedFriday: Settings = {
      ...history,
      dayPlans: { [friday]: { type: "rest", routine: null } },
    };
    expect(regularSessionChange(history, restedFriday)).toEqual({
      date: friday,
      operation: "remove",
    });
    expect(
      regularSessionChange(history, {
        ...restedFriday,
        planHistory: history.planHistory?.slice(1),
      }),
    ).toEqual({ date: friday, operation: "remove" });
  });

  test("a plan near the size limit stays editable once it keeps plan dates", () => {
    // Added runs fill the plan to just under the size an edit may reach.
    // Fewer bytes under it than an empty list of earlier weeks takes.
    const target = recordBodyLimit - 1024 - 4;
    const step = (length: number) => ({
      name: "x".repeat(length),
      metric: "time" as const,
      target: 60,
    });
    const run = (steps: ReturnType<typeof step>[]) => ({
      id: crypto.randomUUID(),
      type: "run" as const,
      run: { name: "Long run", steps },
    });
    const extraSessions: NonNullable<Settings["extraSessions"]> = {};
    const filled = () => ({ ...before, extraSessions });
    // Count each addition's bytes rather than measure the whole plan again.
    let size = bytes(filled());
    let date = "2026-01-05";
    const add = (session: ReturnType<typeof run>) => {
      const sessions = extraSessions[date];
      if (sessions) size += bytes(session) + 1;
      else
        size +=
          bytes({ [date]: [session] }) -
          2 +
          (Object.keys(extraSessions).length ? 1 : 0);
      (extraSessions[date] ??= []).push(session);
      if (extraSessions[date].length === maximumExtraSessions)
        date = addDays(date, 1);
    };
    // Whole runs first, then single steps, then longer step names.
    const steps = () => Array.from({ length: 40 }, () => step(60));
    const full = bytes(run(steps()));
    while (size + 2 * full < target) add(run(steps()));
    const padded: ReturnType<typeof step>[] = [];
    let last = run([]);
    add(last);
    while (size + 300 < target) {
      if (last.run.steps.length === 40) add((last = run([])));
      const next = step(60);
      size += bytes(next) + (last.run.steps.length ? 1 : 0);
      last.run.steps.push(next);
      padded.push(next);
    }
    let remaining = target - size;
    for (const next of padded.toReversed()) {
      const extra = Math.min(20, remaining);
      next.name += "x".repeat(extra);
      remaining -= extra;
    }
    const large = settingsSchema.parse(filled());
    expect(bytes(large)).toBe(target);
    // After the raise, a change to the week dates the plan and drops the
    // week it replaced, which doesn't fit.
    const saved = recordPlanChange(
      large,
      { ...large, schedule: withThursdayRun.schedule },
      16,
      today,
    );
    expect(saved.planChangedOn).toBe(today);
    expect(saved.droppedStrengthDays?.until).toBe(addDays(today, -1));
    expect(bytes(saved)).toBeGreaterThan(recordBodyLimit - 1024);
    expect(bytes(saved)).toBeLessThan(recordBodyLimit - 512);
    expect(settingsSchema.safeParse(saved).success).toBe(true);
    const edited = recordPlanChange(
      saved,
      { ...saved, calories: 2600 },
      16,
      today,
    );
    expect(settingsSchema.safeParse(edited).success).toBe(true);
    // The dropped strength days can't grow without bound.
    expect(
      settingsSchema.safeParse({
        ...edited,
        droppedStrengthDays: {
          ...edited.droppedStrengthDays,
          count: 1_000_001,
        },
      }).success,
    ).toBe(false);
  });

  test("a plan without added sessions past the size limit doesn't grow", () => {
    // Escaped characters fill dated strength days to just under the most a
    // save can send.
    const escaped = (length: number) => "\u0001".repeat(length);
    const exercise = (fill: (length: number) => string, length: number) => ({
      ...before.routines[0]!.exercises[0]!,
      id: fill(length),
      name: fill(length),
    });
    const dayPlans: NonNullable<Settings["dayPlans"]> = {};
    const plan = (): Settings => ({ ...before, dayPlans });
    // Count each addition's bytes rather than measure the whole plan again.
    let size = bytes(plan());
    let date = "2026-01-05";
    const day = () => {
      const routine = { ...before.routines[0]!, exercises: [] as Exercise[] };
      const next = { type: "strength" as const, routine };
      size +=
        bytes({ [date]: next }) - 2 + (Object.keys(dayPlans).length ? 1 : 0);
      dayPlans[date] = next;
      date = addDays(date, 1);
      return routine;
    };
    let routine = day();
    const add = (next: Exercise) => {
      if (routine.exercises.length === 15) routine = day();
      size += bytes(next) + (routine.exercises.length ? 1 : 0);
      routine.exercises.push(next);
    };
    const full = exercise(escaped, 160);
    while (size + bytes(full) < recordBodyLimit - 600) add(full);
    const small = exercise((length) => "x".repeat(length), 40);
    while (size + 200 < recordBodyLimit - 500) add(small);
    const large = settingsSchema.parse(plan());
    expect(bytes(large)).toBe(size);
    expect(size).toBeGreaterThan(recordBodyLimit - 1024);
    expect(size).toBeLessThanOrEqual(recordBodyLimit - 500);
    // A change to the week keeps no earlier week or plan dates, so it's the
    // size it was before contract 16.
    const edited = { ...large, schedule: withThursdayRun.schedule };
    const saved = recordPlanChange(large, edited, 16, today);
    expect(saved.planHistory).toBeUndefined();
    expect(saved.planChangedOn).toBeUndefined();
    expect(saved.droppedStrengthDays).toBeUndefined();
    expect(bytes(saved)).toBe(
      bytes(recordPlanChange(large, edited, 15, today)),
    );
    expect(settingsSchema.safeParse(saved).success).toBe(true);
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

  test("times in other ISO forms compare as instants", () => {
    const at = (recordedAt: string): RecordEntry => ({
      id: "00000000-0000-4000-8000-000000000004",
      revision: 1,
      data: { ...run(), recordedAt },
      updatedAt: "2026-12-08T21:00:00.000Z",
    });
    expect(recordedTime(at("2026-12-08T09:00:00Z"))).toBe(
      "2026-12-08T09:00:00.000Z",
    );
    expect(
      recordedTime(at("2026-12-08T09:00:00Z")) <
        recordedTime(at("2026-12-08T09:00:00.100Z")),
    ).toBe(true);
    expect(
      withRecordedAt(
        { ...run(), recordedAt: "2026-12-08T09:00:00Z" },
        null,
        16,
        new Date(),
      ).recordedAt,
    ).toBe("2026-12-08T09:00:00.000Z");
  });
});
