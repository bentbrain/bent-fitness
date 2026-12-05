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
 * other than `t` and `m` is present only when Health recorded it near then.
 */
export const runSeriesPointSchema = z
  .object({
    /** Moving seconds since the start. */
    t: seconds,
    /** Metres covered since the start. */
    m: z.number().finite().nonnegative().max(500000),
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
  .refine(
    (details) =>
      details.series.every(
        (point, index, all) =>
          index === 0 ||
          (point.t >= (all[index - 1]?.t ?? 0) &&
            point.m >= (all[index - 1]?.m ?? 0)),
      ),
    "Run series points must be in order.",
  );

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

/**
 * Details for a run Fitness already has details for, sent again. A sender
 * that couldn't read a measurement leaves it out, so measurements the
 * stored details have and the new ones lack are kept. Splits, planned
 * steps and series points keep theirs while the new details have as many
 * of them.
 */
export function mergeRunDetails(
  stored: RunDetails,
  incoming: RunDetails,
): RunDetails {
  const splits =
    incoming.splits.length === stored.splits.length
      ? incoming.splits.map((split, index) => ({
          ...stored.splits[index],
          ...split,
        }))
      : incoming.splits;
  const series =
    incoming.series.length === stored.series.length
      ? incoming.series.map((point, index) => ({
          ...stored.series[index],
          ...point,
        }))
      : incoming.series;
  const steps =
    incoming.steps &&
    stored.steps &&
    incoming.steps.length === stored.steps.length
      ? incoming.steps.map((step, index) => ({
          ...stored.steps?.[index],
          ...step,
        }))
      : (incoming.steps ?? stored.steps);
  return {
    ...stored,
    ...incoming,
    splits,
    series,
    ...(steps ? { steps } : {}),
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
