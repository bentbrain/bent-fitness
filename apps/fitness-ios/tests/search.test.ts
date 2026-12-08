import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry } from "@bent/fitness-contracts/domain";
import { matchRange, searchGroups } from "../src/screens/search/results";

// Synthetic plan from Monday 23 Nov 2026: strength on Monday, Wednesday and
// Friday, taking turns through Strength A and B, and runs on Tuesday and Saturday.
const settings = defaultSettings("2026-11-23", "UTC");
const routineB = settings.routines[1];
if (!routineB) throw new Error("Missing routine");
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
  record({ kind: "run", date: "2026-12-01", minutes: 31.5, distanceKm: 5.2, notes: "" }),
];

describe("search results", () => {
  test("a query keeps the command bar's groups and finds this week's sessions and progress", () => {
    const groups = searchGroups({ settings, records, today, query: "run" });
    expect(groups.map((group) => group.title)).toEqual(["This week", "Progress"]);
    expect(groups[1]?.results.map((result) => [result.title, result.value])).toEqual([["Easy run pace", "6:03 /km"]]);
    expect(groups[0]?.results.map((result) => [result.title, result.detail, result.state])).toEqual([
      ["Easy run", "Tue 1 Dec", "done"],
      ["Easy run", "Sat 5 Dec", "planned"],
    ]);
    expect(groups[0]?.results[0]?.spoken).toBe("Easy run, Tue 1 Dec, done");
    expect(groups[0]?.results[0]?.target).toEqual({ to: "day", date: "2026-12-01" });
  });

  test("view plan actions open each workout's next plan once", () => {
    const actions = searchGroups({ settings, records, today, query: "" })[0]?.results ?? [];
    expect(actions.map((result) => result.title)).toEqual([
      "View Strength A plan",
      "View Strength B plan",
      "Record a weigh-in",
      "Add food",
      "History",
    ]);
    expect(actions[0]?.target).toMatchObject({ to: "plan", date: "2026-12-02" });
    expect(actions[0]?.spoken).toBe("View Strength A plan, Wed 2 Dec, planned");
  });

  test("in the week the plan starts, lists sessions from the start date", () => {
    const started = { ...settings, startDate: today };
    const groups = searchGroups({ settings: started, records: [], today, query: "" });
    const week = groups.find((group) => group.title === "This week");
    expect(week?.results.map((result) => [result.title, result.detail, result.state])).toEqual([
      ["Strength A", "Wed 2 Dec", "planned"],
      ["Strength B", "Fri 4 Dec", "planned"],
      ["Easy run", "Sat 5 Dec", "planned"],
    ]);
  });

  test("a query matches dates too, and nothing matching leaves no groups", () => {
    const groups = searchGroups({ settings, records, today, query: "mon 30" });
    expect(groups.map((group) => group.title)).toEqual(["This week"]);
    expect(groups[0]?.results[0]?.title).toBe("Strength B");
    expect(searchGroups({ settings, records, today, query: "zzz" })).toEqual([]);
  });

  test("the query is marked in the title whatever its case", () => {
    expect(matchRange("View run plan", "RUN")).toEqual([5, 8]);
    expect(matchRange("Record a run", "  ")).toBeUndefined();
    expect(matchRange("History", "run")).toBeUndefined();
  });
});
