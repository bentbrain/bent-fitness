import { describe, expect, test } from "bun:test";
import { defaultSettings, exercises } from "@bent/fitness-contracts/domain";
import type { Exercise, RecordEntry, Routine, Workout } from "@bent/fitness-contracts/domain";
import { customPrescription } from "@bent/fitness-contracts/custom";
import { routineAddition } from "@bent/fitness-contracts";
import {
  catalogueFacts,
  demonstrationUrl,
  filterCatalogue,
  howToContext,
  lastResult,
  libraryOrder,
  measuredExercise,
  planEntries,
  routineFacts,
  routinesText,
  routinesWith,
  rowFacts,
  spokenFacts,
  tutorialUrl,
} from "../src/screens/exercises/library";

const settings = defaultSettings("2026-01-05", "UTC");
const routines = settings.routines;
const base = (id: string) => {
  const exercise = exercises.find((item) => item.id === id);
  if (!exercise) throw new Error(`Unknown exercise ${id}`);
  return exercise;
};

function workout(
  id: string,
  finishedAt: string | null,
  prescription: Exercise,
  sets: Workout["exercises"][number]["sets"],
): RecordEntry {
  return {
    id,
    revision: 1,
    updatedAt: finishedAt ?? "2026-01-05T09:00:00.000Z",
    data: {
      kind: "workout",
      date: "2026-01-05",
      routineId: "00000000-0000-4000-8000-00000000000a",
      name: "Strength A",
      startedAt: "2026-01-05T09:00:00.000Z",
      finishedAt,
      exercises: [{ prescription, sets }],
      notes: "",
      restUntil: null,
    },
  };
}
const set = (loadKg: number, value: number, right: number | null = null, skipped = false) => ({
  loadKg,
  value,
  right,
  done: !skipped,
  skipped,
  rir: 2,
  controlled: true,
});

describe("library order", () => {
  test("lists routine exercises first, each once, then the rest", () => {
    expect(libraryOrder({ routines }).map((item) => item.id)).toEqual([
      "squat",
      "bench",
      "row",
      "rdl",
      "raise",
      "plank",
      "split",
      "incline",
      "press",
      "curl",
      ...exercises.slice(10).map((item) => item.id),
    ]);
  });

  test("follows a custom routine and skips exercises outside the library", () => {
    const custom: Routine[] = [
      {
        id: "00000000-0000-4000-8000-0000000000c1",
        name: "Short",
        exercises: [
          { ...base("curl"), sets: 4 },
          { ...base("squat"), id: "custom-move", name: "Custom move" },
        ],
      },
    ];
    const order = libraryOrder({ routines: custom }).map((item) => item.id);
    expect(order[0]).toBe("curl");
    expect(order).not.toContain("custom-move");
    expect(order).toHaveLength(exercises.length);
    expect(libraryOrder({ routines: custom })[0]?.sets).toBe(base("curl").sets);
  });

  test("shows every exercise when there are no routines", () => {
    expect(libraryOrder({ routines: [] }).map((item) => item.id)).toEqual(exercises.map((item) => item.id));
    expect(libraryOrder(undefined)).toHaveLength(exercises.length);
  });

  test("adds the account's written exercises after the catalogue", () => {
    const highRow = {
      id: "custom-cable-high-row",
      name: "Cable high row",
      equipment: ["cable-station" as const],
      load: "cable" as const,
      pattern: "horizontal-pull" as const,
      muscles: ["shoulders" as const],
      mode: "reps" as const,
      side: false,
      sets: 3,
      min: 12,
      max: 15,
      rest: 75,
      setup: "Set the rope at chest height.",
      steps: ["Pull toward your face."],
      avoid: "Avoid shrugging.",
    };
    const order = libraryOrder({ routines, customExercises: [highRow] });
    expect(order.at(-1)).toMatchObject({ id: highRow.id, load: "cable", sets: 3 });
    expect(measuredExercise({ routines, customExercises: [highRow] }, highRow.id)?.rest).toBe(75);
    expect(catalogueFacts(customPrescription(highRow), false)).toBe("Reps");
    expect(demonstrationUrl("Cable high row")).toBe(
      "https://www.youtube.com/results?search_query=Cable%20high%20row%20exercise%20demonstration",
    );
  });
});

