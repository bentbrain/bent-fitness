import type { Workout } from "./domain";

/*
 * The workout logger's set rules, shared by the website and the iPhone app:
 * which exercise is open, which set Done and Skip act on, each set's and
 * exercise's status circle, how Done and Skip mark and clear a set, and
 * which typed values leaving the workout would lose.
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

/**
 * Fields typed in `typed` that the device hasn't kept: missing from `kept`,
 * the values last written to device storage, or different there. Once the
 * valid values are saved to the account, any field left here would be lost
 * by leaving the workout.
 */
export function unkeptKeys<Entry>(
  typed: Record<string, Entry>,
  kept: Record<string, Entry>,
) {
  return Object.entries(typed)
    .filter(
      ([key, entry]) => JSON.stringify(kept[key]) !== JSON.stringify(entry),
    )
    .map(([key]) => key);
}
