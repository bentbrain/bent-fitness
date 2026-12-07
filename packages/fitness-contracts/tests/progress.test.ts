import { describe, expect, test } from "bun:test";
import {
  createWorkout,
  defaultSettings,
  regularSessionId,
} from "../src/domain";
import type { Entity, ExtraSession, RecordEntry } from "../src/domain";
import { sessionKinds, sessionMark } from "../src/logbook";
import {
  dayPlanDetail,
  dayPlanLabel,
  resultKindOf,
  weekPlanCount,
  weekPlanCountLabel,
  weekPlanDate,
  weekPlanDays,
  weekPlanHeadline,
  weekPlanLabel,
  weekPlanRowLabel,
  weeklyPlan,
} from "../src/progress";
import type { WeekPlan } from "../src/progress";
import { sessionKindName } from "../src/week";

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
  // Thursday 3 Dec. Week of 23 Nov: Strength A, Run and Strength B done,
  // Friday's workout removed and Saturday's run not recorded. Week of
  // 30 Nov: Strength B and a run done, Wednesday's Strength A not
  // recorded, and Friday and Saturday to go.
  const today = "2026-12-03";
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
  ];
  const states = (week: WeekPlan | undefined) =>
    week?.days.map((day) =>
      day.sessions.map(
        ({ kind, state, added }) =>
          `${sessionMark(kind)} ${state}${added ? " added" : ""}`,
      ),
    );

  test("each week lists its sessions by day from the plan start, oldest first", () => {
    const weeks = weeklyPlan(settings, records, today, 8);
    // Weeks before the plan start date have nothing in them, so the chart
    // starts at the plan.
    expect(weeks.map((week) => [week.monday, week.current])).toEqual([
      ["2026-11-23", false],
      ["2026-11-30", true],
    ]);
    expect(states(weeks[0])).toEqual([
      ["A done"],
      ["R done"],
      ["B done"],
      [],
      // The removed workout doesn't count.
      ["A notRecorded"],
      ["R notRecorded"],
      [],
    ]);
    expect(states(weeks[1])).toEqual([
      ["B done"],
      ["R done"],
      ["A notRecorded"],
      [],
      ["B planned"],
      ["R planned"],
      [],
    ]);
    expect(weeks[1]?.totals).toEqual({
      planned: 5,
      done: 2,
      notRecorded: 1,
      toGo: 2,
      added: 0,
      addedDone: 0,
    });
  });

  test("a week reads as a sentence, a count and a headline", () => {
    const [past, current] = weeklyPlan(settings, records, today, 2);
    expect(weekPlanLabel(current!)).toBe(
      "This week: 2 of 5 planned done, 1 not recorded, 2 to go",
    );
    expect(weekPlanLabel(past!)).toBe(
      "Week of 23 Nov: 3 of 5 planned done, 2 not recorded",
    );
    expect(weekPlanRowLabel(past!)).toBe("23 Nov");
    expect(weekPlanRowLabel(current!)).toBe("This week");
    expect(weekPlanCount(past!)).toEqual({ count: "3/5" });
    expect(weekPlanCountLabel(past!)).toBe("3 of 5 planned done");
    expect(weekPlanHeadline(current!)).toEqual({
      done: "2",
      of: "of 5 done",
      notRecorded: "1 not recorded",
      toGo: "2 to go",
    });
    expect(weekPlanDays(past!)).toBe(
      "Monday: Strength A, done. Tuesday: Easy run, done. Wednesday: Strength B, done. Friday: Strength A, not recorded. Saturday: Easy run, not recorded.",
    );
    expect(dayPlanLabel(past!.days[3]!)).toBe("Rest day");
    expect(weekPlanDate(past!, today)).toBe("2026-11-23");
    expect(weekPlanDate(current!, today)).toBe(today);
  });

  test("a session added to a day counts toward the plan, and a result never fills a missed planned session", () => {
    const easy: ExtraSession = {
      id: "00000000-0000-4000-8000-000000000072",
      type: "run",
    };
    const added = {
      ...settings,
      extraSessions: { "2026-11-25": [easy] },
    };
    const entries = [
      ...records,
      // Completes the run added to Wednesday.
      record({ ...run("2026-11-25"), planSessionId: easy.id }),
      // A run on Sunday, a rest day, while Saturday's run went unrecorded.
      record(run("2026-11-29")),
      // Friday's workout, done again after the removed one.
      record(finishedWorkout("2026-11-27")),
      record(run("2026-11-28")),
    ];
    const [week] = weeklyPlan(added, entries, today, 2);
    expect(states(week)).toEqual([
      ["A done"],
      ["R done"],
      ["B done", "R done added"],
      [],
      ["A done"],
      ["R done"],
      ["R done added"],
    ]);
    expect(week?.met).toBe(true);
    expect(weekPlanCount(week!)).toEqual({ count: "6/6", added: "+1" });
    expect(weekPlanCountLabel(week!)).toBe(
      "6 of 6 planned done, 1 added, plan met",
    );
    expect(weekPlanLabel(week!)).toBe(
      "Week of 23 Nov: 6 of 6 planned done, 1 added, plan met",
    );
    expect(dayPlanDetail(week!.days[2]!)).toBe(
      "Wed 25 Nov: Strength B, done; Easy run, added, done",
    );

    // Without Saturday's run, Sunday's stays added and Saturday's stays
    // not recorded.
    const [missed] = weeklyPlan(added, entries.slice(0, -1), today, 2);
    expect(states(missed)?.slice(5)).toEqual([
      ["R notRecorded"],
      ["R done added"],
    ]);
    expect(missed?.met).toBe(false);
    expect(weekPlanCount(missed!)).toEqual({ count: "5/6", added: "+1" });
  });

  test("a result no session matched takes its routine's letter", () => {
    const [week] = weeklyPlan(
      settings,
      [...records, record(finishedWorkout("2026-11-26", routineB))],
      today,
      2,
    );
    expect(week?.days[3]?.sessions).toEqual([
      {
        kind: "b",
        name: routineB.name,
        state: "done",
        added: true,
        planned: false,
      },
    ]);
  });

  test("a workout still open past its day counts as planned", () => {
    const open = record({
      ...createWorkout(settings, routineA, "2026-12-02", true, []),
      planSessionId: regularSessionId,
    });
    const [, week] = weeklyPlan(settings, [...records, open], today, 2);
    expect(states(week)?.[2]).toEqual(["A planned"]);
  });

  test("weeks before the plan start show from the first one with a session", () => {
    const weeks = weeklyPlan(
      settings,
      [...records, record(run("2026-11-10"))],
      today,
      4,
    );
    expect(weeks.map((week) => week.monday)).toEqual([
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
    ]);
    expect(states(weeks[0])?.[1]).toEqual(["R done added"]);
    expect(weeks[0]?.met).toBe(false);
    expect(weekPlanCount(weeks[0]!)).toEqual({ count: "0/0", added: "+1" });
    expect(weekPlanHeadline(weeks[0]!)).toEqual({ done: "0", of: "done" });
    expect(
      weeklyPlan({ ...settings, startDate: "2027-01-04" }, [], today, 8),
    ).toEqual([]);
  });

  test("session marks are letters, so a session reads without its colour", () => {
    expect(sessionKinds.map(sessionMark)).toEqual(["A", "B", "C", "R", "O"]);
    expect(sessionKindName(settings, "a")).toBe(routineA.name);
    expect(sessionKindName(settings, "run")).toBe("Run");
    expect(sessionKindName(settings, "c")).toBe("Other");
  });
});
