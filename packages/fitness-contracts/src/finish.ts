import { z } from "zod";
import type { RecordEntry, Workout } from "./domain";

/*
 * Noticing a strength workout someone forgot to finish, shared by the
 * website, the iPhone app and, through the iPhone, the Apple Watch: when the
 * last set was marked, when to remind the person, when to finish for them,
 * and the end time a late finish saves.
 */

const minute = 60_000;
/** Reminders once every set is done or skipped, after the last activity. */
const handledReminders = [3 * minute, 15 * minute] as const;
/** Reminders while sets are left. Longer than any rest or wait for equipment. */
const leftReminders = [15 * minute, 45 * minute] as const;
/** When a workout with every set handled finishes by itself. */
const finishAfter = 30 * minute;
/** From here, Finish offers the last set's time as well as now. */
const lateAfter = 5 * minute;

/**
 * What a device remembers about the workout in progress. Saved workouts
 * don't say when each set was marked, so each device notes the time of the
 * save that last changed the marks. Times are epoch milliseconds.
 */
const setClockSchema = z.object({
  /** In lower case, since older builds queued upper-case IDs. */
  workoutId: z.string(),
  marks: z.string(),
  activity: z.string(),
  /** When a set was last marked, or null before the first. */
  setAt: z.number().nullable(),
  /** When a mark, a value, the notes or the rest last changed. */
  activeAt: z.number(),
  /** "Still training" was chosen, so this workout gets no more reminders. */
  quiet: z.boolean(),
});
export type SetClock = z.infer<typeof setClockSchema>;

/** Reads a stored clock, or null when it's missing or unreadable. */
export function parseSetClock(raw: string | null | undefined): SetClock | null {
  if (!raw) return null;
  try {
    return setClockSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

const everySet = (workout: Workout) =>
  workout.exercises.flatMap((exercise) => exercise.sets);

/** How many sets are neither done nor skipped. */
export function setsLeft(workout: Workout) {
  return everySet(workout).filter((set) => !set.done && !set.skipped).length;
}

const anyDone = (workout: Workout) => everySet(workout).some((set) => set.done);

/**
 * The clock for a workout in progress as this device now shows it. A save
 * that reaches Fitness later than it was made changes the record's time but
 * not its sets, so the clock keeps the time the set was marked.
 */
export function nextSetClock(
  previous: SetClock | null,
  record: Pick<RecordEntry, "id" | "updatedAt"> & { data: Workout },
): SetClock {
  const sets = everySet(record.data);
  const marks = sets
    .map((set) => (set.done ? "d" : set.skipped ? "s" : "-"))
    .join("");
  const activity = JSON.stringify([
    record.data.restUntil,
    record.data.notes,
    sets.map(({ loadKg, value, right, rir, controlled }) => [
      loadKg,
      value,
      right,
      rir,
      controlled,
    ]),
  ]);
  const workoutId = record.id.toLowerCase();
  const saved = Date.parse(record.updatedAt);
  const known = previous?.workoutId === workoutId ? previous : null;
  if (known?.marks === marks && known.activity === activity) return known;
  return {
    workoutId,
    marks,
    activity,
    setAt:
      known?.marks === marks ? known.setAt : /[ds]/.test(marks) ? saved : null,
    activeAt: saved,
    quiet: known?.quiet ?? false,
  };
}

/** When the person was last busy: their last change, or the end of a rest or hold. */
function lastBusy(workout: Workout, clock: SetClock, holdEnd: number | null) {
  return Math.max(clock.activeAt, workout.restUntil ?? 0, holdEnd ?? 0);
}

export type FinishSchedule = {
  reminders: readonly number[];
  /** When the workout finishes by itself, or null when it waits for the person. */
  finishAt: number | null;
};

/**
 * When to remind the person about a workout and when to finish it for them,
 * or null once it's finished or they chose Still training. A workout with
 * sets left never finishes by itself, and neither does one with every set
 * skipped.
 */
export function finishSchedule(
  workout: Workout,
  clock: SetClock,
  holdEnd: number | null = null,
): FinishSchedule | null {
  if (workout.finishedAt || clock.quiet) return null;
  const busy = lastBusy(workout, clock, holdEnd);
  const handled = setsLeft(workout) === 0;
  return {
    reminders: (handled ? handledReminders : leftReminders).map(
      (after) => busy + after,
    ),
    finishAt: handled && anyDone(workout) ? busy + finishAfter : null,
  };
}

/** The end time a late finish offers, or null while now is the right one. */
export function lateFinish(
  workout: Workout,
  clock: SetClock | null,
  now: number,
): number | null {
  if (!clock || clock.setAt === null || !anyDone(workout)) return null;
  return now - clock.setAt >= lateAfter ? clock.setAt : null;
}

/**
 * When the open workout starts asking whether it's finished, or null when it
 * won't: before a set is done, or after Still training.
 */
export function finishPromptAt(
  workout: Workout,
  clock: SetClock | null,
  holdEnd: number | null = null,
): number | null {
  if (!clock || clock.setAt === null || !anyDone(workout)) return null;
  const schedule = finishSchedule(workout, clock, holdEnd);
  if (!schedule) return null;
  return setsLeft(workout) === 0
    ? lastBusy(workout, clock, holdEnd) + lateAfter
    : (schedule.reminders[0] ?? null);
}

/**
 * The workout finished at `at`. Only a finish that says so skips the sets
 * left; any other leaves them, and a workout with sets left can't be saved
 * as finished.
 */
export function finishedWorkout(
  workout: Workout,
  at: number,
  { skipLeft = false } = {},
): Workout {
  return {
    ...workout,
    finishedAt: new Date(
      Math.max(at, Date.parse(workout.startedAt)),
    ).toISOString(),
    restUntil: null,
    exercises: workout.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) =>
        !skipLeft || set.done || set.skipped ? set : { ...set, skipped: true },
      ),
    })),
  };
}

const countSets = (count: number) => `${count} ${count === 1 ? "set" : "sets"}`;

/** The words of the finish reminders and the open workout's question. `time` is the last set's time of day. */
export const finishCopy = {
  finishAt: (time: string) => `Finish at ${time}`,
  finishNow: "Finish now",
  stillTraining: "Still training",
  /** The question Finish asks when the last set was a while ago. */
  when: "When did you finish?",
  lastSet: (time: string) => `Your last set was at ${time}.`,
  prompt: (workout: Workout, time: string) => {
    const left = setsLeft(workout);
    return left === 0
      ? { title: "Ready to finish?", body: finishCopy.lastSet(time) }
      : {
          title: "Still training?",
          body: `${finishCopy.lastSet(time)} Finishing marks the ${countSets(left)} left as skipped.`,
        };
  },
  /** A reminder, or the one for a workout with nothing done, which has no time to finish at. */
  reminder: (workout: Workout, time: string | null) => {
    const left = setsLeft(workout);
    if (left === 0)
      return {
        title: `Finish ${workout.name}?`,
        body: `Every set is handled.${time ? ` ${finishCopy.lastSet(time)}` : ""}`,
      };
    return {
      title: "Still training?",
      body: time
        ? `${workout.name} has ${countSets(left)} left. ${finishCopy.lastSet(time)}`
        : `${workout.name} is still open with no sets done.`,
    };
  },
  finished: (workout: Workout, time: string) => ({
    title: `${workout.name} finished`,
    body: `Every set was handled, so it's saved with your last set at ${time} as the end.`,
  }),
};

/** Whether the workout has a done set to finish at. */
export function canFinishEarlier(workout: Workout, clock: SetClock) {
  return clock.setAt !== null && anyDone(workout);
}
