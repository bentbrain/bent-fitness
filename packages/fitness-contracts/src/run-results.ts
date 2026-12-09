import type { RunDetails, RunStepResult } from "./run-details";
import { formatRunClock, runPace, runStepTarget } from "./running";

/**
 * The run results screen's rules, shared by the website and the iPhone
 * app: kilometre splits, the series charts, heart-rate zones and planned
 * steps, all from a run's stored details.
 */

/** A pace in seconds per kilometre, as `5:12 /km`. */
export function paceText(secondsPerKm: number) {
  return `${runPace(Math.round(secondsPerKm))} /km`;
}

export type SplitRow = {
  /** `1`, `2`… or the part kilometre the run ended with, such as `0.64`. */
  label: string;
  seconds: number;
  /** Seconds per kilometre. */
  pace: number;
  heartRate?: number;
  ascentMetres?: number;
  descentMetres?: number;
  /** Metres gained over the split, less metres lost, rounded; absent without either. */
  elevationChange?: number;
  /** The bar's length: the fastest split's pace over this one's, 0–1. */
  share: number;
  fastest: boolean;
  /** The part kilometre the run ended with. */
  partial: boolean;
  /** The row read aloud. */
  spoken: string;
};

/** The splits as rows, with each one's pace bar and the fastest marked. */
export function splitRows(details: RunDetails): SplitRow[] {
  const paces = details.splits.map(
    (split) => split.seconds / (split.metres / 1000),
  );
  const whole = details.splits.map((split, index) =>
    split.metres >= 999 ? paces[index]! : Infinity,
  );
  const candidates = whole.some(Number.isFinite) ? whole : paces;
  const fastestPace = Math.min(...candidates);
  const fastestIndex = candidates.indexOf(fastestPace);
  return details.splits.map((split, index) => {
    const pace = paces[index]!;
    const partial = split.metres < 999;
    const label = partial
      ? (split.metres / 1000).toFixed(2)
      : String(index + 1);
    const change =
      split.ascentMetres === undefined && split.descentMetres === undefined
        ? undefined
        : Math.round((split.ascentMetres ?? 0) - (split.descentMetres ?? 0));
    const spoken = [
      `${partial ? `Last ${Math.round(split.metres)} metres` : `Kilometre ${label}`}, ${paceText(pace).replace(" /km", " a kilometre")}`,
      split.heartRate ? `${split.heartRate} bpm` : undefined,
      change
        ? `${change > 0 ? "up" : "down"} ${Math.abs(change)} m`
        : undefined,
      index === fastestIndex ? "fastest split" : undefined,
    ];
    return {
      label,
      seconds: split.seconds,
      pace,
      ...(split.heartRate === undefined ? {} : { heartRate: split.heartRate }),
      ...(split.ascentMetres === undefined
        ? {}
        : { ascentMetres: split.ascentMetres }),
      ...(split.descentMetres === undefined
        ? {}
        : { descentMetres: split.descentMetres }),
      ...(change === undefined ? {} : { elevationChange: change }),
      share: Math.min(1, fastestPace / pace),
      fastest: index === fastestIndex,
      partial,
      spoken: spoken.filter(Boolean).join(", "),
    };
  });
}

export const runSeriesMeasures = [
  "pace",
  "heartRate",
  "elevation",
  "cadence",
] as const;
export type RunSeriesMeasure = (typeof runSeriesMeasures)[number];

export type RunSeries = {
  /** Kilometres when the run has a distance, otherwise minutes. */
  axis: "distance" | "time";
  points: { x: number; y: number }[];
};

/** Paces outside 2:00–20:00 /km are GPS noise, not running. */
const plausiblePace = { fastest: 120, slowest: 1200 };

function median3(values: number[]) {
  return values.map((value, index) => {
    if (index === 0 || index === values.length - 1) return value;
    const around = [values[index - 1]!, value, values[index + 1]!].sort(
      (a, b) => a - b,
    );
    return around[1]!;
  });
}

/**
 * One measure of the run over its distance, or over moving time when the
 * run has no distance. Pace comes from the distance between neighbouring
 * points, smoothed over three to take out GPS spikes. Null when fewer than
 * two points have the measure.
 */
