import { formatShortDate, trainingRecords } from "./domain";
import type { RecordEntry, Settings, Workout } from "./domain";
import {
  pointText,
  strengthChange,
  strengthSeries,
  strengthSeriesKey,
} from "./progress";
import { formatRunClock, formatRunDuration } from "./running";

/** A finished workout's length from start to finish, in seconds. */
export function workoutSeconds(
  workout: Pick<Workout, "startedAt" | "finishedAt" | "healthDuration">,
) {
  if (workout.healthDuration) return workout.healthDuration;
  if (!workout.finishedAt) return undefined;
  const seconds =
    (Date.parse(workout.finishedAt) - Date.parse(workout.startedAt)) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** One line of a comparison: what it measures, this time's result and the change. */
export type ComparisonRow = {
  key: string;
  /** "Duration", or the exercise's name. */
  label: string;
  /** This session's result, such as "46:00" or "22 kg × 10". */
  value: string;
  /** "+2 kg", "−4 min" or "No change". */
  change: string;
  /** Whether the change is a heavier, longer or more-reps best set. */
  better: boolean;
  /** The row as one sentence, for screen readers. */
  spoken: string;
};

export type WorkoutComparison =
  | {
      /** The routine's earlier finished session this one compares with. */
      previous: { id: string; date: string };
      /** "Since Thu 1 Jan". */
      title: string;
      rows: ComparisonRow[];
    }
  | {
      previous: null;
      /** Says the next session of the routine compares with this one. */
      title: string;
      rows: [];
    };

type FinishedWorkout = RecordEntry & { data: Workout };

/** Finished workouts with corrections applied, oldest first, as strengthSeries orders them. */
function finishedWorkouts(records: RecordEntry[]) {
  return trainingRecords(records)
    .flatMap((record): FinishedWorkout[] =>
      record.data.kind === "workout" && record.data.finishedAt
        ? [{ ...record, data: record.data }]
        : [],
    )
    .sort(
      (a, b) =>
        a.data.date.localeCompare(b.data.date) ||
        (a.data.finishedAt ?? "").localeCompare(b.data.finishedAt ?? ""),
    );
}

/** A change as it reads mid-sentence: "no change", "+2 kg". */
const spokenChange = (change: string) =>
  change === "No change" ? "no change" : change;

/** Compare the whole seconds shown on each workout's clock. */
function durationChange(before: number, seconds: number) {
  const delta = Math.round(seconds) - Math.round(before);
  if (!delta) return "No change";
  return `${delta > 0 ? "+" : "−"}${formatRunDuration(Math.abs(delta))}`;
}

/**
 * How finished workout `workoutId` compares with the routine's previous
 * finished session: its duration, then each exercise both sessions completed,
 * in this workout's order, by best set as Progress charts it. Corrections
 * apply and removed workouts don't count. The routine's first session has no
 * previous one, and says so. Undefined when `workoutId` isn't a finished
 * workout.
 */
export function workoutComparison(
  records: RecordEntry[],
  workoutId: string,
  settings: Pick<Settings, "units" | "exerciseLinks">,
): WorkoutComparison | undefined {
  const workouts = finishedWorkouts(records);
  const index = workouts.findIndex(({ id }) => id === workoutId);
  const current = workouts[index];
  if (!current) return undefined;
  let previous: FinishedWorkout | undefined;
  for (const workout of workouts.slice(0, index))
    if (workout.data.routineId === current.data.routineId) previous = workout;
  if (!previous)
    return {
      previous: null,
      title: `First ${current.data.name} in History. Your next one will show what changed.`,
      rows: [],
    };
  const since = formatShortDate(previous.data.date);
  const rows: ComparisonRow[] = [];
  const seconds = workoutSeconds(current.data);
  const before = workoutSeconds(previous.data);
  if (seconds !== undefined && before !== undefined) {
    const value = formatRunClock(seconds);
    const change = durationChange(before, seconds);
    rows.push({
      key: "duration",
      label: "Duration",
      value,
      change,
      better: false,
      spoken: `Duration ${value}, ${spokenChange(change)} since ${since}`,
    });
  }
  const { units, exerciseLinks } = settings;
  const series = new Map(
    strengthSeries([previous, current], exerciseLinks).map((entry) => [
      entry.key,
      entry,
    ]),
  );
  for (const exercise of current.data.exercises) {
    const key = strengthSeriesKey(exercise.prescription, exerciseLinks);
    const entry = series.get(key);
    // Each series shows once, at the exercise that first records it.
    series.delete(key);
    const [from, to] = entry?.points ?? [];
    if (
      !entry ||
      from?.workoutId !== previous.id ||
      to?.workoutId !== current.id
    )
      continue;
    const value = pointText(to, entry, units);
    const change = strengthChange(from, to, entry, units);
    rows.push({
      key,
      label: entry.name,
      value,
      change,
      better:
        to.loadKg > from.loadKg ||
        (to.loadKg === from.loadKg && to.value > from.value),
      spoken: `${entry.name} ${value}, ${spokenChange(change)} since ${since}`,
    });
  }
  return {
    previous: { id: previous.id, date: previous.data.date },
    title: `Since ${since}`,
    rows,
  };
}
