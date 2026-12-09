import type { Workout } from "@bent/fitness-contracts/domain";
import { setState } from "@bent/fitness-contracts/workout-session";
import type { SetPlace } from "@bent/fitness-contracts/workout-session";
export { applySetChange, restChoices, suggestedRest } from "@bent/fitness-contracts/timing";
export {
  chosenAfterMark,
  currentExercise,
  exerciseState,
  markChange,
  selectedSet,
  setState,
} from "@bent/fitness-contracts/workout-session";
export type { SetPlace } from "@bent/fitness-contracts/workout-session";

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

/** A rest as it was started on this iPhone: its deadline and full length in seconds. */
export type RestStart = { deadline: number; seconds: number };

/** The rest a save started at `at`, when it set a new deadline. */
export function startedRest(before: number | null, after: number | null, at: number): RestStart | null {
  return after !== null && after !== before ? { deadline: after, seconds: Math.round((after - at) / 1000) } : null;
}

/**
 * The full length of the running rest, for "of 2:00" and the bar, when
 * this iPhone recorded it as the rest started. A rest it didn't see start,
 * such as one already running when the logger opens, has none.
 */
export function recordedLength(restStart: RestStart | null, restUntil: number | null) {
  return restStart !== null && restStart.deadline === restUntil ? restStart.seconds : null;
}