export function runSeries(
  details: RunDetails,
  measure: RunSeriesMeasure,
): RunSeries | null {
  const series = details.series;
  const hasDistance =
    series.length > 1 &&
    series.every((point) => point.m !== undefined) &&
    (series.at(-1)?.m ?? 0) > 0;
  const axis = hasDistance ? "distance" : "time";
  const x = (point: (typeof series)[number]) =>
    hasDistance ? (point.m ?? 0) / 1000 : point.t / 60;
  let points: RunSeries["points"] = [];
  if (measure === "pace") {
    if (!hasDistance) return null;
    for (let index = 1; index < series.length; index++) {
      const from = series[index - 1]!;
      const to = series[index]!;
      const metres = (to.m ?? 0) - (from.m ?? 0);
      if (metres <= 0) continue;
      const pace = (to.t - from.t) / (metres / 1000);
      if (pace >= plausiblePace.fastest && pace <= plausiblePace.slowest)
        points.push({ x: x(to), y: pace });
    }
    const smoothed = median3(points.map((point) => point.y));
    points = points.map((point, index) => ({
      x: point.x,
      y: smoothed[index]!,
    }));
  } else {
    const field = { heartRate: "hr", elevation: "el", cadence: "cad" } as const;
    for (const point of series) {
      const value = point[field[measure]];
      if (value !== undefined) points.push({ x: x(point), y: value });
    }
  }
  return points.length >= 2 ? { axis, points } : null;
}

/**
 * The average a chart states. It comes from the run's totals, not the
 * smoothed series: moving time over distance for pace, and Apple Health's
 * averages for heart rate and cadence. Elevation states the climb instead.
 */
export function seriesAverage(
  details: RunDetails,
  measure: RunSeriesMeasure,
  distanceKm: number,
): number | undefined {
  if (measure === "pace")
    return distanceKm > 0 ? details.movingSeconds / distanceKm : undefined;
  if (measure === "heartRate") return details.heartRate?.average;
  if (measure === "cadence") return details.cadence;
  return undefined;
}

const spokenPace = (secondsPerKm: number) =>
  paceText(secondsPerKm).replace(" /km", " a kilometre");

/**
 * What VoiceOver reads for one chart: its range and its average, such as
 * "Pace from 4:38 to 6:21 a kilometre, average 5:29 a kilometre, over
 * 5.4 km".
 */
export function seriesSummary(
  details: RunDetails,
  measure: RunSeriesMeasure,
  series: RunSeries,
  distanceKm: number,
): string {
  const values = series.points.map((point) => point.y);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const average = seriesAverage(details, measure, distanceKm);
  const end = series.points.at(-1)?.x ?? 0;
  const over =
    series.axis === "distance"
      ? `over ${Math.round(end * 10) / 10} km`
      : `over ${Math.round(end)} minutes`;
  const parts =
    measure === "pace"
      ? [
          `Pace from ${paceText(low).replace(" /km", "")} to ${spokenPace(high)}`,
          average === undefined ? undefined : `average ${spokenPace(average)}`,
        ]
      : measure === "heartRate"
        ? [
            `Heart rate from ${Math.round(low)} to ${Math.round(high)} bpm`,
            average === undefined ? undefined : `average ${average} bpm`,
          ]
        : measure === "cadence"
          ? [
              `Cadence from ${Math.round(low)} to ${Math.round(high)} steps a minute`,
              average === undefined ? undefined : `average ${average}`,
            ]
          : [
              `Elevation from ${Math.round(low)} to ${Math.round(high)} metres`,
              details.ascentMetres === undefined
                ? undefined
                : `${Math.round(details.ascentMetres)} metres climbed`,
            ];
  return [...parts.filter(Boolean), over].join(", ");
}

/** Heart-rate zones start at these shares of the maximum heart rate. */
export const heartRateZoneStarts = [0.5, 0.6, 0.7, 0.8, 0.9] as const;

/** The maximum heart rate estimated from age: 220 − age. */
export function estimatedMaxHeartRate(
  age: number | null | undefined,
): number | null {
  return age ? 220 - age : null;
}

export type HeartRateZone = {
  zone: 1 | 2 | 3 | 4 | 5;
  /** The zone's lowest beats per minute; zone 1 also holds anything below. */
  from: number;
  /** The zone's highest beats per minute; zone 5 has none. */
  to?: number;
  /** Such as "Aerobic". */
  name: string;
  /** Moving seconds in the zone. */
  seconds: number;
  /** The zone's part of the time with a heart rate, 0–1. */
  share: number;
};