describe("routines", () => {
  test("a guide points to Repeating week only for an exercise routines can hold", async () => {
    const legPress = routineAddition("leg-press", 4);
    expect(legPress).toEqual({ addable: false, text: "This exercise isn't available in routines yet." });
    expect(routineAddition("leg-press", 5)).toEqual({
      addable: true,
      text: "Add it to a routine from Repeating week.",
    });
    expect(routineAddition("squat", 4).addable).toBe(true);
    // The guide's row shows that text and opens Repeating week only when it can.
    const guide = await Bun.file(new URL("../src/screens/exercises/GuideContent.tsx", import.meta.url)).text();
    expect(guide).toContain("const addition = routineAddition(measured.id, sync.storedContract);");
    expect(guide).toContain("{addition.text}");
    expect(guide).toContain("disabled={!addition.addable}");
  });

  test("names the routines that include an exercise", () => {
    expect(routinesWith(routines, "row")).toEqual(["Strength A", "Strength B"]);
    expect(routinesWith(routines, "squat")).toEqual(["Strength A"]);
    expect(routinesWith([], "squat")).toEqual([]);
  });

  test("describe where an exercise is used", () => {
    expect(routinesText(["Strength A"])).toBe("In Strength A");
    expect(routinesText(["Strength A", "Strength B"])).toBe("In Strength A and Strength B");
    expect(routinesText(["Strength A", "Strength B", "Legs"])).toBe("In Strength A, Strength B and Legs");
    expect(routinesText([])).toBe("Not in your routines");
  });

  test("give each routine's prescription and prefer the first for recording", () => {
    const custom: Routine[] = [
      {
        id: "00000000-0000-4000-8000-0000000000c1",
        name: "Heavy",
        exercises: [{ ...base("row"), sets: 5, min: 5, max: 8 }],
      },
      { id: "00000000-0000-4000-8000-0000000000c2", name: "Light", exercises: [base("row")] },
    ];
    expect(planEntries(custom, "row").map(({ routine, exercise }) => [routine, exercise.sets])).toEqual([
      ["Heavy", 5],
      ["Light", 3],
    ]);
    expect(measuredExercise({ routines: custom }, "row")?.sets).toBe(5);
    expect(measuredExercise({ routines: [] }, "plank")).toEqual(base("plank"));
    expect(measuredExercise({ routines }, "unknown")).toBeUndefined();
    expect(planEntries(routines, "curl")).toHaveLength(1);
  });
});

describe("last result", () => {
  test("is null before the exercise is recorded", () => {
    expect(lastResult([], "squat", "kg")).toBeNull();
    expect(
      lastResult([workout("00000000-0000-4000-8000-000000000101", null, base("squat"), [set(10, 8)])], "squat", "kg"),
    ).toBeNull();
  });

  test("uses the most recent finished workout and the shared set wording", () => {
    const records = [
      workout("00000000-0000-4000-8000-000000000101", "2026-01-05T10:00:00.000Z", base("squat"), [
        set(10, 8),
        set(10, 8),
        set(10, 7),
      ]),
      workout("00000000-0000-4000-8000-000000000102", "2026-01-07T10:00:00.000Z", base("squat"), [
        set(12, 9),
        set(12, 8),
        set(0, 0, null, true),
      ]),
    ];
    expect(lastResult(records, "squat", "kg")).toBe("12 kg × 9 reps · 12 kg × 8 reps · Skipped");
  });

  test("shows both sides and timed holds", () => {
    const row = workout("00000000-0000-4000-8000-000000000103", "2026-01-05T10:00:00.000Z", base("row"), [
      set(8, 10, 11),
      set(8, 10, 10),
      set(8, 9, 9),
    ]);
    expect(lastResult([row], "row", "kg")).toBe(
      "8 kg × 10 left / 11 right · 8 kg × 10 left / 10 right · 8 kg × 9 left / 9 right",
    );
    const plank = workout("00000000-0000-4000-8000-000000000104", "2026-01-05T10:00:00.000Z", base("plank"), [
      set(0, 30),
      set(0, 25),
    ]);
    expect(lastResult([plank], "plank", "kg")).toBe("30 seconds · 25 seconds");
  });
});

