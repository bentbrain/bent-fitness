import { z } from "zod";

/**
 * Records contract 11 stores run details: what Apple Health recorded during
 * a run, summarised on iPhone. They hold splits, step results, a pace,
 * heart rate, cadence and elevation series, and run totals. They never hold
 * the GPS route: elevation is metres above the run's lowest point.
 *
 * Fitness keeps the details of each Apple Health run apart from the record
 * the run became or matched, and serves them one run at a time. The run
 * record carries a `RunDetailsSummary`.
 */
export const runDetailsContract = 11;

/** Up to 200 kilometre splits, the longest run Fitness records being 500 km. */
export const maximumRunSplits = 200;
/** Points in the series a chart draws. */
export const maximumRunSeriesPoints = 120;
export const maximumRunStepResults = 40;

const bpm = z.number().int().min(25).max(250);
const seconds = z.number().finite().nonnegative().max(86400);
const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !text.includes("\0"), "Remove the null character.");

/** One kilometre, or the part kilometre the run ended with. */
export const runSplitSchema = z
  .object({
    /** Moving seconds this split took. */
    seconds: seconds.positive(),
    /** 1000 for a whole kilometre; less for the last one. */
    metres: z.number().finite().positive().max(1000),
    heartRate: bpm.optional().describe("Average beats per minute"),
    ascentMetres: z.number().finite().nonnegative().max(2000).optional(),
    descentMetres: z.number().finite().nonnegative().max(2000).optional(),
  })
  .strict();

/** How a planned run step ended, as Apple Watch recorded it. */
export const runStepEndings = [
  "targetReached",
  "runnerAdvanced",
  "runEnded",
] as const;

/** A planned run step and what the runner did in it. */
export const runStepResultSchema = z
  .object({
    index: z
      .number()
      .int()
      .min(0)
      .max(maximumRunStepResults - 1),
    name: label(80),
    metric: z.enum(["time", "distance"]),
    target: z.number().int().positive().max(50000),
    pace: z
      .object({
        fast: z.number().int().min(60).max(1800),
        slow: z.number().int().min(60).max(1800),
      })
      .strict()
      .optional(),
    seconds,
    metres: z.number().finite().nonnegative().max(500000),
    ending: z.enum(runStepEndings),
    heartRate: bpm.optional(),
  })
  .strict();

/**
 * One point of the run's series, evenly spaced over moving time. Each field
 * other than `t` is present only when Health recorded it near then.
 */
export const runSeriesPointSchema = z
  .object({
    /** Moving seconds since the start. */
    t: seconds,
    /** Metres covered since the start. */
    m: z.number().finite().nonnegative().max(500000).optional(),
    hr: bpm.optional(),
    /** Metres above the run's lowest recorded point. */
    el: z.number().finite().min(0).max(9000).optional(),
    /** Steps per minute. */
    cad: z.number().int().min(0).max(300).optional(),
  })
  .strict();

export const runDetailsSchema = z
  .object({
    /** Seconds spent moving, without pauses. */
    movingSeconds: seconds.positive(),
    /** Seconds from start to finish, pauses included. */
    elapsedSeconds: seconds.positive(),
    heartRate: z
      .object({ average: bpm, maximum: bpm })
      .strict()
      .refine((hr) => hr.average <= hr.maximum, "Check the heart rate.")
      .optional(),
    /** Average steps per minute. */
    cadence: z.number().int().min(0).max(300).optional(),
    energyKcal: z.number().finite().nonnegative().max(20000).optional(),
    ascentMetres: z.number().finite().nonnegative().max(20000).optional(),
    descentMetres: z.number().finite().nonnegative().max(20000).optional(),
    powerWatts: z.number().finite().nonnegative().max(2000).optional(),
    strideMetres: z.number().finite().nonnegative().max(5).optional(),
    groundContactMs: z.number().finite().nonnegative().max(2000).optional(),
    verticalOscillationCm: z.number().finite().nonnegative().max(50).optional(),
    weather: z
      .object({
        celsius: z.number().finite().min(-60).max(60),
        humidityPercent: z.number().finite().min(0).max(100).optional(),
        condition: label(40).optional(),
      })
      .strict()
      .optional(),
    /** Apple Health's workout effort score, 1 (easy) to 10 (all out). */
    effort: z.number().min(1).max(10).optional(),
    splits: z.array(runSplitSchema).max(maximumRunSplits),
    steps: z.array(runStepResultSchema).max(maximumRunStepResults).optional(),
    series: z.array(runSeriesPointSchema).max(maximumRunSeriesPoints),
  })
  .strict()
  .refine(
    (details) => details.movingSeconds <= details.elapsedSeconds + 1,
    "Moving time can't be longer than the run.",
  )
  .refine(seriesInOrder, "Run series points must be in order.");

/** Whether time and distance never go backwards along the series. */
function seriesInOrder(details: { series: RunSeriesPoint[] }) {
  let t = 0;
  let m = 0;
  for (const point of details.series) {
    if (point.t < t || (point.m !== undefined && point.m < m)) return false;
    t = point.t;
    m = point.m ?? m;
  }
  return true;
}