/**
 * Where each zone starts in beats per minute, rounded once, so the chart,
 * the split dots, the ranges and the totals all use the same thresholds.
 */
export function heartRateZoneStartsFor(maxHeartRate: number) {
  return heartRateZoneStarts.map((share) => Math.round(maxHeartRate * share));
}

/** The zone, 1–5, a heart rate falls in, given the zones' starts in bpm. */
export function heartRateZoneOf(bpm: number, starts: readonly number[]) {
  return (
    Math.max(
      0,
      starts.findLastIndex((start) => bpm >= start),
    ) + 1
  );
}

/**
 * Moving time in each of five heart-rate zones, from the series. The zones
 * start at 50, 60, 70, 80 and 90% of a maximum estimated from age. Null
 * without an age or a heart rate, so no zones are guessed.
 */
export function heartRateZones(
  details: RunDetails,
  age: number | null | undefined,
): { maxHeartRate: number; zones: HeartRateZone[] } | null {
  const maxHeartRate = estimatedMaxHeartRate(age);
  if (!maxHeartRate) return null;
  const starts = heartRateZoneStartsFor(maxHeartRate);
  const points = details.series;
  const seconds = [0, 0, 0, 0, 0];
  for (let index = 0; index < points.length; index++) {
    const hr = points[index]!.hr;
    if (hr === undefined) continue;
    // Each point stands for half the time to each neighbour.
    const before =
      index > 0 ? (points[index]!.t - points[index - 1]!.t) / 2 : 0;
    const after =
      index < points.length - 1
        ? (points[index + 1]!.t - points[index]!.t) / 2
        : 0;
    seconds[heartRateZoneOf(hr, starts) - 1]! += before + after;
  }
  const total = seconds.reduce((sum, value) => sum + value, 0);
  if (!total) return null;
  return {
    maxHeartRate,
    zones: starts.map((from, index) => ({
      zone: (index + 1) as HeartRateZone["zone"],
      from,
      ...(index < starts.length - 1 ? { to: starts[index + 1]! - 1 } : {}),
      name: runResultsCopy.zoneNames[index]!,
      seconds: seconds[index]!,
      share: seconds[index]! / total,
    })),
  };
}

export type StepRow = {
  index: number;
  name: string;
  /** The plan, such as `1 km` or `5 min`. */
  target: string;
  /** What the runner did: the time of a distance step, the distance of a time step. */
  actual: string;
  /** Seconds per kilometre, when the step covered distance. */
  pace?: number;
  /** The planned pace range, such as `4:35–4:50`. */
  paceRange?: string;
  /** The pace against the planned range; absent without a range or a pace. */
  paceTarget?: StepPaceTarget;
  /** Seconds a kilometre outside the range, either way; absent inside it. */
  offSeconds?: number;
  /**
   * The pace read aloud, with how far it was from the range, such as
   * "4:57 a kilometre, 7 seconds slower than the target".
   */
  paceSpoken?: string;
  heartRate?: number;
  /** Whether the step reached its target; one that didn't is skipped. */
  reached: boolean;
  /** Read aloud for how the step ended. */
  ending: string;
};

export type StepPaceTarget = "onTarget" | "slower" | "faster";

/**
 * The colour a step's pace takes on both platforms: the done colour inside
 * the planned range, the missed colour outside it either way. The spoken
 * pace says which way and by how much, so the colour isn't the only signal.
 */
export const stepPaceTones = {
  onTarget: "done",
  slower: "missed",
  faster: "missed",
} as const satisfies Record<StepPaceTarget, string>;

const secondsText = (seconds: number) =>
  `${seconds} ${seconds === 1 ? "second" : "seconds"}`;

/** Where a pace falls against a planned range, and how it reads aloud. */
function stepPace(pace: number, range?: { fast: number; slow: number }) {
  const rounded = Math.round(pace);
  const spoken = spokenPace(rounded);
  if (!range) return { paceSpoken: spoken };
  if (rounded > range.slow)
    return {
      paceTarget: "slower" as const,
      offSeconds: rounded - range.slow,
      paceSpoken: `${spoken}, ${secondsText(rounded - range.slow)} slower than the target`,
    };
  if (rounded < range.fast)
    return {
      paceTarget: "faster" as const,
      offSeconds: range.fast - rounded,
      paceSpoken: `${spoken}, ${secondsText(range.fast - rounded)} faster than the target`,
    };
  return {
    paceTarget: "onTarget" as const,
    paceSpoken: `${spoken}, within the target`,
  };
}

