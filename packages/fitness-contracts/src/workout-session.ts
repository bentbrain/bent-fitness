import type { Workout } from "./domain";
import type { RestStart } from "./timing";

/*
 * The workout logger's set rules, shared by the website and the iPhone app:
 * which exercise is open, which set Done and Skip act on, each set's and
 * exercise's status circle, how Done and Skip mark and clear a set, and
 * how Undo puts back the last Done or Skip.
 */

type Exercise = Workout["exercises"][number];
type SetEntry = Exercise["sets"][number];

/** A set's place in the workout: its exercise and its index there. */
export type SetPlace = { exerciseIndex: number; setIndex: number };

/** Whether two places name the same set. */
export function samePlace(a: SetPlace | null | undefined, b: SetPlace) {
  return a?.exerciseIndex === b.exerciseIndex && a.setIndex === b.setIndex;
}

/** The first exercise with a set still to handle, or -1 when every set is handled. */
export function currentExercise(workout: Workout) {
  return workout.exercises.findIndex((exercise) =>
    exercise.sets.some((set) => !set.done && !set.skipped),
  );
}

/**
 * The set Done and Skip act on: the one chosen, while it exists, else the
 * next set to handle. Once every set is handled and none is chosen, there
 * is none.
 */
export function selectedSet(
  workout: Workout,
  chosen: SetPlace | null,
): SetPlace | undefined {
  if (chosen && workout.exercises[chosen.exerciseIndex]?.sets[chosen.setIndex])
    return chosen;
  for (const [exerciseIndex, exercise] of workout.exercises.entries()) {
    const setIndex = exercise.sets.findIndex(
      (set) => !set.done && !set.skipped,
    );
    if (setIndex >= 0) return { exerciseIndex, setIndex };
  }
  return undefined;
}

/**
 * The chosen set after a Done or Skip on `marked`: a chosen set that is
 * marked or cleared hands the selection back to the next set to handle.
 */
export function chosenAfterMark(chosen: SetPlace | null, marked: SetPlace) {
  return samePlace(chosen, marked) ? null : chosen;
}

/**
 * The change Done or Skip makes to a set. On a set already marked that way
 * it clears the mark; otherwise it sets the mark and clears the other one.
 */
export function markChange(
  set: SetEntry,
  mark: "done" | "skipped",
): Pick<SetEntry, "done" | "skipped"> {
  return mark === "done"
    ? { done: !set.done, skipped: false }
    : { skipped: !set.skipped, done: false };
}

/** A set's status circle: done, skipped, in progress for the selected set, else planned. */
export function setState(set: SetEntry, selected: boolean) {
  if (set.done) return "done" as const;
  if (set.skipped) return "skipped" as const;
  return selected ? ("inProgress" as const) : ("planned" as const);
}

/** An exercise's status circle: done or skipped once every set is handled, in progress while current, else planned. */
export function exerciseState(exercise: Exercise, current: boolean) {
  if (exercise.sets.every((set) => set.done || set.skipped))
    return exercise.sets.some((set) => set.done)
      ? ("done" as const)
      : ("skipped" as const);
  return current ? ("inProgress" as const) : ("planned" as const);
}

type Mark = Pick<SetEntry, "done" | "skipped">;

/**
 * The last Done or Skip on this device, held in memory so Undo can put it
 * back: the set, its mark before and after, and the rest deadline before
 * and after.
 */
export type MarkUndo = {
  place: SetPlace;
  before: Mark;
  after: Mark;
  restBefore: number | null;
  restAfter: number | null;
  /** The earlier rest's full length, when this device saw it start. */
  restStartBefore: RestStart | null;
};

const markOf = ({ done, skipped }: SetEntry): Mark => ({ done, skipped });

/** The Undo for a Done or Skip that changed `before` to `after`, or null when the set's mark didn't change. */
export function markUndo(
  before: Workout,
  after: Workout,
  place: SetPlace,
  restStart: RestStart | null = null,
): MarkUndo | null {
  const was = before.exercises[place.exerciseIndex]?.sets[place.setIndex];
  const now = after.exercises[place.exerciseIndex]?.sets[place.setIndex];
  if (!was || !now || (was.done === now.done && was.skipped === now.skipped))
    return null;
  return {
    place,
    before: markOf(was),
    after: markOf(now),
    restBefore: before.restUntil,
    restAfter: after.restUntil,
    restStartBefore:
      restStart?.deadline === before.restUntil ? restStart : null,
  };
}

/** Whether Undo still applies: the workout is unfinished and the set keeps the mark the press gave it. */
export function canUndoMark(
  workout: Workout,
  undo: MarkUndo | null,
): undo is MarkUndo {
  const set =
    undo &&
    workout.exercises[undo.place.exerciseIndex]?.sets[undo.place.setIndex];
  return (
    workout.finishedAt === null &&
    Boolean(set) &&
    set?.done === undo?.after.done &&
    set?.skipped === undo?.after.skipped
  );
}

/**
 * The workout after Undo: the set's mark goes back to what it was, and the
 * rest goes back too when the press started it and nobody has changed it
 * since. Values and every other change stay. A finished workout, or a set
 * marked differently since, is left alone, which is null.
 */
export function undoMark(workout: Workout, undo: MarkUndo): Workout | null {
  if (!canUndoMark(workout, undo)) return null;
  const { exerciseIndex, setIndex } = undo.place;
  const restStarted =
    undo.restAfter !== undo.restBefore && workout.restUntil === undo.restAfter;
  return {
    ...workout,
    restUntil: restStarted ? undo.restBefore : workout.restUntil,
    exercises: workout.exercises.map((exercise, i) =>
      i !== exerciseIndex
        ? exercise
        : {
            ...exercise,
            sets: exercise.sets.map((set, j) =>
              j === setIndex ? { ...set, ...undo.before } : set,
            ),
          },
    ),
  };
}

/** Undo's accessible name: "Undo Squat set 2 done", "… skipped" or "Undo clearing Squat set 2". */
export function undoMarkLabel(set: string, undo: MarkUndo) {
  if (undo.after.done) return `Undo ${set} done`;
  if (undo.after.skipped) return `Undo ${set} skipped`;
  return `Undo clearing ${set}`;
}
