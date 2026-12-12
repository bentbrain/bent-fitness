import type { Workout } from "@bent/fitness-contracts/domain";
import { setState } from "@bent/fitness-contracts/workout-session";
import type { SetPlace } from "@bent/fitness-contracts/workout-session";
export {
  applySetChange,
  recordedLength,
  restChoices,
  startedRest,
  suggestedRest,
} from "@bent/fitness-contracts/timing";
export type { RestStart } from "@bent/fitness-contracts/timing";
export {
  canUndoMark,
  chosenAfterMark,
  currentExercise,
  exerciseState,
  markChange,
  markUndo,
  selectedSet,
  setState,
  undoMark,
  undoMarkLabel,
} from "@bent/fitness-contracts/workout-session";
export type { MarkUndo, SetPlace } from "@bent/fitness-contracts/workout-session";

/*
 * Session rules for the workout logger: set progress, the next set, rest
 * choices and the changes that set actions, rest controls and finishing make.
 */

export type SetEntry = Workout["exercises"][number]["sets"][number];

/** How long "Rest done" stays on screen after a rest ends. */
export const restNoticeSeconds = 10 * 60;

/** Set counts and the next set to handle. */
export function sessionProgress(workout: Workout) {
  const sets = workout.exercises.flatMap((exercise) =>
    exercise.sets.map((set, index) => ({ set, index, name: exercise.prescription.name })),
  );
  const next = sets.find((item) => !item.set.done && !item.set.skipped);
  const completed = sets.filter((item) => item.set.done).length;
  const skipped = sets.filter((item) => item.set.skipped).length;
  return {
    total: sets.length,
    completed,
    skipped,
    next: next ? { name: next.name, index: next.index } : undefined,
    /** Handled sets as a fraction from 0 to 1. */
    fraction: sets.length ? (completed + skipped) / sets.length : 0,
  };
}

/** "3/12 sets done · 1 skipped" */
export function progressText(progress: { total: number; completed: number; skipped: number }) {
  return `${progress.completed}/${progress.total} sets done${progress.skipped > 0 ? ` · ${progress.skipped} skipped` : ""}`;
}

/** Whether the "Rest done" state shows for the rest that ended at `endedDeadline`. */
export function restDoneShowing(endedDeadline: number | null, restUntil: number | null, now: number) {
  return endedDeadline !== null && endedDeadline === restUntil && now - endedDeadline < restNoticeSeconds * 1000;
}

/** The announcement once a rest ends. */
export function restAnnouncement(next: { name: string; index: number } | undefined) {
  return `Rest done.${next ? ` Next: ${next.name}, set ${next.index + 1}.` : " Every set is handled."}`;
}

/** The change that finishes a workout. */
export function finishChange(now: Date) {
  return (workout: Workout): Workout => ({ ...workout, finishedAt: now.toISOString(), restUntil: null });
}

/** One status circle per set, in order, for the set track. */
export function setTrack(workout: Workout, selected: SetPlace | undefined) {
  return workout.exercises.flatMap((exercise, exerciseIndex) =>
    exercise.sets.map((set, setIndex) =>
      setState(set, selected?.exerciseIndex === exerciseIndex && selected.setIndex === setIndex),
    ),
  );
}

/** "5 of 12 sets handled" */
export function trackLabel(progress: { total: number; completed: number; skipped: number }) {
  return `${progress.completed + progress.skipped} of ${progress.total} sets handled`;
}

/** How far the − 15 s and + 15 s buttons move a rest. */
export const restStep = 15;

/**
 * The rest's new deadline after moving it by `seconds`. A rest moved to
 * now or earlier ends, which is a deadline of null.
 */
export function moveRest(restUntil: number, seconds: number, now: number) {
  const next = restUntil + seconds * 1000;
  return next > now ? next : null;
}

/** Whether the rest's digits beat: once a second over its last 3 seconds. */
export function restBeats(remaining: number) {
  return remaining > 0 && remaining <= 3;
}

/** The line under Rest done: the next set, or that every set is handled. */
export function nextSetText(next: { name: string; index: number } | undefined) {
  return next ? `Next: ${next.name}, set ${next.index + 1}` : "Every set is handled.";
}