/** How each ending reads aloud. */
export const runStepEndingLabels: Record<RunStepResult["ending"], string> = {
  targetReached: "Target reached",
  runnerAdvanced: "Moved on before the target",
  runEnded: "Run ended in this step",
};

/** The planned steps as rows: the plan, what happened and the pace against its range. */
export function stepRows(details: RunDetails): StepRow[] {
  return (details.steps ?? []).map((step) => {
    const pace =
      step.metres > 0 ? step.seconds / (step.metres / 1000) : undefined;
    const actual =
      step.metric === "distance"
        ? formatRunClock(step.seconds)
        : step.metres >= 1000
          ? `${(step.metres / 1000).toFixed(2)} km`
          : `${Math.round(step.metres)} m`;
    return {
      index: step.index,
      name: step.name,
      target: runStepTarget(step),
      ...(step.pace
        ? {
            paceRange: `${runPace(step.pace.fast)}–${runPace(step.pace.slow)}`,
          }
        : {}),
      actual,
      ...(pace === undefined ? {} : { pace, ...stepPace(pace, step.pace) }),
      ...(step.heartRate === undefined ? {} : { heartRate: step.heartRate }),
      reached: step.ending === "targetReached",
      ending: runStepEndingLabels[step.ending],
    };
  });
}

/** One moment of the run with every measure recorded near it, for the shared scrubber. */
export type RunTrackPoint = {
  /** Kilometres, or minutes when the run has no distance. */
  x: number;
  /** Moving seconds since the start. */
  t: number;
  m?: number;
  /** Seconds a kilometre, smoothed. */
  pace?: number;
  hr?: number;
  el?: number;
  cad?: number;
};

export type RunTrack = {
  axis: "distance" | "time";
  points: RunTrackPoint[];
  /** The last point's `x`. */
  end: number;
};

/**
 * The series as one track, every measure at the same moments, so one
 * scrubber reads them all. Pace is worked out as `runSeries` does it; a
 * point without a plausible pace has none. Null with fewer than two points.
 */
export function runTrack(details: RunDetails): RunTrack | null {
  const series = details.series;
  if (series.length < 2) return null;
  const hasDistance =
    series.every((point) => point.m !== undefined) &&
    (series.at(-1)?.m ?? 0) > 0;
  const raw = series.map((point, index) => {
    if (!hasDistance || index === 0) return undefined;
    const from = series[index - 1]!;
    const metres = (point.m ?? 0) - (from.m ?? 0);
    if (metres <= 0) return undefined;
    const pace = (point.t - from.t) / (metres / 1000);
    return pace >= plausiblePace.fastest && pace <= plausiblePace.slowest
      ? pace
      : undefined;
  });
  const known = raw.flatMap((pace, index) =>
    pace === undefined ? [] : [index],
  );
  const smoothed = median3(known.map((index) => raw[index]!));
  const pace = new Map(known.map((index, at) => [index, smoothed[at]!]));
  const points = series.map((point, index) => ({
    x: hasDistance ? (point.m ?? 0) / 1000 : point.t / 60,
    t: point.t,
    ...(point.m === undefined ? {} : { m: point.m }),
    ...(pace.has(index) ? { pace: pace.get(index)! } : {}),
    ...(point.hr === undefined ? {} : { hr: point.hr }),
    ...(point.el === undefined ? {} : { el: point.el }),
    ...(point.cad === undefined ? {} : { cad: point.cad }),
  }));
  return {
    axis: hasDistance ? "distance" : "time",
    points,
    end: points.at(-1)!.x,
  };
}

/** A planned step's stretch of the run, on the track's axis. */
export type RunStepBand = {
  index: number;
  from: number;
  to: number;
  pace?: { fast: number; slow: number };
  /** Steps with a pace range are named and numbered, such as `Fast 2`. */
  label?: string;
};

/**
 * Where each planned step sits along the run, from the steps' distances
 * (or times, for a run without distance) in order.
 */