describe("catalogue", () => {
  test("filters by routine, by no routine, and falls back to every exercise", () => {
    const library = libraryOrder(settings);
    const [first, second] = routines;
    if (!first || !second) throw new Error("Default routines missing");
    const inFirst = filterCatalogue(library, routines, { kind: "routine", id: first.id });
    expect(inFirst.map((exercise) => exercise.id)).toEqual(
      library.filter((exercise) => first.exercises.some((item) => item.id === exercise.id)).map(({ id }) => id),
    );
    const unplanned = filterCatalogue(library, routines, { kind: "unplanned" });
    expect(unplanned.length).toBeGreaterThan(0);
    expect(unplanned.every((exercise) => routinesWith(routines, exercise.id).length === 0)).toBe(true);
    expect(filterCatalogue(library, routines, { kind: "all" })).toEqual(library);
    expect(filterCatalogue(library, routines, { kind: "routine", id: "gone" })).toEqual(library);
  });

  test("gives each routine its session colour and prescription in routine order", () => {
    const [first, second] = routines;
    if (!first || !second) throw new Error("Default routines missing");
    const row = catalogueFacts(base("row"), true);
    expect(routineFacts(settings, "row")).toEqual([
      { routineId: first.id, name: "Strength A", kind: "a", facts: row },
      { routineId: second.id, name: "Strength B", kind: "b", facts: row },
    ]);
    expect(routineFacts(settings, "squat").map(({ name, kind }) => [name, kind])).toEqual([["Strength A", "a"]]);
    expect(routineFacts(settings, "plank-unused")).toEqual([]);
    expect(routineFacts(undefined, "row")).toEqual([]);
  });

  test("shows short facts: the prescription in a routine, otherwise how it is measured", () => {
    expect(catalogueFacts({ ...base("row"), sets: 2, min: 10, max: 15 }, true)).toBe("2 × 10–15 each side");
    expect(catalogueFacts({ ...base("squat"), sets: 2, min: 8, max: 12 }, true)).toBe("2 × 8–12");
    expect(catalogueFacts(base("squat"), false)).toBe("Reps");
    expect(catalogueFacts(base("row"), false)).toBe("Reps each side");
    expect(catalogueFacts(base("plank"), true)).toBe("Timed hold");
  });

  test("puts the routines and prescription above the How to title", () => {
    const row = base("row");
    expect(howToContext(settings, "row")).toBe(
      `Strength A, Strength B · ${row.sets} × ${row.min}–${row.max} each side`,
    );
    expect(howToContext({ ...settings, routines: [] }, "squat")).toBe("Reps");
    expect(howToContext(settings, "unknown")).toBe("");
  });

  test("keep each routine's own prescription when they differ", () => {
    const [first, second] = routines;
    if (!first || !second) throw new Error("Default routines missing");
    const prescribe = (routine: Routine, sets: number, min: number, max: number): Routine => ({
      ...routine,
      exercises: routine.exercises.map((item) => (item.id === "row" ? { ...item, sets, min, max } : item)),
    });
    const differing = {
      ...settings,
      routines: [prescribe(first, 2, 8, 12), prescribe(second, 4, 12, 15)],
    };
    const entries = routineFacts(differing, "row");
    expect(entries.map(({ facts }) => facts)).toEqual(["2 × 8–12 each side", "4 × 12–15 each side"]);
    // A routine's filter shows only that routine's prescription.
    expect(
      rowFacts(
        entries.filter(({ routineId }) => routineId === second.id),
        base("row"),
      ),
    ).toBe("4 × 12–15 each side");
    expect(rowFacts(entries, base("row"))).toBe("2 × 8–12 each side · 4 × 12–15 each side");
    expect(spokenFacts(entries)).toBe("Strength A: 2 × 8–12 each side; Strength B: 4 × 12–15 each side");
    expect(howToContext(differing, "row")).toBe("Strength A · 2 × 8–12 each side; Strength B · 4 × 12–15 each side");
    expect(rowFacts([], base("plank"))).toBe("Timed hold");
  });
});

describe("tutorial", () => {
  test("link to the YouTube tutorial", () => {
    expect(tutorialUrl("MeIiIdhvXT4")).toBe("https://www.youtube.com/watch?v=MeIiIdhvXT4");
  });
});
