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
/**
 * Records contract 18 adds `distanceMetres` to run details: the Apple
 * Health workout's own total distance, which the iPhone matches the
 * route's workout on. Fitness stores it once it stores 18.
 */
export const workoutDistanceContract = 18;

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
 * One point of the run's series, evenly spaced over moving time, each at
 * its own time. Each field other than `t` is present only when Health
 * recorded it near then.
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
    /**
     * Records contract 18: the Apple Health workout's total distance in
     * metres, absent when Health recorded none.
     */
    distanceMetres: z.number().finite().nonnegative().max(500000).optional(),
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
  .refine(seriesInOrder, "Run series points must be in order.")
  .refine(
    (details) =>
      new Set(details.steps?.map((step) => step.index)).size ===
      (details.steps?.length ?? 0),
    "Each planned step appears once.",
  );

/** Whether time and distance never go backwards along the series. */
function seriesInOrder(details: { series: RunSeriesPoint[] }) {
  let t = -1;
  let m = 0;
  for (const point of details.series) {
    if (point.t <= t || (point.m !== undefined && point.m < m)) return false;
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

/**
 * How the lists in run details line up between two sends: splits by their
 * position, series points by their time and planned steps by their index.
 */
const listKeys: Record<string, (item: unknown, position: number) => number> = {
  splits: (_item, position) => position,
  series: (item) => numberField(item, "t"),
  steps: (item) => numberField(item, "index"),
};
function numberField(item: unknown, field: string) {
  if (!item || typeof item !== "object" || !(field in item)) return NaN;
  const value: unknown = Reflect.get(item, field);
  return typeof value === "number" ? value : NaN;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A value without its null properties, at any depth. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== null)
      .map(([key, item]) => [key, withoutNulls(item)]),
  );
}

/**
 * Merges a value sent again into the stored one. A missing or null value
 * keeps the stored one and a present value replaces it. Objects merge by
 * property and the lists in `listKeys` by their key, so nothing stored
 * goes because a send left it out.
 */
function mergeKept(stored: unknown, incoming: unknown, field = ""): unknown {
  if (incoming === undefined || incoming === null) return stored;
  if (isRecord(stored) && isRecord(incoming)) {
    const merged: Record<string, unknown> = { ...stored };
    for (const [key, value] of Object.entries(incoming))
      merged[key] = mergeKept(stored[key], value, key);
    return merged;
  }
  const key = listKeys[field];
  if (key && Array.isArray(stored) && Array.isArray(incoming)) {
    const items = new Map<number, unknown>();
    stored.forEach((item, position) => items.set(key(item, position), item));
    incoming.forEach((item, position) => {
      const at = key(item, position);
      items.set(at, mergeKept(items.get(at), item));
    });
    return [...items.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, item]) => item);
  }
  return incoming;
}

/**
 * Run details as a sender sent them, merged into the details Fitness
 * stores for the run, perhaps sent by another iPhone that reads less of
 * Apple Health. Every value the sender has replaces the stored one, and
 * everything it leaves out or sends as null keeps its stored value:
 * splits merge by position, series points by time and planned steps by
 * index. Only the merged details have to match `runDetailsSchema`, so a
 * resend can leave out any field. A series that would no longer fit the
 * contract, such as two series on different times that make more points
 * than the limit, keeps the stored one, and details that don't fit it
 * otherwise keep the stored details. Without stored details, the sent
 * ones must match the schema on their own. Returns undefined when there
 * is nothing to store.
 */
export function mergeRunDetails(
  stored: RunDetails | undefined,
  sent: unknown,
): RunDetails | undefined {
  const incoming = withoutNulls(sent);
  if (!stored) {
    const parsed = runDetailsSchema.safeParse(incoming);
    return parsed.success ? parsed.data : undefined;
  }
  if (!isRecord(incoming)) return stored;
  const merged = runDetailsSchema.safeParse(mergeKept(stored, incoming));
  if (merged.success) return merged.data;
  // The stored series, as it is.
  const withStoredSeries = runDetailsSchema.safeParse(
    mergeKept(stored, { ...incoming, series: undefined }),
  );
  return withStoredSeries.success ? withStoredSeries.data : stored;
}

/**
 * Run details as a sender sent them, without the fields of contracts after
 * `contract`, the one Fitness stores, so Fitness keeps only details every
 * build it serves can read.
 */
export function runDetailsFor(contract: number, sent: unknown): unknown {
  if (contract >= workoutDistanceContract || !isRecord(sent)) return sent;
  if (!("distanceMetres" in sent)) return sent;
  return Object.fromEntries(
    Object.entries(sent).filter(([key]) => key !== "distanceMetres"),
  );
}

/**
 * The distance in metres the iPhone matches a run's Apple Health workout
 * on, to draw its route: the workout's own total when the details carry it
 * (records contract 18), otherwise the distance the splits or the series
 * reach, otherwise the run's distance in Fitness. Undefined without any of
 * them, and the route matches on moving time alone.
 */
export function routeMetres(
  details: RunDetails,
  distanceKm: number,
): number | undefined {
  if (details.distanceMetres !== undefined && details.distanceMetres > 0)
    return details.distanceMetres;
  const splits = details.splits.reduce(
    (total, split) => total + split.metres,
    0,
  );
  const series = details.series.reduce(
    (most, point) => Math.max(most, point.m ?? 0),
    0,
  );
  const measured = Math.max(splits, series);
  if (measured > 0) return measured;
  return distanceKm > 0 ? distanceKm * 1000 : undefined;
}

/** One run's details, as Fitness serves them. */
export const storedRunDetailsSchema = z
  .object({
    runId: z.string().uuid(),
    version,
    /**
     * When the Apple Health workout started, so the iPhone can find it in
     * Health and draw its route there. The route never leaves the iPhone.
     */
    start: z.string().datetime({ offset: true }),
    details: runDetailsSchema,
  })
  .strict();

export type RunSplit = z.infer<typeof runSplitSchema>;
export type RunStepResult = z.infer<typeof runStepResultSchema>;
export type RunSeriesPoint = z.infer<typeof runSeriesPointSchema>;
export type RunDetails = z.infer<typeof runDetailsSchema>;
export type RunDetailsSummary = z.infer<typeof runDetailsSummarySchema>;
export type StoredRunDetails = z.infer<typeof storedRunDetailsSchema>;
