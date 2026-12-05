import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry } from "@bent/fitness-contracts/domain";
import { runRouteId } from "../src/screens/week/logic";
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
  test("a query keeps the command bar's groups and finds plans, this week's sessions and actions", () => {
    const groups = searchGroups({ settings, records, today, query: "run" });
    expect(groups.map((group) => group.title)).toEqual(["Actions", "This week", "Progress"]);
    expect(groups[2]?.results.map((result) => [result.title, result.value])).toEqual([["Easy run pace", "6:03 /km"]]);
    expect(groups[0]?.results.map((result) => [result.title, result.detail])).toEqual([
      ["View run plan", "Sat 5 Dec"],
      ["Record a run", undefined],
    ]);
    expect(groups[0]?.results[0]?.target).toEqual({ to: "run", date: "2026-12-05" });
    expect(groups[1]?.results.map((result) => [result.title, result.detail, result.state])).toEqual([
      ["Easy run", "Tue 1 Dec", "done"],
      ["Easy run", "Sat 5 Dec", "planned"],
    ]);
    expect(groups[1]?.results[0]?.spoken).toBe("Easy run, Tue 1 Dec, done");
    expect(groups[1]?.results[0]?.target).toEqual({ to: "day", date: "2026-12-01" });
  });

  test("view plan actions open each session's next plan once", () => {
    const actions = searchGroups({ settings, records, today, query: "" })[0]?.results ?? [];
    expect(actions.map((result) => result.title)).toEqual([
      "View Strength A plan",
      "View Strength B plan",
      "View run plan",
      "Record a run",
      "Record a weigh-in",
      "Add food",
      "History",
    ]);
    expect(actions[0]?.target).toMatchObject({ to: "plan", date: "2026-12-02" });
    expect(actions[0]?.spoken).toBe("View Strength A plan, Wed 2 Dec, planned");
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

  test("recording a run from Search opens a new form, not one left open for another run", () => {
    const record = runRouteId({ date: today });
    expect(record).not.toBe(runRouteId({ date: "2026-12-01", runId: "run-1" }));
    expect(record).not.toBe(runRouteId({ date: "2026-12-05", sessionId: "session-1" }));
    expect(runRouteId({ date: today, editPlan: true })).not.toBe(record);
    expect(runRouteId({ date: "2026-12-03", runId: "run-1" })).toBe(runRouteId({ date: "2026-12-01", runId: "run-1" }));
  });
});
