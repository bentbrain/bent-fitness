import { addDays, displayLoad, formatShortDate, mondayOf, trainingRecords } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { resultKindOf, strengthSeries } from "@bent/fitness-contracts/progress";
import type { StrengthSeries, WeekSessions } from "@bent/fitness-contracts/progress";
import { runPace } from "@bent/fitness-contracts/running";

type Units = Settings["units"];

/** The weeks Progress looks back over. */
export const progressWeeks = 8;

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
const windowStart = (today: string) => addDays(mondayOf(today), -7 * (progressWeeks - 1));

/** A lift's measure: load when it changes or is weighed, otherwise reps or seconds. */
function liftMeasure(series: StrengthSeries, points: StrengthSeries["points"], units: Units) {
  if (series.mode === "seconds")
    return { values: points.map((point) => point.value), unit: "s", spokenUnit: "seconds", format: String };
  const weighed = series.load !== "band" && points.some((point) => point.loadKg > 0);
  if (weighed)
    return {
      values: points.map((point) => round(displayLoad(point.loadKg, units))),
      unit: units,
      spokenUnit: units === "kg" ? "kilograms" : "pounds",
      format: String,
    };
  return { values: points.map((point) => point.value), unit: "reps", spokenUnit: "reps", format: String };
}

/** "↑6" or "↓2", and the words for it; nothing when it didn't change. */
function changeOf(first: number, last: number, unit: string, higherIsBetter = true, format = (n: number) => String(n)) {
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
function liftKind(settings: Settings, records: RecordEntry[], series: StrengthSeries): SessionKind {
  const workoutId = series.points.at(-1)?.workoutId;
  const workout = trainingRecords(records).find((record) => record.id === workoutId)?.data;
  return workout?.kind === "workout" ? resultKindOf(settings, workout) : "other";
}

/**
 * Each exercise done in the weeks Progress looks back over, most recent
 * first: its latest best set, the change since the first session in those
 * weeks and the values to draw.
 */
function strengthLifts(settings: Settings, records: RecordEntry[], today: string): KeyLift[] {
  const start = windowStart(today);
  return strengthSeries(records, settings.exerciseLinks).flatMap((series) => {
    const points = series.points.filter((point) => point.date >= start && point.date <= today);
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
        kind: liftKind(settings, records, series),
        value,
        ...(change ? { change: { text: change.text, better: change.better } } : {}),
        values: measure.values,
        spoken: [series.name, `${measure.format(last)} ${measure.spokenUnit}`, change?.spoken]
          .filter(Boolean)
          .join(", "),
      },
    ];
  });
}

/** Seconds per kilometre for each run with a distance in the weeks shown, oldest first. */
export function runPaces(records: RecordEntry[], today: string) {
  const start = windowStart(today);
  return (
    trainingRecords(records)
      .flatMap((record) =>
        record.data.kind === "run" &&
        record.data.distanceKm > 0 &&
        record.data.date >= start &&
        record.data.date <= today
          ? [
              {
                id: record.id,
                date: record.data.date,
                updatedAt: record.updatedAt,
                seconds: Math.round((record.data.minutes * 60) / record.data.distanceKm),
              },
            ]
          : [],
      )
      // Runs on the same day follow the order they were last saved.
      .sort(
        (a, b) => a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id),
      )
  );
}

/** The easy run pace as a key lift: lower is better, so the sparkline draws faster higher. */
export function runPaceLift(records: RecordEntry[], today: string): KeyLift | null {
  const paces = runPaces(records, today);
  const first = paces[0];
  const last = paces.at(-1);
  if (!first || !last) return null;
  const change = changeOf(first.seconds, last.seconds, "per kilometre", false, runPace);
  return {
    key: "run-pace",
    name: "Easy run pace",
    kind: "run",
    value: `${runPace(last.seconds)} /km`,
    ...(change ? { change: { text: change.text, better: change.better } } : {}),
    values: paces.map((pace) => -pace.seconds),
    spoken: ["Easy run pace", `${runPace(last.seconds)} per kilometre`, change?.spoken].filter(Boolean).join(", "),
  };
}

/** The key lifts on the overview: the three most recent exercises and the run pace. */
export function keyLifts(settings: Settings, records: RecordEntry[], today: string): KeyLift[] {
  const pace = runPaceLift(records, today);
  return [...strengthLifts(settings, records, today).slice(0, 3), ...(pace ? [pace] : [])];
}

const kindNames: Record<Exclude<SessionKind, "a" | "b" | "c">, string> = { run: "Run", other: "Other" };

/** A session colour's name for legends: the routine's name for A, B and C. */
export function kindName(settings: Settings, kind: SessionKind) {
  if (kind === "run" || kind === "other") return kindNames[kind];
  return settings.routines[["a", "b", "c"].indexOf(kind)]?.name ?? "Other";
}

/**
 * The weeks the chart shows, from the plan start or the first week with a
 * session, and each week's label: the date, with the month when it changes.
 */
export function sessionColumns(weeks: WeekSessions[], startDate: string) {
  const start = mondayOf(startDate);
  const shown = weeks.filter((_, index) =>
    weeks.slice(0, index + 1).some((earlier) => earlier.monday >= start || earlier.blocks.length),
  );
  let month = "";
  return shown.map((week) => {
    const [, day = "", name = ""] = formatShortDate(week.monday).split(" ");
    const label = name === month ? day : `${day} ${name}`;
    month = name;
    return { ...week, label };
  });
}

/** A week's column as words, such as "Week of 30 Nov: Strength B, Run done; Strength A planned". */
export function weekSpoken(settings: Settings, week: WeekSessions) {
  const names = (state: "done" | "planned") =>
    week.blocks.filter((block) => block.state === state).map((block) => kindName(settings, block.kind));
  const done = names("done");
  const planned = names("planned");
  const parts = [
    done.length ? `${done.join(", ")} done` : "nothing done",
    planned.length ? `${planned.join(", ")} planned` : undefined,
  ].filter(Boolean);
  return `Week of ${formatShortDate(week.monday).slice(4)}: ${parts.join("; ")}`;
}
