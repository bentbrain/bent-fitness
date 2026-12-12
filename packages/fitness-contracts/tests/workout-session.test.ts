import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "../src/domain";
import type { Workout } from "../src/domain";
import { applySetChange } from "../src/timing";
import {
  canUndoMark,
  chosenAfterMark,
  currentExercise,
  exerciseState,
  markChange,
  markUndo,
  samePlace,
  selectedSet,
  setState,
  undoMark,
  undoMarkLabel,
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

describe("Undo for the last Done or Skip", () => {
  const place = { exerciseIndex: 0, setIndex: 0 };
  /** Presses Done or Skip on the first set at `now`, as the logger does. */
  function press(workout: Workout, kind: "done" | "skipped", now: number) {
    const set = workout.exercises[0]?.sets[0];
    if (!set) throw new Error("Missing set");
    const after = applySetChange(workout, 0, 0, markChange(set, kind), {
      startRest: true,
      now,
    });
    return { after, undo: markUndo(workout, after, place) };
  }
  const first = (workout: Workout) => workout.exercises[0]?.sets[0];

  test("Done, then Undo, clears the mark and the rest Done started", () => {
    const workout = fresh();
    const { after, undo } = press(workout, "done", 1000);
    expect(after.restUntil).not.toBeNull();
    expect(canUndoMark(after, undo)).toBe(true);
    if (!undo) throw new Error("Missing undo");
    expect(undoMarkLabel("Squat set 1", undo)).toBe("Undo Squat set 1 done");
    const undone = undoMark(after, undo);
    expect(undone).toEqual(workout);
  });

  test("Skip, then Undo, clears the skip", () => {
    const workout = fresh();
    const { after, undo } = press(workout, "skipped", 1000);
    if (!undo) throw new Error("Missing undo");
    expect(undoMarkLabel("Squat set 1", undo)).toBe("Undo Squat set 1 skipped");
    expect(first(undoMark(after, undo) ?? after)).toEqual(first(workout));
  });

  test("Undo after clearing or changing a mark puts the earlier mark back", () => {
    const done = press(fresh(), "done", 1000).after;
    const cleared = press(done, "done", 2000);
    if (!cleared.undo) throw new Error("Missing undo");
    expect(undoMarkLabel("Squat set 1", cleared.undo)).toBe(
      "Undo clearing Squat set 1",
    );
    expect(first(undoMark(cleared.after, cleared.undo) ?? fresh())).toEqual(
      first(done),
    );
    const changed = press(done, "skipped", 2000);
    if (!changed.undo) throw new Error("Missing undo");
    expect(first(undoMark(changed.after, changed.undo) ?? fresh())).toEqual(
      first(done),
    );
  });

  test("Undo keeps values and other sets changed since", () => {
    const { after, undo } = press(fresh(), "done", 1000);
    if (!undo) throw new Error("Missing undo");
    const edited = mark(
      mark(after, 0, 0, { value: 11, controlled: true }),
      1,
      0,
      { done: true },
    );
    const undone = undoMark(edited, undo);
    expect(first(undone ?? after)).toMatchObject({
      value: 11,
      controlled: true,
      done: false,
      skipped: false,
    });
    expect(undone?.exercises[1]?.sets[0]?.done).toBe(true);
  });

  test("a rest changed since stays as it is", () => {
    const { after, undo } = press(fresh(), "done", 1000);
    if (!undo || after.restUntil === null) throw new Error("Missing rest");
    for (const restUntil of [after.restUntil + 15000, null]) {
      const undone = undoMark({ ...after, restUntil }, undo);
      expect(undone?.restUntil).toBe(restUntil);
      expect(first(undone ?? after)?.done).toBe(false);
    }
    // A rest that was running before Done comes back.
    const resting = { ...fresh(), restUntil: 5000 };
    const again = press(resting, "done", 1000);
    if (!again.undo) throw new Error("Missing undo");
    expect(undoMark(again.after, again.undo)?.restUntil).toBe(5000);
  });

  test("Undo no longer applies once the set is marked differently or the workout is finished", () => {
    const { after, undo } = press(fresh(), "done", 1000);
    if (!undo) throw new Error("Missing undo");
    const skipped = mark(after, 0, 0, { done: false, skipped: true });
    expect(canUndoMark(skipped, undo)).toBe(false);
    expect(undoMark(skipped, undo)).toBeNull();
    const finished = {
      ...handleEverySet(after),
      finishedAt: "2026-01-05T10:00:00.000Z",
    };
    expect(canUndoMark(finished, undo)).toBe(false);
    expect(undoMark(finished, undo)).toBeNull();
    expect(canUndoMark(after, null)).toBe(false);
    // A press that leaves the mark as it was has nothing to undo.
    expect(markUndo(after, after, place)).toBeNull();
  });
});
