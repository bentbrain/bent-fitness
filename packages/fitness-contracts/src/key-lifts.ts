import {
  addDays,
  displayLoad,
  isWalk,
  mondayOf,
  recordedTime,
  trainingRecords,
} from "./domain";
import type { RecordEntry, Settings } from "./domain";
import type { SessionKind } from "./logbook";
import { resultKindOf, strengthSeries } from "./progress";
import type { StrengthSeries } from "./progress";
import { runPace } from "./running";
import { runSessions } from "./week";

type Units = Settings["units"];

/** The weeks Progress looks back over. */
export const progressWeeks = 8;

/**
 * Words the overview's trends list shares. It holds recent exercises of any
 * kind and the easy run pace, so its heading doesn't call them lifts.
 */
export const keyLiftsCopy = {
  title: `Trends · ${progressWeeks} weeks`,
  empty:
    "Finish a workout or an easy run with a distance to see your trends here.",
} as const;

/** A lift or the run pace, with its latest value, its change and a sparkline. */
export type KeyLift = {
  key: string;
  name: string;
  kind: SessionKind;
  /** The latest value with its unit, such as "22 kg" or "6:05 /km". */
  value: string;
  /** The change across the weeks shown, such as "↑6" or "↓0:20"; absent with one value or no change. */
  change?: { text: string; better: boolean };
  /** The values to draw, oldest first, with higher meaning better. */
  values: number[];
  /** The row as one sentence. */
  spoken: string;
};

const round = (value: number) => Math.round(value * 100) / 100;

/** The first day inside the weeks Progress looks back over. */
const windowStart = (today: string) =>
  addDays(mondayOf(today), -7 * (progressWeeks - 1));

/** A lift's measure: load when it changes or is weighed, otherwise reps or seconds. */
function liftMeasure(
  series: StrengthSeries,
  points: StrengthSeries["points"],
  units: Units,
) {
  if (series.mode === "seconds")
    return {
      values: points.map((point) => point.value),
      unit: "s",
      spokenUnit: "seconds",
      format: String,
    };
  const weighed =
    series.load !== "band" && points.some((point) => point.loadKg > 0);
  if (weighed)
    return {
      values: points.map((point) => round(displayLoad(point.loadKg, units))),
      unit: units,
      spokenUnit: units === "kg" ? "kilograms" : "pounds",
      format: String,
    };
  return {
    values: points.map((point) => point.value),
    unit: "reps",
    spokenUnit: "reps",
    format: String,
  };
}

/** "↑6" or "↓2", and the words for it; nothing when it didn't change. */
function changeOf(
  first: number,
  last: number,
  unit: string,
  higherIsBetter = true,
  format = (n: number) => String(n),
) {
  const delta = round(last - first);
  if (!delta) return undefined;
  const up = delta > 0;
  return {
    text: `${up ? "↑" : "↓"}${format(Math.abs(delta))}`,
    better: up === higherIsBetter,
    spoken: `${up ? "up" : "down"} ${format(Math.abs(delta))} ${unit} in ${progressWeeks} weeks`,
  };
}

/** The colour of the session a lift was last done in. */
function liftKind(
  settings: Settings,
  workoutsById: Map<string, RecordEntry["data"]>,
  series: StrengthSeries,
): SessionKind {
  const workoutId = series.points.at(-1)?.workoutId;
  const workout = workoutId ? workoutsById.get(workoutId) : undefined;
  return workout?.kind === "workout"
    ? resultKindOf(settings, workout)
    : "other";
}

/**
 * Each exercise done in the weeks Progress looks back over, most recent
 * first: its latest best set, the change since the first session in those
 * weeks and the values to draw.
 */
function strengthLifts(
  settings: Settings,
  records: RecordEntry[],
  today: string,
): KeyLift[] {
  const start = windowStart(today);
  const workoutsById = new Map<string, RecordEntry["data"]>();
  for (const record of trainingRecords(records))
    if (record.data.kind === "workout")
      workoutsById.set(record.id, record.data);
  return strengthSeries(records, settings.exerciseLinks).flatMap((series) => {
    const points = series.points.filter(
      (point) => point.date >= start && point.date <= today,
    );
    if (!points.length) return [];
    const measure = liftMeasure(series, points, settings.units);
    const first = measure.values[0] ?? 0;
    const last = measure.values.at(-1) ?? 0;
    const value = `${measure.format(last)} ${measure.unit}`;
    const change = changeOf(first, last, measure.spokenUnit);
    return [
      {
        key: series.key,
        name: series.name,
        kind: liftKind(settings, workoutsById, series),
        value,
        ...(change
          ? { change: { text: change.text, better: change.better } }
          : {}),
        values: measure.values,
        spoken: [
          series.name,
          `${measure.format(last)} ${measure.spokenUnit}`,
          change?.spoken,
        ]
          .filter(Boolean)
          .join(", "),
      },
    ];
  });
}

/**
 * Every easy run with a distance, oldest first, with its seconds per
 * kilometre. Runs with set steps, such as intervals, and walks are left out.
 */
export function easyRuns(settings: Settings, records: RecordEntry[]) {
  const runs = runSessions(settings, records);
  return (
    trainingRecords(records)
      .flatMap((record) =>
        record.data.kind === "run" &&
        !isWalk(record.data) &&
        !runs.get(record.id)?.structured &&
        record.data.distanceKm > 0
          ? [
              {
                id: record.id,
                date: record.data.date,
                recorded: recordedTime(record),
                distanceKm: record.data.distanceKm,
                minutes: record.data.minutes,
                seconds: Math.round(
                  (record.data.minutes * 60) / record.data.distanceKm,
                ),
              },
            ]
          : [],
      )
      // Runs on the same day follow the order they were recorded.
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.recorded.localeCompare(b.recorded) ||
          a.id.localeCompare(b.id),
      )
  );
}

/** Each easy run with a distance in the weeks shown, oldest first. */
export function runPaces(
  settings: Settings,
  records: RecordEntry[],
  today: string,
) {
  const start = windowStart(today);
  return easyRuns(settings, records).filter(
    (run) => run.date >= start && run.date <= today,
  );
}

/** The easy run pace as a key lift: lower is better, so the sparkline draws faster higher. */
export function runPaceLift(
  settings: Settings,
  records: RecordEntry[],
  today: string,
): KeyLift | null {
  const paces = runPaces(settings, records, today);
  const first = paces[0];
  const last = paces.at(-1);
  if (!first || !last) return null;
  const change = changeOf(
    first.seconds,
    last.seconds,
    "per kilometre",
    false,
    runPace,
  );
  return {
    key: "run-pace",
    name: "Easy run pace",
    kind: "run",
    value: `${runPace(last.seconds)} /km`,
    ...(change ? { change: { text: change.text, better: change.better } } : {}),
    values: paces.map((pace) => -pace.seconds),
    spoken: [
      "Easy run pace",
      `${runPace(last.seconds)} per kilometre`,
      change?.spoken,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/** The overview's trends: the three most recent exercises and the easy run pace. */
export function keyLifts(
  settings: Settings,
  records: RecordEntry[],
  today: string,
): KeyLift[] {
  const pace = runPaceLift(settings, records, today);
  return [
    ...strengthLifts(settings, records, today).slice(0, 3),
    ...(pace ? [pace] : []),
  ];
}