export function runStepBands(
  details: RunDetails,
  axis: RunTrack["axis"],
): RunStepBand[] {
  const steps = [...(details.steps ?? [])].sort((a, b) => a.index - b.index);
  const ranged = steps.filter((step) => step.pace);
  const count = new Map<string, number>();
  for (const step of ranged)
    count.set(step.name, (count.get(step.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  let at = 0;
  return steps.map((step) => {
    const length = axis === "distance" ? step.metres / 1000 : step.seconds / 60;
    const band: RunStepBand = { index: step.index, from: at, to: at + length };
    at += length;
    if (!step.pace) return band;
    const number = (seen.get(step.name) ?? 0) + 1;
    seen.set(step.name, number);
    return {
      ...band,
      pace: step.pace,
      label: count.get(step.name)! > 1 ? `${step.name} ${number}` : step.name,
    };
  });
}

/**
 * The paces the route and splits colour between: the slowest and fastest
 * twentieth of the track's paces, rounded out to 10 seconds, at least
 * 30 seconds apart.
 */
export function paceColourRange(
  track: RunTrack,
): { slow: number; fast: number } | null {
  const paces = track.points
    .flatMap((point) => (point.pace === undefined ? [] : [point.pace]))
    .sort((a, b) => a - b);
  if (paces.length < 2) return null;
  const at = (share: number) =>
    paces[Math.min(paces.length - 1, Math.floor(share * paces.length))]!;
  let fast = Math.floor(at(0.05) / 10) * 10;
  let slow = Math.ceil(at(0.95) / 10) * 10;
  if (slow - fast < 30) {
    const middle = (slow + fast) / 2;
    fast = Math.floor((middle - 15) / 10) * 10;
    slow = Math.ceil((middle + 15) / 10) * 10;
  }
  return { slow, fast };
}

/** Words the run results screens share. */
export const runResultsCopy = {
  splits: "Splits",
  steps: "Planned steps",
  viewResults: "View results",
  pace: "Pace",
  heartRate: "Heart rate",
  zones: "Heart-rate zones",
  cadence: "Cadence",
  elevation: "Elevation",
  // A no-break space keeps the number with its unit when the line wraps.
  zonesFrom: (maxHeartRate: number) =>
    `Zones from an estimated maximum heart rate of ${maxHeartRate}\u00a0bpm (220 minus your age).`,
  zonesNeedAge: "Add your age in Profile to see heart-rate zones.",
  routeOnIphone: "Drawn from Apple Health on this iPhone.",
  routeMissing: "This run's route couldn't be loaded on this iPhone.",
  effort: (effort: number) => `Effort ${effort}/10`,
  loadFailed: "Run details didn't load. Pull to try again.",
  none: "This run has no details from Apple Health.",
  removed: "This run is no longer in your records.",
  fastest: "Fastest",
  time: "Time",
  selectedAt: "Selected",
  paceAndHeartRate: "Pace and heart rate",
  paceKey: "per km, faster is higher",
  heartRateKey: (maxHeartRate: number | null) =>
    maxHeartRate ? `bpm, zones from ${maxHeartRate} max` : "bpm",
  bothPaceKey: "Pace /km, left",
  bothHeartRateKey: "Heart rate bpm, right",
  cadenceKey: "steps per min",
  elevationRange: (low: number, high: number) => `Elevation ${low}–${high} m`,
  scrubHint: "Drag across the charts to read any moment.",
  chartHint: "Swipe up or down to move through the run.",
  run: "Run",
  routeLabel: (distanceKm: number, slow: string, fast: string) =>
    `Route map, ${distanceKm} km, coloured by pace from ${slow} (lightest) to ${fast} a kilometre (deepest), with start and finish`,
  faster: "faster",
  zoneNames: ["Recovery", "Easy", "Aerobic", "Threshold", "Maximum"],
  share: "Share",
  movingTime: "Moving time",
  distance: "Distance",
  averagePace: "Average pace",
  kilometres: "km",
  minutes: "min",
  // What screen readers say for a moment on the charts; `{value}` is the figure.
  distanceValue: "{value} km",
  paceValue: "{value} a kilometre",
  heartRateValue: "{value} bpm",
  elevationValue: "{value} metres",
  cadenceValue: "{value} steps a minute",
  // The heart-rate zone at the cursor: shown beside the zone's dot, and
  // spoken after the bpm; `{value}` is the zone's number, 1 to 5.
  zoneLabel: "Z{value}",
  zoneValue: "zone {value}",
};
