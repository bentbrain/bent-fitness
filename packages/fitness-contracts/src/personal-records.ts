import { formatShortDate } from "./domain";
import type { RecordEntry, Settings } from "./domain";
import { easyRuns } from "./key-lifts";
import { pointText } from "./progress";
import type { StrengthPoint, StrengthSeries } from "./progress";
import { runPace } from "./running";
import { formatDuration } from "./timing";

type Units = Settings["units"];

/** An exercise's personal record: its best session in its strength series. */
export type StrengthRecord = {
  point: StrengthPoint;
  /** The set as the strength cards show it, such as "25 kg × 8". */
  text: string;
  /** The date as "Fri 20 Nov". */
  day: string;
  /** The record as one sentence. */
  spoken: string;
};

/**
 * Whether `a` beats `b`. Timed holds rank by seconds. Other exercises rank
 * by load, then reps, as each session's best set does; bands record no
 * load, so they rank by reps.
 */
function beats(
  a: StrengthPoint,
  b: StrengthPoint,
  mode: StrengthSeries["mode"],
) {
  const [first, second] =
    mode === "seconds"
      ? (["value", "loadKg"] as const)
      : (["loadKg", "value"] as const);
  return (
    a[first] > b[first] || (a[first] === b[first] && a[second] > b[second])
  );
}

/**
 * The best session in a strength series, from the same sessions the
 * strength card charts, so corrections, linked custom exercises, sides and
 * bands count the same way. The first session to reach it keeps the record.
 * Null with no sessions.
 */
export function strengthRecord(
  series: Pick<StrengthSeries, "mode" | "load" | "side" | "points">,
  units: Units,
): StrengthRecord | null {
  let best: StrengthPoint | undefined;
  for (const point of series.points)
    if (!best || beats(point, best, series.mode)) best = point;
  if (!best) return null;
  const text = pointText(best, series, units);
  const day = formatShortDate(best.date);
  return { point: best, text, day, spoken: `Record, ${text} on ${day}` };
}

/**
 * The distance ranges run records compare, shortest first. Each range runs
 * from its lower distance up to, but not including, the next. Runs under
 * 1 km set no record.
 */
export const runRecordRanges = [
  { key: "1-5", label: "1–5 km", spoken: "1 to 5 kilometres", min: 1, max: 5 },
  {
    key: "5-10",
    label: "5–10 km",
    spoken: "5 to 10 kilometres",
    min: 5,
    max: 10,
  },
  {
    key: "10-21",
    label: "10–21.1 km",
    spoken: "10 to 21.1 kilometres",
    min: 10,
    max: 21.1,
  },
  {
    key: "21+",
    label: "21.1 km and longer",
    spoken: "21.1 kilometres and longer",
    min: 21.1,
    max: Infinity,
  },
] as const;

export const runRecordsCopy = {
  title: "Run records",
  note: "Fastest average pace in each distance range, from whole runs without set steps.",
} as const;

/** The fastest run in one distance range. */
export type RunRecord = {
  /** The distance range's key. */
  key: (typeof runRecordRanges)[number]["key"];
  /** The distance range, such as "5–10 km". */
  range: string;
  /** The run's record ID. */
  id: string;
  date: string;
  /** Average pace, such as "5:12 /km". */
  pace: string;
  /** The run, such as "6.2 km in 32:14 · Sat 14 Nov". */
  detail: string;
  /** The record as one sentence. */
  spoken: string;
};

/** "1 hour 2 minutes 14 seconds", for spoken labels. */
function durationWords(totalSeconds: number) {
  const words = (value: number, unit: string) =>
    value ? `${value} ${unit}${value === 1 ? "" : "s"}` : "";
  return [
    words(Math.floor(totalSeconds / 3600), "hour"),
    words(Math.floor((totalSeconds % 3600) / 60), "minute"),
    words(totalSeconds % 60, "second"),
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * The fastest average pace in each distance range, from the runs the easy
 * run pace uses: whole runs without set steps, with a distance. A run
 * counts in the range its distance, rounded as shown, falls in. The first
 * run to reach a pace keeps the record. Ranges without a run are left out.
 */
export function runRecords(
  settings: Settings,
  records: RecordEntry[],
): RunRecord[] {
  const runs = easyRuns(settings, records);
  return runRecordRanges.flatMap((range) => {
    let best: (typeof runs)[number] | undefined;
    for (const run of runs) {
      const km = Math.round(run.distanceKm * 100) / 100;
      if (km < range.min || km >= range.max) continue;
      if (!best || run.seconds < best.seconds) best = run;
    }
    if (!best) return [];
    const km = Math.round(best.distanceKm * 100) / 100;
    const total = Math.round(best.minutes * 60);
    const day = formatShortDate(best.date);
    const pace = runPace(best.seconds);
    return [
      {
        key: range.key,
        range: range.label,
        id: best.id,
        date: best.date,
        pace: `${pace} /km`,
        detail: `${km} km in ${formatDuration(total)} · ${day}`,
        spoken: `${range.spoken}: ${pace} per kilometre, ${km} kilometres in ${durationWords(total)} on ${day}`,
      },
    ];
  });
}
