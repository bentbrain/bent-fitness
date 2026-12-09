import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type { Workout } from "../src/domain";
import { applySetChange } from "../src/timing";
import {
  chosenAfterMark,
  currentExercise,
  exerciseState,
  markChange,
  samePlace,
  selectedSet,
  setState,
  unkeptKeys,
} from "../src/workout-session";

const settings = defaultSettings("2026-01-05", "UTC");
function fresh() {
  const routine = settings.routines[0];
  if (!routine) throw new Error("Missing template");
  return createWorkout(settings, routine, "2026-01-05", false, []);
}
const mark = (workout: Workout, ei: number, si: number, change: object) =>
  applySetChange(workout, ei, si, change, { startRest: false, now: 0 });
function handleEverySet(workout: Workout) {
  return {
    ...workout,
    exercises: workout.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, done: true })),
    })),
  };
}

describe("workout set selection", () => {
  test("Done and Skip act on the next set to handle unless another set is chosen", () => {
    const workout = fresh();
    expect(selectedSet(workout, null)).toEqual({
      exerciseIndex: 0,
      setIndex: 0,
    });
    const first = mark(workout, 0, 0, { done: true });
    expect(selectedSet(first, null)).toEqual({ exerciseIndex: 0, setIndex: 1 });
    // A done set can be chosen again, to clear its mark.
    expect(selectedSet(first, { exerciseIndex: 0, setIndex: 0 })).toEqual({
      exerciseIndex: 0,
      setIndex: 0,
    });
    // A choice that no longer exists falls back to the next set.
    expect(selectedSet(first, { exerciseIndex: 99, setIndex: 0 })).toEqual({
      exerciseIndex: 0,
      setIndex: 1,
    });
    let rest = first;
    for (let si = 1; si < (workout.exercises[0]?.sets.length ?? 0); si++)
      rest = mark(rest, 0, si, { skipped: true });
    expect(currentExercise(rest)).toBe(1);
    expect(selectedSet(rest, null)).toEqual({ exerciseIndex: 1, setIndex: 0 });
    expect(selectedSet(handleEverySet(workout), null)).toBeUndefined();
    expect(currentExercise(handleEverySet(workout))).toBe(-1);
  });

  test("marking or clearing the chosen set hands the selection back to the next set", () => {
    const chosen = { exerciseIndex: 1, setIndex: 2 };
    expect(chosenAfterMark(chosen, { exerciseIndex: 1, setIndex: 2 })).toBe(
      null,
    );
    expect(chosenAfterMark(chosen, { exerciseIndex: 0, setIndex: 2 })).toBe(
      chosen,
    );
    expect(chosenAfterMark(null, chosen)).toBe(null);
    expect(samePlace(undefined, chosen)).toBe(false);
  });

  test("a second Done or Skip on a marked set clears its mark", () => {
    const set = {
      loadKg: 10,
      value: 8,
      right: null,
      rir: 2,
      controlled: false,
    };
    const plain = { ...set, done: false, skipped: false };
    expect(markChange(plain, "done")).toEqual({ done: true, skipped: false });
    expect(markChange({ ...plain, done: true }, "done")).toEqual({
      done: false,
      skipped: false,
    });
    expect(markChange(plain, "skipped")).toEqual({
      skipped: true,
      done: false,
    });
    expect(markChange({ ...plain, skipped: true }, "skipped")).toEqual({
      skipped: false,
      done: false,
    });
    // Done on a skipped set replaces the mark.
    expect(markChange({ ...plain, skipped: true }, "done")).toEqual({
      done: true,
      skipped: false,
    });
  });

  test("status circles for sets and exercises", () => {
    const set = {
      loadKg: 10,
      value: 8,
      right: null,
      rir: 2,
      controlled: false,
    };
    const plain = { ...set, done: false, skipped: false };
    expect(setState(plain, false)).toBe("planned");
    expect(setState(plain, true)).toBe("inProgress");
    expect(setState({ ...plain, done: true }, true)).toBe("done");
    expect(setState({ ...plain, skipped: true }, true)).toBe("skipped");
    const exercise = fresh().exercises[0];
    if (!exercise) throw new Error("Missing exercise");
    expect(exerciseState(exercise, false)).toBe("planned");
    expect(exerciseState(exercise, true)).toBe("inProgress");
    const skipped = {
      ...exercise,
      sets: exercise.sets.map((value) => ({ ...value, skipped: true })),
    };
    expect(exerciseState(skipped, true)).toBe("skipped");
    const done = {
      ...skipped,
      sets: skipped.sets.map((value, index) => ({
        ...value,
        done: index === 0,
        skipped: index > 0,
      })),
    };
    expect(exerciseState(done, false)).toBe("done");
  });
});

describe("typed values leaving would lose", () => {
  const entry = (text: string) => ({ text, base: "8", units: "kg" as const });
  test("values the device kept are not lost", () => {
    const kept = { "0:0:value": entry("9"), "0:1:value": entry("") };
    expect(unkeptKeys({ ...kept }, kept)).toEqual([]);
    expect(unkeptKeys({}, kept)).toEqual([]);
  });
  test("values typed after the device stopped keeping them are lost", () => {
    const kept = { "0:0:value": entry("9") };
    // Typed again after storage failed, so the device holds the older text.
    expect(unkeptKeys({ "0:0:value": entry("700") }, kept)).toEqual([
      "0:0:value",
    ]);
    // Typed in a field the device never kept.
    expect(
      unkeptKeys({ "0:0:value": entry("9"), "1:0:value": entry("x") }, kept),
    ).toEqual(["1:0:value"]);
    expect(unkeptKeys({ "1:0:value": entry("x") }, {})).toEqual(["1:0:value"]);
  });
});
