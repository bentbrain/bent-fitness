import { describe, expect, test } from "bun:test";
import { appContract } from "../src/app";
import {
  createWorkout,
  defaultSettings,
  multipleSessionsContract,
  regularSessionId,
} from "../src/domain";
import type { Entity, ExtraSession, RecordEntry } from "../src/domain";
import { runningContract } from "../src/running";
import { planRoutine } from "../src/week";
import { matchRange, searchGroups } from "../src/search";
import type { SearchGroup } from "../src/search";

// Synthetic plan from Monday 23 Nov 2026: strength on Monday, Wednesday and
// Friday, taking turns through Strength A and B, and runs on Tuesday and Saturday.
const settings = defaultSettings("2026-11-23", "UTC");
const [routineA, routineB] = settings.routines;
if (!routineA || !routineB) throw new Error("Missing routine");
const today = "2026-12-02";

let counter = 0;
const record = (data: Entity): RecordEntry => ({
  id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`,
  revision: 1,
  data,
  updatedAt: "2026-11-23T08:00:00.000Z",
});
const records = [
  record({
    ...createWorkout(settings, routineB, "2026-11-30", true, []),
    startedAt: "2026-11-30T08:00:00.000Z",
    finishedAt: "2026-11-30T09:00:00.000Z",
  }),
  record({
    kind: "run",
    date: "2026-12-01",
    minutes: 31.5,
    distanceKm: 5.2,
    notes: "",
  }),
];

const search = (
  query: string,
  options: {
    records?: RecordEntry[];
    today?: string;
    storedContract?: number;
  } = {},
) =>
  searchGroups({
    settings,
    records,
    today,
    query,
    storedContract: appContract,
    ...options,
  });
const titles = (groups: SearchGroup[]) =>
  groups.map((group) => [group.title, group.results.map(({ title }) => title)]);

describe("search results", () => {
  test("an empty query lists every group in order", () => {
    expect(titles(search(""))).toEqual([
      [
        "Actions",
        [
          "Start workout",
          "View Strength A plan",
          "View Strength B plan",
          "View run plan",
          "Record a run",
          "Add a weigh-in",
          "Add food",
        ],
      ],
      [
        "This week",
        ["Strength B", "Easy run", "Strength A", "Strength B", "Easy run"],
      ],
      ["Progress", ["Easy run pace"]],
      [
        "Go to",
        [
          "Week",
          "Exercises",
          "Food",
          "Progress",
          "History",
          "Repeating week",
          "Settings",
        ],
      ],
      // Each exercise once, though both routines have some.
      [
        "Exercises",
        [
          ...new Set(
            [...routineA.exercises, ...routineB.exercises].map(
              ({ name }) => name,
            ),
          ),
        ],
      ],
    ]);
    const keys = search("").flatMap((group) =>
      group.results.map(({ key }) => key),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("actions start today's workout and open each workout's next plan and the next run", () => {
    const actions = search("")[0]?.results ?? [];
    expect(actions.map(({ detail, target }) => [detail, target])).toEqual([
      [
        "Strength A",
        {
          to: "start",
          date: today,
          routineId: routineA.id,
          sessionId: regularSessionId,
        },
      ],
      [
        "Wed 2 Dec",
        {
          to: "plan",
          date: today,
          routineId: routineA.id,
          sessionId: regularSessionId,
        },
      ],
      [
        "Fri 4 Dec",
        {
          to: "plan",
          date: "2026-12-04",
          routineId: routineB.id,
          sessionId: regularSessionId,
        },
      ],
      [
        "Sat 5 Dec",
        { to: "runPlan", date: "2026-12-05", sessionId: regularSessionId },
      ],
      [undefined, { to: "recordRun", date: today }],
      [undefined, { to: "weighIn" }],
      [undefined, { to: "page", page: "food" }],
    ]);
    expect(actions.map(({ spoken }) => spoken).slice(0, 4)).toEqual([
      "Start workout, Strength A",
      "View Strength A plan, Wed 2 Dec, planned",
      "View Strength B plan, Fri 4 Dec, planned",
      "View run plan, Easy run, Sat 5 Dec, planned",
    ]);
  });

  test("an open workout replaces Start workout with Resume workout and shows in progress", () => {
    const open = record({
      ...createWorkout(settings, routineA, today, false, records),
      startedAt: `${today}T07:00:00.000Z`,
    });
    const groups = search("", { records: [...records, open] });
    const actions = groups[0]?.results ?? [];
    expect(actions[0]).toMatchObject({
      title: "Resume workout",
      detail: "Strength A",
      target: { to: "resume", workoutId: open.id },
    });
    expect(actions.some(({ title }) => title === "Start workout")).toBe(false);
    expect(
      groups[1]?.results.find(({ detail }) => detail === "Wed 2 Dec")?.state,
    ).toBe("inProgress");
  });

  test("in the week the plan starts, lists sessions from the start date", () => {
    const started = { ...settings, startDate: today };
    const groups = searchGroups({
      settings: started,
      records: [],
      today,
      query: "",
      storedContract: appContract,
    });
    const week = groups.find((group) => group.title === "This week");
    expect(
      week?.results.map(({ title, detail, state }) => [title, detail, state]),
    ).toEqual([
      ["Strength A", "Wed 2 Dec", "planned"],
      ["Strength B", "Fri 4 Dec", "planned"],
      ["Easy run", "Sat 5 Dec", "planned"],
    ]);
  });

  test("Start workout finds each session's own routine, as Week starts it", () => {
    // An added session with a routine of its own, and one that reuses
    // Strength A's ID with fewer exercises.
    const own: ExtraSession = {
      id: "00000000-0000-4000-8000-000000000071",
      type: "strength",
      routine: {
        ...routineA,
        id: "00000000-0000-4000-8000-0000000000c1",
        name: "Hotel workout",
      },
    };
    const reused: ExtraSession = {
      id: "00000000-0000-4000-8000-000000000072",
      type: "strength",
      routine: { ...routineA, exercises: routineA.exercises.slice(0, 2) },
    };
    const added = { ...settings, extraSessions: { [today]: [own, reused] } };
    const starts = searchGroups({
      settings: added,
      records,
      today,
      query: "start workout",
      storedContract: appContract,
    })[0]?.results.flatMap(({ target }) =>
      target.to === "start" ? [target] : [],
    );
    expect(starts?.map(({ sessionId }) => sessionId)).toEqual([
      regularSessionId,
      own.id,
      reused.id,
    ]);
    expect(
      starts?.map(
        ({ date, routineId, sessionId }) =>
          planRoutine(added, date, routineId, sessionId)?.routine,
      ),
    ).toEqual([routineA, own.routine, reused.routine]);
  });

  test("routines that share a name each keep their own View plan action", () => {
    // Strength B renamed to Strength A: two routines, one name.
    const renamed = {
      ...settings,
      routines: settings.routines.map((routine) =>
        routine.id === routineB.id
          ? { ...routine, name: "Strength A" }
          : routine,
      ),
    };
    const plans = (options: { today?: string; settings?: typeof settings }) =>
      searchGroups({
        settings: renamed,
        records,
        today,
        query: "view strength a",
        storedContract: appContract,
        ...options,
      })[0]?.results.map(({ title, spoken, target }) => [
        title,
        spoken,
        target,
      ]);
    expect(plans({})).toEqual([
      [
        "View Strength A plan",
        "View Strength A plan, Wed 2 Dec, planned",
        {
          to: "plan",
          date: today,
          routineId: routineA.id,
          sessionId: regularSessionId,
        },
      ],
      [
        "View Strength A plan",
        "View Strength A plan, Fri 4 Dec, planned",
        {
          to: "plan",
          date: "2026-12-04",
          routineId: routineB.id,
          sessionId: regularSessionId,
        },
      ],
    ]);
    // On Thursday, Friday holds the renamed Strength B and an added session
    // with a routine of its own and the same name. Each says its place, as
    // This week names them.
    const own: ExtraSession = {
      id: "00000000-0000-4000-8000-000000000073",
      type: "strength",
      routine: {
        ...routineA,
        id: "00000000-0000-4000-8000-0000000000c2",
      },
    };
    expect(
      plans({
        today: "2026-12-03",
        settings: { ...renamed, extraSessions: { "2026-12-04": [own] } },
      }),
    ).toEqual([
      [
        "View Strength A (1 of 2) plan",
        "View Strength A (1 of 2) plan, Fri 4 Dec, planned",
        {
          to: "plan",
          date: "2026-12-04",
          routineId: routineB.id,
          sessionId: regularSessionId,
        },
      ],
      [
        "View Strength A (2 of 2) plan",
        "View Strength A (2 of 2) plan, Fri 4 Dec, added, planned",
        {
          to: "plan",
          date: "2026-12-04",
          routineId: own.routine?.id,
          sessionId: own.id,
        },
      ],
    ]);
  });

  test("each session on a day has a row and plan action of its own", () => {
    // Thursday adds three sessions, one of whose routines is named like
    // another session's placed name.
    const added = (index: number, name: string): ExtraSession => ({
      id: `00000000-0000-4000-8000-00000000009${index}`,
      type: "strength",
      routine: {
        ...routineA,
        id: `00000000-0000-4000-8000-0000000000e${index}`,
        name,
      },
    });
    const groups = searchGroups({
      settings: {
        ...settings,
        extraSessions: {
          "2026-12-03": [
            added(1, "Strength A"),
            added(2, "Strength A"),
            added(3, "Strength A (1 of 2)"),
          ],
        },
      },
      records,
      today: "2026-12-03",
      query: "",
      storedContract: appContract,
    });
    const spokenIn = (title: string) =>
      groups
        .find((group) => group.title === title)
        ?.results.filter(({ detail }) => detail === "Thu 3 Dec")
        .map(({ spoken }) => spoken);
    expect(spokenIn("This week")).toEqual([
      "Strength A (1 of 2) (1 of 2), Thu 3 Dec, added, planned",
      "Strength A (2 of 2), Thu 3 Dec, added, planned",
      "Strength A (1 of 2) (2 of 2), Thu 3 Dec, added, planned",
    ]);
    expect(spokenIn("Actions")).toEqual([
      "View Strength A (1 of 2) (1 of 2) plan, Thu 3 Dec, added, planned",
      "View Strength A (2 of 2) plan, Thu 3 Dec, added, planned",
      "View Strength A (1 of 2) (2 of 2) plan, Thu 3 Dec, added, planned",
    ]);
  });

  test("an added session of a routine already offered shares its action", () => {
    // Friday adds a second Strength A session after Wednesday's.
    const again: ExtraSession = {
      id: "00000000-0000-4000-8000-000000000074",
      type: "strength",
      routine: routineA,
    };
    const titles = searchGroups({
      settings: { ...settings, extraSessions: { "2026-12-04": [again] } },
      records,
      today,
      query: "view",
      storedContract: appContract,
    })[0]?.results.map(({ title, detail }) => [title, detail]);
    expect(titles).toEqual([
      ["View Strength A plan", "Wed 2 Dec"],
      ["View Strength B plan", "Fri 4 Dec"],
      ["View run plan", "Sat 5 Dec"],
    ]);
  });

  test("before linked sessions, plans and runs open without a session", () => {
    const actions =
      search("", { storedContract: multipleSessionsContract - 1 })[0]
        ?.results ?? [];
    expect(actions.map(({ target }) => target).slice(0, 4)).toEqual([
      { to: "start", date: today, routineId: routineA.id },
      { to: "plan", date: today, routineId: routineA.id },
      { to: "plan", date: "2026-12-04", routineId: routineB.id },
      { to: "runPlan", date: "2026-12-05" },
    ]);
  });

  test("today's run offers its plan once run plans are saved, as Week does", () => {
    const tuesday = "2026-12-01";
    const runPlan = (storedContract: number) =>
      search("view run", {
        records: records.slice(0, 1),
        today: tuesday,
        storedContract,
      })[0]?.results[0]?.detail;
    expect(runPlan(runningContract)).toBe("Tue 1 Dec");
    expect(runPlan(runningContract - 1)).toBe("Sat 5 Dec");
  });

  test("a query keeps the groups' order and matches titles, details and keywords", () => {
    expect(titles(search("run"))).toEqual([
      ["Actions", ["View run plan", "Record a run"]],
      ["This week", ["Easy run", "Easy run"]],
      ["Progress", ["Easy run pace"]],
    ]);
    expect(search("RUN")).toEqual(search("  run "));
    expect(titles(search("mon 30"))).toEqual([["This week", ["Strength B"]]]);
    expect(titles(search("30 nov 2026"))).toEqual([
      ["This week", ["Strength B"]],
    ]);
    expect(titles(search("bodyweight"))).toEqual([
      ["Actions", ["Add a weigh-in"]],
    ]);
    expect(titles(search("food"))).toEqual([
      ["Actions", ["Add food"]],
      ["Go to", ["Food"]],
    ]);
    expect(search("zzz")).toEqual([]);
  });

  test("the query is marked in the title whatever its case", () => {
    expect(matchRange("View run plan", "RUN")).toEqual([5, 8]);
    expect(matchRange("Record a run", "  ")).toBeUndefined();
    expect(matchRange("History", "run")).toBeUndefined();
  });
});
