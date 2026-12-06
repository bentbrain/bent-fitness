import { describe, expect, test } from "bun:test";
import { defaultSettings } from "../src/domain";
import type { Settings } from "../src/domain";
import { nextRoutineKind, repeatingWeek } from "../src/repeating-week";

const base = defaultSettings("2026-10-12", "Australia/Brisbane");
const routine = (id: string, name: string) => ({
  ...(base.routines[0] as Settings["routines"][number]),
  id,
  name,
});
const twoRoutines: Settings = {
  ...base,
  startDate: "2026-10-12",
  schedule: ["strength", "run", "strength", "rest", "strength", "run", "rest"],
  routines: [
    routine("00000000-0000-4000-8000-00000000000a", "Strength A"),
    routine("00000000-0000-4000-8000-00000000000b", "Strength B"),
  ],
};

describe("repeating week", () => {
  test("three strength days take turns through two routines, so each holds both", () => {
    const week = repeatingWeek(twoRoutines);
    expect(week.map((day) => day.sessions.map(({ kind }) => kind))).toEqual([
      ["a", "b"],
      ["run"],
      ["a", "b"],
      [],
      ["a", "b"],
      ["run"],
      [],
    ]);
    expect(week.map((day) => day.label)).toEqual([
      "Mon, Strength A and Strength B",
      "Tue, Run",
      "Wed, Strength A and Strength B",
      "Thu, Rest day",
      "Fri, Strength A and Strength B",
      "Sat, Run",
      "Sun, Rest day",
    ]);
  });

  test("two strength days with two routines keep one routine each, counted from the start date", () => {
    const settings: Settings = {
      ...twoRoutines,
      schedule: [
        "strength",
        "rest",
        "rest",
        "strength",
        "rest",
        "rest",
        "rest",
      ],
    };
    const labels = (week: ReturnType<typeof repeatingWeek>) =>
      week.filter((day) => day.type === "strength").map((day) => day.label);
    expect(labels(repeatingWeek(settings))).toEqual([
      "Mon, Strength A",
      "Thu, Strength B",
    ]);
    // A Thursday start puts the first routine on Thursday.
    expect(
      labels(repeatingWeek({ ...settings, startDate: "2026-10-15" })),
    ).toEqual(["Mon, Strength B", "Thu, Strength A"]);
  });

  test("routines past the third take the Other colour, and New routine previews the next colour", () => {
    const settings: Settings = {
      ...twoRoutines,
      schedule: [
        "strength",
        "strength",
        "strength",
        "strength",
        "rest",
        "rest",
        "rest",
      ],
      routines: [
        ...twoRoutines.routines,
        routine("00000000-0000-4000-8000-00000000000c", "Strength C"),
        routine("00000000-0000-4000-8000-00000000000d", "Mobility"),
      ],
    };
    expect(
      repeatingWeek(settings)[3]?.sessions.map(({ kind }) => kind),
    ).toEqual(["other"]);
    expect(nextRoutineKind(twoRoutines)).toBe("c");
    expect(nextRoutineKind(settings)).toBe("other");
    expect(
      nextRoutineKind({
        ...twoRoutines,
        routines: twoRoutines.routines.slice(0, 1),
      }),
    ).toBe("b");
  });
});