/** The largest details version: 48 bits of a digest of the details. */
export const maximumRunDetailsVersion = 2 ** 48;
const version = z.number().int().positive().max(maximumRunDetailsVersion);

/**
 * What a run record says about the details Fitness stores for it: their
 * version, which differs whenever the details do, and the figures run
 * lists show. Fitness sets it; saves from apps and assistants keep it.
 */
export const runDetailsSummarySchema = z
  .object({
    version,
    movingSeconds: seconds.positive(),
    averageHeartRate: bpm.optional(),
    ascentMetres: z.number().finite().nonnegative().max(20000).optional(),
  })
  .strict();

/** The summary a run record carries for these details. */
export function runDetailsSummary(
  details: RunDetails,
  version: number,
): RunDetailsSummary {
  return {
    version,
    movingSeconds: details.movingSeconds,
    ...(details.heartRate
      ? { averageHeartRate: details.heartRate.average }
      : {}),
    ...(details.ascentMetres !== undefined
      ? { ascentMetres: details.ascentMetres }
      : {}),
  };
}

type SeriesField = "m" | "hr" | "el" | "cad";

/**
 * How much of a series field a sender read: the distance covered for `m`,
 * the number of points with a value for the others.
 */
function seriesAmount(series: RunSeriesPoint[], field: SeriesField) {
  if (field === "m")
    return series.reduce((most, point) => Math.max(most, point.m ?? 0), 0);
  return series.filter((point) => point[field] !== undefined).length;
}
const splitMetres = (splits: RunSplit[]) =>
  splits.reduce((sum, split) => sum + split.metres, 0);
/** The stored point at the same share of the run as point `index` of `count`. */
function sameShare<T>(stored: T[], index: number, count: number) {
  if (count <= 1 || stored.length <= 1) return stored[0];
  return stored[Math.round((index * (stored.length - 1)) / (count - 1))];
}

/**
 * Details for a run Fitness already has details for, sent again, perhaps
 * by another iPhone that reads less of Apple Health. Each measurement keeps
 * its stored values unless the new details have it as fully: a
 * measurement the sender couldn't read is left out, and splits or a
 * series field covering less of the run don't replace the stored ones.
 * Splits and planned steps that match in number keep the stored values
 * the new ones lack.
 */
export function mergeRunDetails(
  stored: RunDetails,
  incoming: RunDetails,
): RunDetails {
  const incomingSplits =
    splitMetres(incoming.splits) > 0 &&
    splitMetres(incoming.splits) >= splitMetres(stored.splits);
  const splits = !incomingSplits
    ? stored.splits
    : incoming.splits.length === stored.splits.length
      ? incoming.splits.map((split, index) => ({
          ...stored.splits[index],
          ...split,
        }))
      : incoming.splits;
  const fromIncoming = (field: SeriesField) => {
    const amount = seriesAmount(incoming.series, field);
    return amount > 0 && amount >= seriesAmount(stored.series, field);
  };
  const take = {
    m: fromIncoming("m"),
    hr: fromIncoming("hr"),
    el: fromIncoming("el"),
    cad: fromIncoming("cad"),
  };
  // A series with no field to take adds nothing, so the stored one stays.
  const series = !Object.values(take).some(Boolean)
    ? stored.series
    : incoming.series.map((point, index): RunSeriesPoint => {
        const match = sameShare(stored.series, index, incoming.series.length);
        const m = take.m ? point.m : match?.m;
        const hr = take.hr ? point.hr : match?.hr;
        const el = take.el ? point.el : match?.el;
        const cad = take.cad ? point.cad : match?.cad;
        return {
          t: point.t,
          ...(m === undefined ? {} : { m }),
          ...(hr === undefined ? {} : { hr }),
          ...(el === undefined ? {} : { el }),
          ...(cad === undefined ? {} : { cad }),
        };
      });
  const storedSteps = stored.steps ?? [];
  const steps =
    !incoming.steps || incoming.steps.length < storedSteps.length
      ? stored.steps
      : incoming.steps.length === storedSteps.length
        ? incoming.steps.map((step, index) => ({
            ...storedSteps[index],
            ...step,
          }))
        : incoming.steps;
  const weather =
    stored.weather && incoming.weather
      ? { ...stored.weather, ...incoming.weather }
      : (incoming.weather ?? stored.weather);
  return {
    ...stored,
    ...incoming,
    splits,
    series,
    ...(steps ? { steps } : {}),
    ...(weather ? { weather } : {}),
  };
}

/** One run's details, as Fitness serves them. */
export const storedRunDetailsSchema = z
  .object({
    runId: z.string().uuid(),
    version,
    details: runDetailsSchema,
  })
  .strict();

export type RunSplit = z.infer<typeof runSplitSchema>;
export type RunStepResult = z.infer<typeof runStepResultSchema>;
export type RunSeriesPoint = z.infer<typeof runSeriesPointSchema>;
export type RunDetails = z.infer<typeof runDetailsSchema>;
export type RunDetailsSummary = z.infer<typeof runDetailsSummarySchema>;
export type StoredRunDetails = z.infer<typeof storedRunDetailsSchema>;
