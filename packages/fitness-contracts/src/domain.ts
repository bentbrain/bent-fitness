import { runWeekday, structuredRunSchema, weeklyRunsSchema } from "./running";
import { runDetailsSummarySchema } from "./run-details";
import { z } from "zod";
import {
  catalogue,
  catalogueEntry,
  equipmentContract,
  equipmentTypes,
  levels,
  loadTypes,
  movementPatterns,
  muscles,
} from "./catalogue";
import type { EquipmentType, LoadType } from "./catalogue";

const finite = z.number().finite().nonnegative();
/** The heaviest load a set records, in kg. */
export const maximumLoadKg = 1000;
const daySchema = z.iso.date();
const label = z.string().trim().min(1).max(160);
const identifier = z.string().uuid();
export const experienceLevels = ["new", "returning", "experienced"] as const;
/**
 * Nutrients an account can choose to track besides calories and protein,
 * each in grams. `mealMax` limits one meal; `target` limits a daily target.
 */
export const nutrients = ["carbs", "fat", "fibre"] as const;
export type Nutrient = (typeof nutrients)[number];
export const nutrientInfo: Record<
  Nutrient,
  {
    label: string;
    mealMax: number;
    target: { min: number; max: number };
    /** Whether the target is a most to stay under or a least to reach. */
    aim: "most" | "least";
  }
> = {
  carbs: {
    label: "Carbs",
    mealMax: 1000,
    target: { min: 20, max: 1000 },
    aim: "most",
  },
  fat: {
    label: "Fat",
    mealMax: 500,
    target: { min: 10, max: 400 },
    aim: "most",
  },
  fibre: {
    label: "Fibre",
    mealMax: 200,
    target: { min: 5, max: 150 },
    aim: "least",
  },
};
export function isNutrient(value: unknown): value is Nutrient {
  return nutrients.some((nutrient) => nutrient === value);
}
const trackedNutrient = (nutrient: Nutrient) =>
  z
    .object({
      /** The daily target in grams, or null to track without one. */
      target: finite
        .min(nutrientInfo[nutrient].target.min)
        .max(nutrientInfo[nutrient].target.max)
        .nullable(),
    })
    .strict();
/** A meal's grams of each nutrient. A missing value was not recorded. */
const mealNutrients = {
  carbs: finite.max(nutrientInfo.carbs.mealMax).optional(),
  fat: finite.max(nutrientInfo.fat.mealMax).optional(),
  fibre: finite.max(nutrientInfo.fibre.mealMax).optional(),
};
const exerciseSchema = z
  .object({
    id: label,
    name: label,
    sets: z.number().int().min(1).max(8),
    min: finite.max(600),
    max: finite.max(600),
    mode: z.enum(["reps", "seconds"]),
    side: z.boolean(),
    rest: z.number().int().min(15).max(600),
    /** Set for exercises outside the catalogue; catalogue entries carry their own. */
    load: z.enum(loadTypes).optional(),
  })
  .strict()
  .refine(
    (e) => e.max >= e.min && e.min > 0,
    "Use a positive ordered rep or time range.",
  );
export type Exercise = z.infer<typeof exerciseSchema>;
const unique = <T>(items: readonly T[]) => new Set(items).size === items.length;
/**
 * The id prefix for exercises an assistant writes for one account. Catalogue
 * ids never start with it, so the two never collide.
 */
export const customExercisePrefix = "custom-";
/** The most custom exercises an account keeps. */
export const maximumCustomExercises = 40;
/** The most saved links from a custom exercise to a catalogue entry an account keeps. */
export const maximumExerciseLinks = 500;
/**
 * An exercise an assistant wrote for one account when the catalogue had
 * nothing that fit. It carries the catalogue's planning details and
 * starting prescription, and a written guide in place of pictures and a
 * video. Routines refer to it by `id`, with its load type.
 */
const customExerciseId = z
  .string()
  .max(64)
  .regex(
    /^custom-[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Start a custom exercise id with custom- followed by lowercase words joined by hyphens, such as custom-cable-face-pull.",
  );
export const customExerciseSchema = z
  .object({
    id: customExerciseId,
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .describe(
        "The movement's common name, such as 'Cable face pull'. Name the movement only, without people's names, injuries or other personal details.",
      ),
    equipment: z
      .array(z.enum(equipmentTypes))
      .max(6)
      .refine(unique, "List each kind of equipment once."),
    load: z.enum(loadTypes),
    pattern: z.enum(movementPatterns),
    muscles: z
      .array(z.enum(muscles))
      .min(1)
      .max(6)
      .refine(unique, "List each muscle once."),
    level: z.enum(levels).optional(),
    mode: z.enum(["reps", "seconds"]),
    side: z.boolean(),
    sets: z.number().int().min(1).max(8),
    min: finite.max(600),
    max: finite.max(600),
    rest: z.number().int().min(15).max(600),
    setup: z.string().trim().min(1).max(500),
    steps: z.array(z.string().trim().min(1).max(300)).min(1).max(6),
    avoid: z.string().trim().min(1).max(500),
  })
  .strict()
  .refine(
    (e) => e.max >= e.min && e.min > 0,
    "Use a positive ordered rep or time range.",
  )
  .refine(
    (e) =>
      e.mode === "seconds" ||
      (Number.isInteger(e.min) && Number.isInteger(e.max)),
    "Use whole numbers for a rep range.",
  );
export type CustomExercise = z.infer<typeof customExerciseSchema>;
const routineSchema = z
  .object({
    id: identifier,
    name: label,
    exercises: z.array(exerciseSchema).min(1).max(15),
  })
  .strict();
export type Routine = z.infer<typeof routineSchema>;
export const multipleSessionsContract = 7;
export const maximumExtraSessions = 7;
export const recordBodyLimit = 4.5 * 1024 * 1024;
/** A date and this ID identify its regular session, even when other sessions share the date. */
export const regularSessionId = "00000000-0000-4000-8000-000000000070";
/** Marks a workout as independent of the plan using the existing contract-7 field. */
export const unplannedWorkoutSessionId = "86266348-1dae-49bc-91bb-452dc63fa011";
const extraSessionId = identifier.refine(
  (id) => id !== regularSessionId && id !== unplannedWorkoutSessionId,
);
const extraSessionSchema = z.discriminatedUnion("type", [
  z
    .object({
      id: extraSessionId,
      type: z.literal("strength"),
      routine: routineSchema,
    })
    .strict(),
  z
    .object({
      id: extraSessionId,
      type: z.literal("run"),
      run: structuredRunSchema.optional(),
    })
    .strict(),
]);
export type ExtraSession = z.infer<typeof extraSessionSchema>;
const scheduleSchema = z.array(z.enum(["strength", "run", "rest"])).length(7);
/** Records contract 16 adds `planHistory` to settings and `recordedAt` to runs. */
export const planHistoryContract = 16;
/**
 * Records contract 17 adds `daysPerWeek` to settings and the
 * `wall-chair-counter` equipment.
 */
export const daysPerWeekContract = 17;
/**
 * Records contract 19 adds `routines` to the repeating weeks in
 * `planHistory`.
 */
export const routineHistoryContract = 19;
/** Records contract 21 stores walks as runs with `activity: "walk"`. */
export const walkContract = 21;
/** The most earlier repeating weeks settings keep. */
export const maximumPlanHistory = 100;
/**
 * A repeating week the owner replaced, and the last date it applied.
 */
const replacedWeekSchema = z
  .object({
    until: daySchema,
    schedule: scheduleSchema,
    weeklyRuns: weeklyRunsSchema.optional(),
    /**
     * Records contract 19: the routines strength days took turns through
     * while this week applied. A week without them took turns through the
     * routines of the next week that lists them, or the current ones.
     */
    routines: z.array(routineSchema).max(8).optional(),
  })
  .strict();
export type ReplacedWeek = z.infer<typeof replacedWeekSchema>;
function utf8Size(text: string) {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return bytes;
}
/** Whether settings fit in a save, with room for its envelope and reply. */
function fitsRecordBody(settings: object) {
  return utf8Size(JSON.stringify(settings)) <= recordBodyLimit - 1024;
}
/**
 * Whether settings pass the size check every build applies to a plan with
 * added sessions.
 */
export function settingsFit(settings: Record<string, unknown>) {
  return (
    !settings.extraSessions ||
    // Saves drop the oldest earlier weeks to fit, and the plan dates fit
    // in the room left for the save's envelope, so they don't count.
    fitsRecordBody({
      ...settings,
      planHistory: undefined,
      planChangedOn: undefined,
      droppedStrengthDays: undefined,
    })
  );
}
export const settingsSchema = z
  .object({
    kind: z.literal("settings"),
    timezone: z.string().refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Choose an IANA timezone."),
    units: z.enum(["kg", "lb"]),
    calories: z.number().int().min(800).max(10000),
    protein: finite.min(20).max(400),
    /** The nutrients tracked besides calories and protein. Missing ones aren't tracked. */
    nutrients: z
      .object({
        carbs: trackedNutrient("carbs"),
        fat: trackedNutrient("fat"),
        fibre: trackedNutrient("fibre"),
      })
      .partial()
      .strict()
      .optional(),
    age: z.number().int().min(16).max(120).nullable().default(null),
    heightCm: finite.min(80).max(250).nullable().default(null),
    goal: label,
    startDate: daySchema,
    introductionWeeks: z.number().int().min(0).max(8),
    schedule: scheduleSchema,
    weeklyRuns: weeklyRunsSchema.optional(),
    /**
     * Records contract 16: each repeating week the owner replaced, oldest
     * first, with the last date it applied. `schedule` and `weeklyRuns`
     * apply from the day after the newest. Without it, they have always
     * applied.
     */
    planHistory: z
      .array(replacedWeekSchema)
      .min(1)
      .max(maximumPlanHistory)
      .refine(
        (weeks) =>
          weeks.every((week, i) => i === 0 || weeks[i - 1]!.until < week.until),
        "List earlier repeating weeks oldest first, one for each date.",
      )
      .optional(),
    /**
     * Records contract 16: the date the current repeating week took
     * effect. The website and iPhone app set it when they change the week,
     * so a change they send later keeps the date it was made.
     */
    planChangedOn: daySchema.optional(),
    /**
     * Records contract 16: the strength days the plan set from `startDate`
     * up to and including `until`, counted before `planHistory` dropped the
     * weeks that cover them, so strength days keep taking turns through the
     * routines in order.
     */
    droppedStrengthDays: z
      .object({
        startDate: daySchema,
        until: daySchema,
        count: z.number().int().nonnegative().max(1_000_000),
      })
      .strict()
      .optional(),
    extraSessions: z
      .record(
        daySchema,
        z
          .array(extraSessionSchema)
          .min(1)
          .max(maximumExtraSessions)
          .refine(
            (sessions) => unique(sessions.map(({ id }) => id)),
            "Use a different ID for each session.",
          ),
      )
      .optional(),
    dayPlans: z
      .record(
        daySchema,
        z
          .object({
            type: z.enum(["strength", "run", "rest"]),
            routine: routineSchema.nullable(),
            run: structuredRunSchema.optional(),
          })
          .strict()
          .refine(
            (plan) =>
              plan.type === "strength"
                ? plan.routine !== null
                : plan.routine === null,
            "Strength days need a routine; runs and rest days do not.",
          )
          .refine(
            (plan) => plan.run === undefined || plan.type === "run",
            "Run steps belong on a run day.",
          ),
      )
      .refine(
        (value) => Object.keys(value).length <= 180,
        "Keep up to 180 dated plans. Reset older weeks to the repeating schedule.",
      )
      .optional(),
    equipment: z
      .array(
        z
          .object({ id: identifier, name: label, notes: z.string().max(500) })
          .strict(),
      )
      .max(40),
    dumbbellsKg: z.array(finite.positive().max(200)).max(60),
    /**
     * The routines strength days take turns through. A profile saved before
     * its owner chooses a plan has none, and every day is a rest day.
     */
    routines: z.array(routineSchema).max(8),
    /**
     * Whether Apple Watch speaks run cues when iPhone can't play them through
     * headphones or Bluetooth audio. Missing means it does. When false, Apple
     * Watch only taps, and iPhone speaks each cue through its current audio
     * output while it is in reach.
     */
    watchSpeech: z.boolean().optional(),
    /** Training experience, used when planning. */
    experience: z.enum(experienceLevels).optional(),
    /** The time available for one strength session, in minutes. */
    sessionMinutes: z.number().int().min(10).max(240).optional(),
    /**
     * Records contract 17: the days a week the owner wants to train, runs
     * included, as onboarding asks.
     */
    daysPerWeek: z.number().int().min(1).max(7).optional(),
    /** Injuries, conditions or movements to avoid, in the owner's words. */
    limitations: z.string().trim().max(1000).optional(),
    /** The kinds of equipment the account trains with. */
    availableEquipment: z
      .array(z.enum(equipmentTypes))
      .max(equipmentTypes.length)
      .refine(unique, "List each kind of equipment once.")
      .optional(),
    kettlebellsKg: z.array(finite.positive().max(100)).max(40).optional(),
    /** The smallest weight step for barbells, machines and cables. */
    incrementsKg: z
      .object({
        barbell: finite.min(0.1).max(50),
        machine: finite.min(0.1).max(50),
        cable: finite.min(0.1).max(50),
      })
      .partial()
      .strict()
      .optional(),
    /** Exercises an assistant wrote for this account. */
    customExercises: z
      .array(customExerciseSchema)
      .min(1)
      .max(maximumCustomExercises)
      .refine(
        (items) => unique(items.map((item) => item.id)),
        "Give each custom exercise its own id.",
      )
      .optional(),
    /**
     * Custom exercises the owner switched to a catalogue entry, by custom id,
     * so their recorded results count toward the catalogue entry.
     */
    exerciseLinks: z
      .record(customExerciseId, label)
      .refine(
        (links) => Object.keys(links).length <= maximumExerciseLinks,
        `Keep up to ${maximumExerciseLinks} exercise links.`,
      )
      .optional(),
  })
  .strict()
  .refine((settings) => settings.routines.length > 0 || !planned(settings), {
    message: "Add a routine to plan sessions.",
    path: ["routines"],
  })
  .refine(settingsFit, {
    message:
      "This plan is too large to sync. Remove older added sessions or shorten their run steps.",
    path: ["extraSessions"],
  });
export type Settings = z.infer<typeof settingsSchema>;
const setSchema = z
  .object({
    loadKg: finite.max(maximumLoadKg),
    value: finite.max(600),
    right: finite.max(600).nullable(),
    done: z.boolean(),
    skipped: z.boolean().default(false),
    rir: z.number().int().min(0).max(10),
    controlled: z.boolean(),
  })
  .strict();
export const workoutSchema = z
  .object({
    kind: z.literal("workout"),
    date: daySchema,
    routineId: identifier,
    planSessionId: identifier.optional(),
    name: label,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    exercises: z
      .array(
        z
          .object({
            prescription: exerciseSchema,
            sets: z.array(setSchema).min(1).max(8),
          })
          .strict(),
      )
      .max(15),
    healthDuration: finite.positive().optional(),
    notes: z.string().max(2000),
    restUntil: z.number().int().nonnegative().nullable(),
  })
  .strict()
  .superRefine((w, ctx) => {
    if (
      w.healthDuration !== undefined
        ? w.exercises.length !== 0 ||
          !w.finishedAt ||
          w.planSessionId !== unplannedWorkoutSessionId ||
          Date.parse(w.finishedAt) <= Date.parse(w.startedAt)
        : !w.exercises.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Only completed Apple Health summaries can omit exercises.",
      });
    for (const e of w.exercises) {
      if (e.sets.length !== e.prescription.sets)
        ctx.addIssue({
          code: "custom",
          message: "Set count must match the workout prescription.",
        });
      for (const s of e.sets) {
        if (s.done && s.skipped)
          ctx.addIssue({
            code: "custom",
            message: "A set can be completed or skipped, not both.",
          });
        if (
          e.prescription.mode === "reps" &&
          (!Number.isInteger(s.value) ||
            (s.right !== null && !Number.isInteger(s.right)))
        )
          ctx.addIssue({
            code: "custom",
            message: "Reps must be whole numbers.",
          });
        if (
          s.done &&
          (s.value <= 0 ||
            (e.prescription.side && (s.right === null || s.right <= 0)))
        )
          ctx.addIssue({
            code: "custom",
            message: "Enter a result for each completed set and both sides.",
          });
      }
    }
    if (
      w.finishedAt &&
      w.exercises.some((e) => e.sets.some((s) => !s.done && !s.skipped))
    )
      ctx.addIssue({
        code: "custom",
        message: "Complete or skip every set before finishing.",
      });
  });
export type Workout = z.infer<typeof workoutSchema>;
export const mealDetailsContract = 8;
export const nutritionProvenanceSchema = z.strictObject({
  source: z.enum(["label", "database", "estimate"]),
  confidence: z.enum(["low", "medium", "high"]).optional(),
});
export type NutritionProvenance = z.infer<typeof nutritionProvenanceSchema>;
export const servingGramsSchema = z.number().positive();
export const healthExchangeContract = 20;
/** One measured quantity. A source may share just one nutrient. */
export const healthFoodSchema = z
  .strictObject({
    kind: z.literal("healthFood"),
    date: daySchema,
    group: identifier,
    name: label.optional(),
    calories: finite.max(10000).optional(),
    protein: finite.max(500).optional(),
    ...mealNutrients,
  })
  .refine(
    (food) => foodKeys.filter((key) => food[key] !== undefined).length === 1,
  );
const foodKeys = ["calories", "protein", ...nutrients] as const;
export function healthFoods(records: RecordEntry[], date: string) {
  const groups = new Map<
    string,
    {
      name?: string;
      amounts: Partial<Record<(typeof foodKeys)[number], number>>;
      records: RecordEntry[];
    }
  >();
  for (const record of records) {
    const food = record.data;
    if (food.kind !== "healthFood" || food.date !== date) continue;
    const group = groups.get(food.group) ?? { amounts: {}, records: [] };
    groups.set(food.group, group);
    group.records.push(record);
    if (food.name) group.name = food.name;
    for (const key of foodKeys) {
      const value = food[key];
      if (value !== undefined)
        group.amounts[key] = (group.amounts[key] ?? 0) + value;
    }
  }
  return Array.from(groups, ([id, { name, amounts, records }]) => ({
    id,
    name: name ?? "Apple Health",
    amounts,
    records,
    summary: foodKeys
      .flatMap((key) => {
        const value = amounts[key];
        if (value === undefined) return [];
        const number = Math.round(value * 100) / 100;
        return [key === "calories" ? number + " kcal" : number + " g " + key];
      })
      .join(" · "),
  }));
}
export const mealSchema = z
  .object({
    kind: z.literal("meal"),
    date: daySchema,
    name: label,
    calories: finite.max(10000),
    protein: finite.max(500),
    nutrition: nutritionProvenanceSchema.optional(),
    ...mealNutrients,
  })
  .strict();
export const regularSchema = z
  .object({
    kind: z.literal("regular"),
    name: label,
    calories: finite.max(10000),
    protein: finite.max(500),
    nutrition: nutritionProvenanceSchema.optional(),
    servingGrams: servingGramsSchema.optional(),
    ...mealNutrients,
  })
  .strict();
export const weightSchema = z
  .object({
    kind: z.literal("weight"),
    date: daySchema,
    kg: finite.min(20).max(500),
  })
  .strict();
export const runSchema = z
  .object({
    kind: z.literal("run"),
    date: daySchema,
    planSessionId: identifier.optional(),
    unplanned: z.literal(true).optional(),
    minutes: finite.positive().max(1440),
    distanceKm: finite.max(500),
    notes: z.string().max(2000),
    /**
     * Records contract 11: a summary of the run details Fitness stores for
     * this run, which `GET /api/app/run-details/:id` serves.
     */
    details: runDetailsSummarySchema.optional(),
    /**
     * Records contract 14: the planned run this run completed when it was
     * saved, so History keeps its name after the plan changes. `structured`
     * marks a run with set steps, which easy run pace leaves out.
     */
    planned: z
      .object({
        name: structuredRunSchema.shape.name,
        structured: z.boolean(),
      })
      .strict()
      .optional(),
    /**
     * Records contract 16: when the run was first recorded, which orders
     * runs on the same date. Edits keep it. Apple Health runs take the
     * time the run started.
     */
    recordedAt: z.iso.datetime().optional(),
    /**
     * Records contract 21: the activity was a walk. It keeps its details and
     * place in History, and stays out of the plan, run totals and run pace.
     */
    activity: z.literal("walk").optional(),
  })
  .strict()
  .refine(
    (run) => !run.unplanned || !run.planSessionId,
    "Choose a planned session or record the run separately.",
  )
  .refine(
    (run) => !run.activity || (!run.unplanned && !run.planSessionId),
    "A walk can't complete a planned run.",
  );
/** Whether a record is a walk rather than a run. */
export function isWalk(data: Entity) {
  return data.kind === "run" && data.activity === "walk";
}
const correctionSchema = z
  .object({
    kind: z.literal("workoutCorrection"),
    workoutId: identifier,
    replacement: workoutSchema.nullable(),
    reason: label,
  })
  .strict()
  .refine(
    (value) =>
      value.replacement === null || value.replacement.finishedAt !== null,
    "A correction must contain a completed workout.",
  );
const entitySchema = z.discriminatedUnion("kind", [
  settingsSchema,
  workoutSchema,
  mealSchema,
  healthFoodSchema,
  regularSchema,
  weightSchema,
  runSchema,
  correctionSchema,
]);
export type Entity = z.infer<typeof entitySchema>;
export const recordSchema = z.object({
  id: identifier,
  revision: z.number().int().positive(),
  data: entitySchema,
  updatedAt: z.string(),
});
export type RecordEntry = z.infer<typeof recordSchema>;
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
/** Compares record data regardless of property order. */
export function sameData(a: unknown, b: unknown) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
/**
 * A record's contents as a person edits them. Fitness updates a run's
 * `details` summary from Apple Health without a new revision, so an editor
 * compares a run without it.
 */
function edited(data: unknown) {
  if (!data || typeof data !== "object" || !("kind" in data)) return data;
  if (data.kind !== "run" || !("details" in data)) return data;
  return { ...data, details: undefined };
}
/** Compares the contents a person edits, regardless of property order. */
export function sameEditedData(a: unknown, b: unknown) {
  return sameData(edited(a), edited(b));
}
/**
 * How a record shows while a change to it waits for Fitness. An edited run
 * keeps the `details` summary of the version it replaces, which Fitness
 * keeps when it saves the edit, so the run's results stay in view.
 */
export function pendingView(
  data: Entity,
  replaced: Entity | undefined,
): Entity {
  if (data.kind !== "run" || data.details || replaced?.kind !== "run")
    return data;
  return replaced.details ? { ...data, details: replaced.details } : data;
}
export const mutationSchema = z
  .object({
    operationId: identifier,
    id: identifier,
    revision: z.number().int().nonnegative(),
    data: entitySchema.nullable(),
  })
  .strict();
export type Mutation = z.infer<typeof mutationSchema>;
/**
 * A save's reply. Fitness marks a change's first save with `first: true`.
 * Repeating a saved change returns its first reply with `replayed`, which
 * holds the record as Fitness has it now, or null once it's removed, since
 * the record may have changed after that first save. Releases before these
 * markers send neither. `contract` is the records contract Fitness stores,
 * read in the save's own transaction, so a client knows the contract the
 * records in the reply belong to; earlier releases leave it out.
 */
export const resultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("saved"),
    record: recordSchema.nullable(),
    first: z.literal(true).optional(),
    replayed: z.object({ current: recordSchema.nullable() }).optional(),
    contract: z.number().int().positive().optional(),
  }),
  z.object({
    status: z.literal("conflict"),
    current: recordSchema.nullable(),
    reason: z.string().optional(),
    contract: z.number().int().positive().optional(),
  }),
]);
export type SaveResult = z.infer<typeof resultSchema>;
/**
 * Whether two record IDs name the same record. Fitness stores IDs in lower
 * case, and an older iPhone build queued Watch-started workouts under
 * upper-case IDs, which keep their case until they're sent.
 */
export function sameRecordId(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * The records a client holds once Fitness saved `request`, and whether the
 * reply settles the queued change. A replayed reply puts the record as
 * Fitness has it now in place of the earlier one, or leaves it out once
 * it's removed. A first save's reply puts in the saved record, unless the
 * client holds a newer revision. A reply with neither marker, from an
 * earlier release, may repeat a first reply without saying so: the client
 * changes nothing and keeps the queued change, unsent and out of view,
 * until a load that starts after the reply shows how Fitness has it.
 */
export function acknowledgedRecords(
  records: readonly RecordEntry[],
  request: Mutation,
  result: SaveResult & { status: "saved" },
): { records: RecordEntry[]; settled: boolean } {
  const others = records.filter((r) => !sameRecordId(r.id, request.id));
  if (result.replayed)
    return {
      records: result.replayed.current
        ? [...others, result.replayed.current]
        : others,
      settled: true,
    };
  if (!result.first) return { records: [...records], settled: false };
  const held = records.find((r) => sameRecordId(r.id, request.id));
  if (held && held.revision > request.revision + 1)
    return { records: [...records], settled: true };
  return {
    records: result.record ? [...others, result.record] : others,
    settled: true,
  };
}
export const settingsId = "00000000-0000-4000-8000-000000000001";
/**
 * Records contract 13 lets settings hold a profile with no plan yet: no
 * routines, and rest on every day of the repeating week.
 */
export const planlessContract = 13;
/**
 * Whether the account has a training plan. Onboarding saves a profile
 * without one while its owner sets up a plan with an assistant.
 */
export function planChosen(settings: Settings) {
  return settings.routines.length > 0 || planned(settings);
}
/** Whether any day has a session or a dated plan. */
function planned(settings: {
  schedule: readonly string[];
  dayPlans?: Record<string, unknown>;
  extraSessions?: Record<string, unknown>;
}) {
  return (
    settings.schedule.some((day) => day !== "rest") ||
    Object.keys(settings.dayPlans ?? {}).length > 0 ||
    Object.keys(settings.extraSessions ?? {}).length > 0
  );
}
/** Catalogue prescriptions. Their load type comes from the catalogue entry. */
export const exercises: Exercise[] = catalogue.map(
  ({ id, name, sets, min, max, side, rest, mode }) => ({
    id,
    name,
    sets,
    min,
    max,
    side,
    rest,
    mode,
  }),
);
/**
 * How an exercise's load is recorded. The catalogue decides for its own
 * exercises when they are measured its way. Others, including a catalogue
 * exercise changed to reps or seconds, use their `load`, or one dumbbell
 * when it is not set, as every prescription did before load types.
 */
export function loadTypeOf(
  exercise: Pick<Exercise, "id" | "load" | "mode">,
): LoadType {
  const entry = catalogueEntry(exercise.id);
  if (entry && entry.mode === exercise.mode) return entry.load;
  return exercise.load ?? "dumbbell";
}
/** How an exercise's weight reads wherever it is entered or shown. */
export type LoadWording = {
  /** Whether sets record a weight. Timed sets and bands don't. */
  weighed: boolean;
  /** Short heading for the weight input, such as "kg / dumbbell". */
  heading: string;
  /** A weight's unit in a sentence, such as "kg per dumbbell". */
  unit: string;
  /** What the logged weight means, in one sentence. */
  note: string;
  /** A short tag for exercise guides, such as "Per dumbbell". */
  tag: string;
};
const wordings: Record<
  LoadType,
  (units: Settings["units"]) => Omit<LoadWording, "weighed">
> = {
  dumbbell: (units) => ({
    heading: `${units} / dumbbell`,
    unit: `${units} per dumbbell`,
    note: "Weight is for one dumbbell.",
    tag: "Per dumbbell",
  }),
  kettlebell: (units) => ({
    heading: `${units} / kettlebell`,
    unit: `${units} per kettlebell`,
    note: "Weight is for one kettlebell.",
    tag: "Per kettlebell",
  }),
  barbell: (units) => ({
    heading: `${units} on bar`,
    unit: `${units} on the bar`,
    note: "Weight is the whole bar, plates included.",
    tag: "Whole bar",
  }),
  machine: (units) => ({
    heading: `${units} on stack`,
    unit: `${units} on the stack`,
    note: "Weight is what the machine shows.",
    tag: "Machine weight",
  }),
  cable: (units) => ({
    heading: `${units} on stack`,
    unit: `${units} on the stack`,
    note: "Weight is what the cable stack shows.",
    tag: "Stack weight",
  }),
  bodyweight: (units) => ({
    heading: `Added ${units}`,
    unit: `${units} added`,
    note: "Weight is any you add, such as a vest or belt. Enter 0 for none.",
    tag: "Added weight",
  }),
  band: () => ({
    heading: "",
    unit: "",
    note: "Bands record no weight. Use a stronger band to progress.",
    tag: "Band",
  }),
};
/** How weights of a load type read. */
export function loadTypeWording(
  type: LoadType,
  units: Settings["units"],
): Omit<LoadWording, "weighed"> {
  return wordings[type](units);
}
/** How `exercise`'s weight reads, from its load type and mode. */
export function loadWording(
  exercise: Pick<Exercise, "id" | "load" | "mode">,
  units: Settings["units"],
): LoadWording {
  const type = loadTypeOf(exercise);
  return {
    ...wordings[type](units),
    weighed: exercise.mode === "reps" && type !== "band",
  };
}
/**
 * One sentence on what weights mean across `exercises`: the shared note when
 * every weighed exercise records the same way, otherwise a pointer to each
 * exercise's own label. Empty when none records a weight.
 */
export function loadNote(
  exercises: readonly Pick<Exercise, "id" | "load" | "mode">[],
  units: Settings["units"],
) {
  const notes = new Set(
    exercises.flatMap((exercise) => {
      const wording = loadWording(exercise, units);
      return wording.weighed ? [wording.note] : [];
    }),
  );
  if (notes.size === 0) return "";
  return notes.size === 1
    ? [...notes][0]!
    : "Each exercise shows how its weight is measured.";
}
/** Default smallest steps, in kg, for loads that add plates or pins. */
export const defaultIncrementsKg = { barbell: 2.5, machine: 5, cable: 2.5 };
function selection(ids: string[]) {
  return ids.map((id) => {
    const e = exercises.find((e) => e.id === id);
    if (!e) throw new Error("Unknown exercise");
    return { ...e };
  });
}
export function defaultSettings(date: string, timezone: string): Settings {
  return settingsSchema.parse({
    kind: "settings",
    timezone,
    units: "kg",
    calories: 2400,
    protein: 120,
    goal: "Build strength consistently",
    startDate: date,
    introductionWeeks: 2,
    dayPlans: {},
    schedule: [
      "strength",
      "run",
      "strength",
      "rest",
      "strength",
      "run",
      "rest",
    ],
    equipment: [],
    dumbbellsKg: [],
    routines: [
      {
        id: "00000000-0000-4000-8000-00000000000a",
        name: "Strength A",
        exercises: selection([
          "squat",
          "bench",
          "row",
          "rdl",
          "raise",
          "plank",
        ]),
      },
      {
        id: "00000000-0000-4000-8000-00000000000b",
        name: "Strength B",
        exercises: selection([
          "split",
          "incline",
          "row",
          "rdl",
          "press",
          "curl",
        ]),
      },
    ],
  });
}
export function localDate(timezone: string, at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
export function addDays(date: string, days: number) {
  return new Date(Date.parse(date + "T12:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
/** The Monday that starts the week containing `date`. */
export function mondayOf(date: string) {
  return addDays(date, -((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7));
}
function dayDifference(a: string, b: string) {
  return Math.round(
    (Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000,
  );
}
/**
 * The repeating week in force on `date`: the earlier week that applied
 * then, or the current one. Without `planHistory`, the current week has
 * always applied.
 */
export function repeatingWeekOn(
  settings: Settings,
  date: string,
): Pick<Settings, "schedule" | "weeklyRuns"> {
  return settings.planHistory?.find(({ until }) => date <= until) ?? settings;
}
/**
 * The routines strength days took turns through on `date`: those of the
 * earlier week in force then, or of the next later week in `planHistory`
 * that lists them, or the current ones. From records contract 19, a change to the routines
 * keeps the ones it replaces with the week in `planHistory`.
 */
export function routinesOn(settings: Settings, date: string): Routine[] {
  const history = settings.planHistory ?? [];
  const index = history.findIndex(({ until }) => date <= until);
  if (index < 0) return settings.routines;
  return (
    history.slice(index).find((week) => week.routines)?.routines ??
    settings.routines
  );
}
function sameRepeatingWeek(
  a: Pick<Settings, "schedule" | "weeklyRuns">,
  b: Pick<Settings, "schedule" | "weeklyRuns">,
) {
  return (
    sameData(a.schedule, b.schedule) &&
    sameData(a.weeklyRuns ?? null, b.weeklyRuns ?? null)
  );
}
/**
 * `after` as Fitness saves it in place of `before` on `today`. From
 * records contract 16, a change to the repeating week keeps the week it
 * replaces in `planHistory`, up to the day before the change took effect,
 * so earlier dates keep the sessions they had, and `planChangedOn` names
 * that day. Later changes on the same day replace only the current week.
 * From records contract 19, the week keeps its routines too, and adding,
 * removing, editing or reordering a routine changes the week, so earlier
 * strength days keep the routine they had.
 *
 * With `queued`, the save came from a device's queue, and
 * `after.planChangedOn` is the day the device made the change, so a change
 * sent later, such as from an iPhone offline, keeps its date. Fitness
 * accepts it when it's no later than `today` and no earlier than the day
 * the current week took effect, or, when that day isn't known, when the
 * current week applied on a date of the plan before it. Otherwise the
 * change takes effect `today`.
 *
 * The history always continues `before`'s, so a save can't rewrite it.
 * The oldest weeks go first once settings keep `maximumPlanHistory` of them
 * or grow too large to sync, and `droppedStrengthDays` keeps the strength
 * days they set.
 */
export function recordPlanChange(
  before: Settings | null | undefined,
  after: Settings,
  storedContract: number,
  today: string,
  { queued = false }: { queued?: boolean } = {},
): Settings {
  const saved: Settings = { ...after };
  delete saved.planHistory;
  delete saved.planChangedOn;
  delete saved.droppedStrengthDays;
  if (storedContract < planHistoryContract) return saved;
  const keepsRoutines = storedContract >= routineHistoryContract;
  // Until Fitness stores contract 19, the weeks keep no routines.
  const history = (before?.planHistory ?? []).map((week) => {
    if (keepsRoutines || !week.routines) return week;
    const kept = { ...week };
    delete kept.routines;
    return kept;
  });
  let changedOn = before?.planChangedOn;
  let dropped = before?.droppedStrengthDays;
  const newest = history.at(-1)?.until;
  // A week set before the plan started applies from its start date, so it
  // moves with an earlier start date, though never onto a kept week.
  if (
    before &&
    changedOn !== undefined &&
    changedOn <= before.startDate &&
    after.startDate < changedOn
  ) {
    const next = newest === undefined ? undefined : addDays(newest, 1);
    changedOn =
      next !== undefined && next > after.startDate ? next : after.startDate;
  }
  if (
    before &&
    (!sameRepeatingWeek(before, after) ||
      (keepsRoutines && !sameData(before.routines, after.routines)))
  ) {
    // The first date the current week applied, when Fitness knows it.
    const floor =
      changedOn ?? (newest === undefined ? undefined : addDays(newest, 1));
    // Whether the current week applied on a date of the plan before `on`.
    const applied = (on: string) =>
      addDays(on, -1) >= before.startDate || addDays(on, -1) >= after.startDate;
    const sent = queued ? after.planChangedOn : undefined;
    // Before the plan starts, a change takes effect on its first day.
    const first =
      before.startDate < after.startDate ? before.startDate : after.startDate;
    const chosen =
      sent !== undefined &&
      sent <= today &&
      (floor === undefined
        ? applied(sent) || sent === before.startDate || sent === after.startDate
        : sent >= floor)
        ? sent
        : floor !== undefined && today < floor
          ? floor
          : today;
    const on = chosen < first ? first : chosen;
    const last = history.at(-1);
    if ((floor === undefined || on > floor) && applied(on))
      history.push({
        until: addDays(on, -1),
        schedule: before.schedule,
        ...(before.weeklyRuns ? { weeklyRuns: before.weeklyRuns } : {}),
        ...(keepsRoutines ? { routines: before.routines } : {}),
      });
    else if (
      keepsRoutines &&
      last &&
      !last.routines &&
      !sameData(before.routines, after.routines)
    )
      // A change on the day the current week took effect keeps no week. The
      // weeks kept before 19 took turns through the routines it replaces.
      history[history.length - 1] = { ...last, routines: before.routines };
    changedOn = on;
  }
  // Drop the oldest weeks past the limit, then any that don't fit. Measure
  // once, then take off each dropped week and its comma. The plan dates and
  // dropped strength days fit in the room left for the save's envelope.
  let count = Math.max(0, history.length - maximumPlanHistory);
  let size = utf8Size(JSON.stringify({ ...saved, planHistory: history }));
  for (const week of history.slice(0, count))
    size -= utf8Size(JSON.stringify(week)) + 1;
  while (count < history.length && size > recordBodyLimit - 1024)
    size -= utf8Size(JSON.stringify(history[count++])) + 1;
  // Only a plan without added sessions can be larger than that on its own.
  // It keeps no plan dates, so a save never makes it larger than before.
  if (
    count === history.length &&
    utf8Size(JSON.stringify(saved)) > recordBodyLimit - 1024
  )
    return saved;
  const last = history[count - 1]?.until;
  if (last !== undefined && last >= saved.startDate)
    dropped = {
      startDate: saved.startDate,
      until: last,
      count: strengthOrdinal(
        { ...saved, planHistory: history, droppedStrengthDays: dropped },
        addDays(last, 1),
      ),
    };
  history.splice(0, count);
  return {
    ...saved,
    ...(history.length ? { planHistory: history } : {}),
    ...(changedOn ? { planChangedOn: changedOn } : {}),
    ...(dropped ? { droppedStrengthDays: dropped } : {}),
  };
}
type RunEntity = z.infer<typeof runSchema>;
/**
 * A run as Fitness saves it in place of `previous` at `at`. From records
 * contract 16, a run keeps the time it was first recorded. A run saved
 * before then takes `previousSavedAt`, when its record was last saved,
 * so it keeps its place among the runs on its date.
 */
export function withRecordedAt(
  run: RunEntity,
  previous: RunEntity | null | undefined,
  storedContract: number,
  at: Date,
  previousSavedAt?: string,
): RunEntity {
  const saved: RunEntity = { ...run };
  delete saved.recordedAt;
  if (storedContract < planHistoryContract) return saved;
  const kept = previous
    ? (previous.recordedAt ?? previousSavedAt ?? run.recordedAt)
    : run.recordedAt;
  return { ...saved, recordedAt: instant(kept ?? at.toISOString()) };
}
/** `time` in one ISO form, so times compare as text. */
function instant(time: string) {
  const at = Date.parse(time);
  return Number.isNaN(at) ? time : new Date(at).toISOString();
}
/**
 * `settings` as Fitness keeps them while it stores records `contract`.
 * Before records contract 17, they keep no `daysPerWeek`, and
 * `availableEquipment` leaves out the equipment that contract added, so a
 * profile onboarding saves stays one every build Fitness serves reads.
 */
export function storedSettings(settings: Settings, contract: number): Settings {
  const available = settings.availableEquipment;
  const newer = (item: EquipmentType) => equipmentContract(item) > contract;
  if (
    contract >= daysPerWeekContract ||
    (settings.daysPerWeek === undefined && !available?.some(newer))
  )
    return settings;
  const saved: Settings = { ...settings };
  delete saved.daysPerWeek;
  if (available)
    saved.availableEquipment = available.filter((item) => !newer(item));
  return saved;
}
/**
 * `data` as a save keeps it in place of `previous`, the record's data
 * before the save, at `at`: settings keep the repeating weeks they
 * replace, and a run keeps the time it was first recorded. Until Fitness
 * stores records contract 17, settings keep only the profile fields
 * earlier contracts read, as `storedSettings` describes. Fitness applies
 * the same rules when it saves. `previousSavedAt` is when Fitness last
 * saved the record, and `queued` marks a save from a device's queue, as
 * `recordPlanChange` describes.
 */
export function withSaveHistory(
  data: Entity,
  previous: Entity | null | undefined,
  storedContract: number,
  at: Date,
  {
    previousSavedAt,
    queued = false,
  }: { previousSavedAt?: string; queued?: boolean } = {},
): Entity {
  if (data.kind === "settings")
    return storedSettings(
      recordPlanChange(
        previous?.kind === "settings" ? previous : null,
        data,
        storedContract,
        localDate(data.timezone, at),
        { queued },
      ),
      storedContract,
    );
  if (data.kind === "run")
    return withRecordedAt(
      data,
      previous?.kind === "run" ? previous : null,
      storedContract,
      at,
      previousSavedAt,
    );
  return data;
}
/**
 * The time that orders a workout or run among others on its date: when a
 * run was first recorded, or otherwise when its record was last saved.
 */
export function recordedTime(record: Pick<RecordEntry, "data" | "updatedAt">) {
  return instant(
    record.data.kind === "run"
      ? (record.data.recordedAt ?? record.updatedAt)
      : record.updatedAt,
  );
}
/**
 * The order of recorded workouts and runs in History and in a day's
 * results: newest date first, then newest recorded first, then by ID.
 */
export function historyOrder(
  a: Pick<RecordEntry, "id" | "updatedAt"> & {
    data: Entity & { date: string };
  },
  b: Pick<RecordEntry, "id" | "updatedAt"> & {
    data: Entity & { date: string };
  },
) {
  return (
    b.data.date.localeCompare(a.data.date) ||
    recordedTime(b).localeCompare(recordedTime(a)) ||
    b.id.localeCompare(a.id)
  );
}
/**
 * Strength days in `schedule` from `from` up to `to`, not counting `to`,
 * or the negative count from `to` up to `from` when `to` comes first.
 */
function strengthDays(
  schedule: Settings["schedule"],
  from: string,
  to: string,
) {
  const days = dayDifference(to, from);
  const startWeekday = (new Date(from + "T12:00:00Z").getUTCDay() + 6) % 7;
  const weekly = schedule.filter((d) => d === "strength").length;
  // Count a repeating weekly schedule in O(7), including earlier dates.
  const weeks = Math.floor(days / 7);
  let count = weeks * weekly;
  for (let i = 0; i < days - weeks * 7; i++)
    if (schedule[(startWeekday + i) % 7] === "strength") count++;
  return count;
}
/**
 * Strength days from `from` up to `to`, not counting `to`, each counted
 * with the repeating week in force on it.
 */
function strengthDaysOver(settings: Settings, from: string, to: string) {
  // Each earlier week applies up to its last date, then the next one.
  let start: string | undefined;
  let count = 0;
  for (const week of [...(settings.planHistory ?? []), settings]) {
    const end = "until" in week ? addDays(week.until, 1) : undefined;
    const low = start === undefined || start < from ? from : start;
    const high = end === undefined || end > to ? to : end;
    if (low < high) count += strengthDays(week.schedule, low, high);
    start = end;
  }
  return count;
}
/**
 * Strength days from the start date up to `date`, each counted with the
 * repeating week in force on it, or the negative count when `date` comes
 * first. Strength days take turns through the routines in this order.
 * Dates the dropped earlier weeks covered count as `droppedStrengthDays`
 * says, while the start date is the one they were counted from.
 */
function strengthOrdinal(settings: Settings, date: string) {
  const dropped = settings.droppedStrengthDays;
  if (
    dropped &&
    dropped.startDate === settings.startDate &&
    dropped.until < date
  )
    return (
      dropped.count +
      strengthDaysOver(settings, addDays(dropped.until, 1), date)
    );
  return date >= settings.startDate
    ? strengthDaysOver(settings, settings.startDate, date)
    : -strengthDaysOver(settings, date, settings.startDate);
}
function repeatingPlan(settings: Settings, date: string) {
  const days = dayDifference(date, settings.startDate);
  const weekday = (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
  const { schedule, weeklyRuns } = repeatingWeekOn(settings, date);
  const type = schedule[weekday] ?? "rest";
  const ordinal = strengthOrdinal(settings, date);
  const routines = routinesOn(settings, date);
  const routine =
    routines[((ordinal % routines.length) + routines.length) % routines.length];
  const weekdayName = runWeekday(date);
  return {
    type,
    routine,
    run: type === "run" && weekdayName ? weeklyRuns?.[weekdayName] : undefined,
    intro: days >= 0 && days < settings.introductionWeeks * 7,
  };
}
/** Date-specific plans preserve routine identity without shifting later weeks. */
export function scheduled(settings: Settings, date: string) {
  const repeating = repeatingPlan(settings, date);
  const override = settings.dayPlans?.[date];
  return override
    ? {
        ...repeating,
        type: override.type,
        routine: override.routine ?? undefined,
        run: override.run,
      }
    : repeating;
}

export type ScheduledSession = ReturnType<typeof scheduled> & { id?: string };

/** The repeating or dated plan followed by any sessions added to this date. */
export function scheduledSessions(
  settings: Settings,
  date: string,
): ScheduledSession[] {
  const base = scheduled(settings, date);
  const extra = (settings.extraSessions?.[date] ?? []).map((session) => ({
    id: session.id,
    type: session.type,
    routine: session.type === "strength" ? session.routine : undefined,
    run: session.type === "run" ? session.run : undefined,
    intro: base.intro,
  }));
  return base.type === "rest" ? extra : [base, ...extra];
}

/**
 * Whether the date's regular session follows the plan: from the start
 * date, or before it when the date has its own dated plan. Before the
 * start date the repeating week doesn't apply.
 */
function regularSessionApplies(settings: Settings, date: string) {
  return date >= settings.startDate || Boolean(settings.dayPlans?.[date]);
}

/**
 * The date's sessions as Fitness shows and counts them. The repeating week
 * counts from the plan's start date; a dated plan and sessions added to a
 * date count on their own date, before the start date too.
 */
export function scheduledSessionsFromStart(settings: Settings, date: string) {
  const sessions = scheduledSessions(settings, date);
  return regularSessionApplies(settings, date)
    ? sessions
    : sessions.filter(({ id }) => id);
}

/**
 * The date's regular plan as Fitness shows it: a rest day before the start
 * date unless the date has its own dated plan.
 */
export function scheduledFromStart(
  settings: Settings,
  date: string,
): ScheduledSession {
  const plan = scheduled(settings, date);
  return regularSessionApplies(settings, date)
    ? plan
    : { ...plan, type: "rest", run: undefined };
}

export function plannedSession(settings: Settings, date: string, id: string) {
  return scheduledSessions(settings, date).find(
    (plan) => (plan.id ?? regularSessionId) === id,
  );
}

/**
 * The session `id` on `date` as Week shows it. Before the plan's start
 * date a link to the repeating week's session finds nothing, so a saved
 * link opens as unavailable.
 */
export function plannedSessionFromStart(
  settings: Settings,
  date: string,
  id: string,
) {
  return scheduledSessionsFromStart(settings, date).find(
    (plan) => (plan.id ?? regularSessionId) === id,
  );
}

/** Swap planned sessions only. Activity records and the repeating week stay unchanged. */
export function reorganiseDays(
  settings: Settings,
  from: string,
  to: string,
  today: string,
  records: RecordEntry[],
): Settings {
  daySchema.parse(from);
  daySchema.parse(to);
  daySchema.parse(today);
  if (from === to) throw Error("Choose a different day.");
  if (from < today || to < today)
    throw Error("Choose today or an upcoming day.");
  if (mondayOf(from) !== mondayOf(to))
    throw Error("Choose a day in the same week.");
  if (
    records.some(
      ({ data }) =>
        (data.kind === "workout" || data.kind === "run") &&
        !isWalk(data) &&
        (data.date === from || data.date === to),
    )
  )
    throw Error(
      "A session has already been recorded or started on one of these days. Choose another day.",
    );
  const source = scheduled(settings, from);
  const destination = scheduled(settings, to);
  if (source.type === "rest" && !settings.extraSessions?.[from]?.length)
    throw Error("Choose a planned workout or run to move.");
  const extraSessions = { ...settings.extraSessions };
  delete extraSessions[from];
  delete extraSessions[to];
  const sourceExtras = settings.extraSessions?.[from];
  const destinationExtras = settings.extraSessions?.[to];
  if (sourceExtras) extraSessions[to] = sourceExtras;
  if (destinationExtras) extraSessions[from] = destinationExtras;
  return settingsSchema.parse({
    ...settings,
    ...(settings.extraSessions ? { extraSessions } : {}),
    dayPlans: {
      ...settings.dayPlans,
      [from]: {
        type: destination.type,
        ...(destination.run ? { run: destination.run } : {}),
        routine:
          destination.type === "strength"
            ? (destination.routine ?? null)
            : null,
      },
      [to]: {
        type: source.type,
        ...(source.run ? { run: source.run } : {}),
        routine: source.type === "strength" ? (source.routine ?? null) : null,
      },
    },
  });
}

type CompletedSession = {
  recordId: string;
  type: "strength" | "run";
  planSessionId?: string;
  unplanned?: true;
};
export type DayActivity = {
  strength: boolean;
  run: boolean;
  sessions?: CompletedSession[];
};
/**
 * Completed training per date, using corrected workout results. A day's
 * results follow History's order, so the first is the one History lists
 * first. Walks aren't training the plan sets, so they're left out.
 */
export function completedActivity(records: RecordEntry[]) {
  const days = new Map<string, DayActivity>();
  const results = trainingRecords(records)
    .flatMap((record) => {
      const data = record.data;
      return (data.kind === "run" && !isWalk(data)) ||
        (data.kind === "workout" && data.finishedAt)
        ? [{ ...record, data }]
        : [];
    })
    .sort(historyOrder);
  for (const record of results) {
    const data = record.data;
    const day = days.get(data.date) ?? { strength: false, run: false };
    if (data.kind === "run") day.run = true;
    else day.strength = true;
    (day.sessions ??= []).push({
      recordId: record.id,
      type: data.kind === "run" ? "run" : "strength",
      planSessionId: data.planSessionId,
      ...(data.kind === "run" && data.unplanned ? { unplanned: true } : {}),
    });
    days.set(data.date, day);
  }
  return days;
}

/** Match each result once, reserving explicitly linked results for their own plan. */
export function sessionResults(
  plans: ScheduledSession[],
  activity?: DayActivity,
) {
  const results = new Map<string | undefined, string>();
  const sessions = activity?.sessions ?? [];
  for (const result of sessions) {
    if (result.planSessionId || result.unplanned) continue;
    if (
      !results.has(undefined) &&
      plans.some(({ id, type }) => !id && type === result.type)
    )
      results.set(undefined, result.recordId);
  }
  for (const result of sessions) {
    if (
      result.planSessionId &&
      plans.some(
        ({ id, type }) =>
          (id ?? regularSessionId) === result.planSessionId &&
          type === result.type,
      )
    )
      results.set(
        result.planSessionId === regularSessionId
          ? undefined
          : result.planSessionId,
        result.recordId,
      );
  }
  return results;
}

/**
 * The days `nextSession` looks through: two weeks from `date`, and while
 * the plan starts later, any dated plans or added sessions before it and
 * the plan's first two weeks.
 */
function nextSessionDays(settings: Settings, date: string) {
  const fortnight = (from: string) =>
    Array.from({ length: 14 }, (_, offset) => addDays(from, offset));
  const days = new Set(fortnight(date));
  if (settings.startDate > date) {
    for (const day of [
      ...Object.keys(settings.dayPlans ?? {}),
      ...Object.keys(settings.extraSessions ?? {}),
    ])
      if (day >= date && day < settings.startDate) days.add(day);
    for (const day of fortnight(settings.startDate)) days.add(day);
  }
  return [...days].sort();
}

/**
 * The first session still to do from `date`, following the plan's start
 * date as Week does.
 */
export function nextSession(
  settings: Settings,
  date: string,
  records: RecordEntry[],
) {
  const activity = completedActivity(records);
  for (const candidate of nextSessionDays(settings, date)) {
    const plans = scheduledSessionsFromStart(settings, candidate);
    const done = sessionResults(plans, activity.get(candidate));
    const plan = plans.find(({ id }) => !done.has(id));
    if (plan) return { date: candidate, plan };
  }
  return null;
}
export function effectivePrescription(
  exercise: Exercise,
  intro: boolean,
): Exercise {
  return {
    ...exercise,
    sets: intro ? Math.min(2, exercise.sets) : exercise.sets,
  };
}
export function createWorkout(
  settings: Settings,
  routine: Routine,
  date: string,
  intro: boolean,
  history: RecordEntry[],
  planSessionId?: string,
): Workout {
  return workoutSchema.parse({
    kind: "workout",
    date,
    routineId: routine.id,
    ...(planSessionId ? { planSessionId } : {}),
    name: routine.name,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    notes: "",
    restUntil: null,
    exercises: routine.exercises.map((p) => {
      const prescription = effectivePrescription(p, intro);
      const previous = lastExercise(history, p.id, settings.exerciseLinks, p);
      const suggestion = progression(p, previous, settings);
      return {
        prescription,
        sets: Array.from({ length: prescription.sets }, () => ({
          loadKg: suggestion.loadKg ?? 0,
          value: p.min,
          right: p.side ? p.min : null,
          done: false,
          skipped: false,
          rir: 3,
          controlled: true,
        })),
      };
    }),
  });
}
/**
 * The exercise a result counts toward: the catalogue entry a custom
 * exercise was switched to, when the result was recorded the way the entry
 * records it, and otherwise its own id.
 */
export function linkedExerciseId(
  p: Pick<Exercise, "id" | "mode" | "side" | "load">,
  links: Settings["exerciseLinks"],
) {
  const target = links?.[p.id];
  const entry = target ? catalogueEntry(target) : undefined;
  return entry &&
    entry.mode === p.mode &&
    entry.side === p.side &&
    entry.load === loadTypeOf(p)
    ? entry.id
    : p.id;
}
/**
 * The latest completed workout's results for exercise `id`. `links` maps
 * custom exercises the owner switched to a catalogue entry, so their
 * results count for the entry, including in a workout started before the
 * switch. With `like`, the latest result recorded the same way wins: the
 * same reps or seconds, sides and load type. Without one, the exercise's
 * own latest result does, as before custom exercises.
 */
export function lastExercise(
  history: RecordEntry[],
  id: string,
  links?: Settings["exerciseLinks"],
  like?: Pick<Exercise, "id" | "mode" | "side" | "load">,
) {
  const wanted = links?.[id] ?? id;
  const same = (p: Exercise) =>
    !like ||
    (p.mode === like.mode &&
      p.side === like.side &&
      loadTypeOf(p) === loadTypeOf(like));
  const results = trainingRecords(history)
    .flatMap((r) =>
      r.data.kind === "workout" && r.data.finishedAt ? [r.data] : [],
    )
    .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""))
    .flatMap((workout) => workout.exercises)
    .filter((e) => e.sets.some((set) => set.done));
  return (
    results.find(
      (e) =>
        (e.prescription.id === id ||
          linkedExerciseId(e.prescription, links) === wanted) &&
        same(e.prescription),
    ) ?? results.find((e) => e.prescription.id === id)
  );
}
/** The weights an account can load, from its settings. */
export type LoadOptions = Pick<Settings, "dumbbellsKg"> &
  Partial<Pick<Settings, "kettlebellsKg" | "incrementsKg">>;
const nextAvailable = (available: number[] | undefined, load: number) =>
  [...new Set(available ?? [])].sort((a, b) => a - b).find((v) => v > load);
/**
 * The load and advice for an exercise's next session. A weight increase
 * needs every prescribed set done with control, at least two reps in
 * reserve and the top of the range on each side, at one load.
 */
export function progression(
  p: Exercise,
  previous: Workout["exercises"][number] | undefined,
  options: LoadOptions,
) {
  const type = loadTypeOf(p);
  // A weight recorded another way, such as on a machine, says nothing about
  // the load for this one. Only prescriptions that name a load type can
  // differ: every other load means one dumbbell, as before load types.
  const typed =
    p.load !== undefined || previous?.prescription.load !== undefined;
  if (!previous || (typed && loadTypeOf(previous.prescription) !== type))
    return { text: "Start light. Keep 2–3 reps in reserve.", loadKg: null };
  const load =
    previous.sets.find((set) => set.done)?.loadKg ??
    previous.sets[0]?.loadKg ??
    0;
  // Bands record no weight, so any stored weight says nothing about them.
  const band = type === "band";
  const eligible =
    previous.prescription.mode === p.mode &&
    previous.prescription.side === p.side &&
    previous.sets.length >= p.sets &&
    previous.sets.every(
      (s) =>
        s.done &&
        s.controlled &&
        s.rir >= 2 &&
        s.value >= p.max &&
        (!p.side || (s.right ?? 0) >= p.max) &&
        (band || s.loadKg === load),
    );
  // Timed sets record no weight: the logger has no weight field for them.
  if (p.mode === "seconds")
    return {
      text: eligible
        ? p.id === "plank"
          ? "Keep a straight line. Try a slightly harder plank variation."
          : "Top of range reached. Try a slightly harder variation."
        : "Build controlled hold time within the range.",
      loadKg: 0,
    };
  const repeat = band
    ? {
        text: "Repeat this band and build controlled reps within the range.",
        loadKg: 0,
      }
    : {
        text: "Repeat the load and build controlled reps within the range.",
        loadKg: load,
      };
  if (!eligible) return repeat;
  const restart = `Return to ${p.min} reps; keep this load if the jump affects form.`;
  if (type === "dumbbell" || type === "kettlebell") {
    const item = type === "dumbbell" ? "dumbbell" : "kettlebell";
    const next = nextAvailable(
      type === "dumbbell" ? options.dumbbellsKg : options.kettlebellsKg,
      load,
    );
    return next
      ? { text: `Try the next available ${item}. ${restart}`, loadKg: next }
      : {
          // Dumbbell sizes are edited in Settings; kettlebell sizes come
          // from the planning profile an assistant proposes.
          text:
            type === "dumbbell"
              ? "Top of range reached. Add an available dumbbell size in Settings before increasing."
              : "Top of range reached. Keep this kettlebell and slow the lowering, or move to a harder variation, until a heavier one is in your planning profile.",
          loadKg: load,
        };
  }
  if (type === "barbell" || type === "machine" || type === "cable") {
    const step = options.incrementsKg?.[type] ?? defaultIncrementsKg[type];
    const raw = load + step;
    const next = Math.round(raw * 1000) / 1000;
    return raw > maximumLoadKg || next <= load
      ? {
          text: `Top of range reached at the heaviest load byo.fitness records. Keep ${p.max} reps with control.`,
          loadKg: load,
        }
      : { text: `Try the next weight up. ${restart}`, loadKg: next };
  }
  if (type === "band")
    return {
      text: `Top of range reached. Use a stronger band and return to ${p.min} reps.`,
      loadKg: 0,
    };
  return {
    text: "Top of range reached. Add a little weight or move to a harder variation.",
    loadKg: load,
  };
}
export function displayLoad(kg: number, units: Settings["units"]) {
  return Math.round((units === "lb" ? kg * 2.2046226218 : kg) * 100) / 100;
}
export function toKg(value: number, units: Settings["units"]) {
  return units === "lb" ? value / 2.2046226218 : value;
}
export function totals(records: RecordEntry[], date: string) {
  return records.reduce(
    (a, r) =>
      (r.data.kind === "meal" || r.data.kind === "healthFood") &&
      r.data.date === date
        ? {
            calories: a.calories + (r.data.calories ?? 0),
            protein: a.protein + (r.data.protein ?? 0),
          }
        : a,
    { calories: 0, protein: 0 },
  );
}
/** The nutrients `settings` tracks besides calories and protein, in a fixed order. */
export function trackedNutrients(settings: Pick<Settings, "nutrients">) {
  return nutrients.filter((nutrient) => settings.nutrients?.[nutrient]);
}

/** The calorie or protein difference shown in whole units on the Food screen. */
export function roundedTargetRemaining(target: number, total: number) {
  return Math.round(target - total);
}
/**
 * Settings that track `nutrient` with `target` grams a day (null for no
 * target), or stop tracking it with `false`. Settings that track none leave
 * `nutrients` out.
 */
export function withNutrient<T extends Pick<Settings, "nutrients">>(
  settings: T,
  nutrient: Nutrient,
  target: number | null | false,
): T {
  const next = { ...settings.nutrients };
  if (target === false) delete next[nutrient];
  else next[nutrient] = { target };
  const rest = { ...settings };
  delete rest.nutrients;
  return Object.keys(next).length ? { ...rest, nutrients: next } : rest;
}
type MealValues = Partial<Record<Nutrient, number>>;
type MealNutrition = {
  calories: number;
  protein: number;
  nutrition?: NutritionProvenance;
} & MealValues;
/** The nutrient values a meal or saved meal records. */
export function mealNutrientValues(meal: MealValues): MealValues {
  const values: MealValues = {};
  for (const nutrient of nutrients) {
    const value = meal[nutrient];
    if (value !== undefined) values[nutrient] = value;
  }
  return values;
}
/** Whether two meals record the same nutrient values. */
export function sameNutrients(a: MealValues, b: MealValues) {
  return nutrients.every((nutrient) => a[nutrient] === b[nutrient]);
}

type NamedMeal = MealNutrition & { name: string; servingGrams?: number };

export function sameMealAmounts(a: NamedMeal, b: NamedMeal) {
  return (
    a.name.toLowerCase() === b.name.toLowerCase() &&
    a.calories === b.calories &&
    a.protein === b.protein &&
    sameNutrients(a, b)
  );
}

/** Explicit serving weights and sources distinguish saved meals with the same amounts. */
export function matchesSavedMeal(saved: NamedMeal, meal: NamedMeal) {
  return (
    sameMealAmounts(saved, meal) &&
    (meal.servingGrams === undefined ||
      saved.servingGrams === meal.servingGrams) &&
    (meal.nutrition === undefined ||
      (saved.nutrition?.source === meal.nutrition.source &&
        saved.nutrition.confidence === meal.nutrition.confidence))
  );
}

/** Keep the nutrition source while the recorded nutrition still matches it. */
export function retainedNutrition(
  previous: MealNutrition | undefined,
  next: MealNutrition,
) {
  return previous?.calories === next.calories &&
    previous.protein === next.protein &&
    sameNutrients(previous, next)
    ? previous.nutrition
    : undefined;
}

/** Copies a saved serving as a logged meal. The serving weight belongs to the saved entry. */
export function mealFromSaved(
  saved: Extract<Entity, { kind: "regular" }>,
  date: string,
): Extract<Entity, { kind: "meal" }> {
  return {
    kind: "meal",
    date,
    name: saved.name,
    calories: saved.calories,
    protein: saved.protein,
    ...mealNutrientValues(saved),
    ...(saved.nutrition ? { nutrition: saved.nutrition } : {}),
  };
}
export type NutrientTotal = {
  /** Grams eaten across the meals that recorded it. */
  grams: number;
  /** How many of the day's meals recorded it. */
  recorded: number;
};
/** Each nutrient's grams on `date`, and how many of the day's meals recorded it. */
export function nutrientTotals(records: RecordEntry[], date: string) {
  const meals = [
    ...records.flatMap((r) =>
      r.data.kind === "meal" && r.data.date === date ? [r.data] : [],
    ),
    ...healthFoods(records, date).map((food) => food.amounts),
  ];
  const total = (nutrient: Nutrient): NutrientTotal => {
    let grams = 0;
    let recorded = 0;
    for (const meal of meals) {
      const value = meal[nutrient];
      if (value === undefined) continue;
      grams += value;
      recorded++;
    }
    return { grams, recorded };
  };
  return {
    meals: meals.length,
    carbs: total("carbs"),
    fat: total("fat"),
    fibre: total("fibre"),
  };
}
/** "carbs", "carbs and fat", "carbs, fat and fibre" */
export function nutrientList(list: readonly Nutrient[]) {
  const names = list.map((n) => nutrientInfo[n].label.toLowerCase());
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : (names[0] ?? "");
}
/** What the day's total means for a nutrient's target: "40g left", "12g over", "8g to go". */
/**
 * Where a day's grams sit against a target. Sums of decimal grams carry
 * floating-point noise, such as 10.1 + 10.2 + 9.7 = 29.999999999999996, so
 * a difference under a millionth of a gram counts as on target.
 */
export function nutrientStatus(grams: number, target: number) {
  const difference = grams - target;
  if (Math.abs(difference) < 1e-6) return "on";
  return difference < 0 ? "under" : "over";
}
export function nutrientNote(
  nutrient: Nutrient,
  grams: number,
  target: number,
) {
  const status = nutrientStatus(grams, target);
  // Rounds only the amount shown.
  const amount = (value: number) =>
    value < 0.5 ? "<1g" : `${Math.round(value)}g`;
  if (nutrientInfo[nutrient].aim === "least")
    return status === "under"
      ? `${amount(target - grams)} to go`
      : `${nutrientInfo[nutrient].label} target reached`;
  if (status === "on") return "On target";
  return status === "under"
    ? `${amount(target - grams)} left`
    : `${amount(grams - target)} over`;
}
/**
 * How a nutrient's meter reads against its target: orange once a nutrient to
 * keep under goes over, green once a nutrient to reach is reached.
 */
export function nutrientTone(
  nutrient: Nutrient,
  grams: number,
  target: number,
): "default" | "done" | "missed" {
  const status = nutrientStatus(grams, target);
  if (nutrientInfo[nutrient].aim === "most")
    return status === "over" ? "missed" : "default";
  return status === "under" ? "default" : "done";
}
/**
 * The nutrient fields a meal form shows: every one it has shown since it
 * opened, and those tracked now. A field stays until the form resets, so a
 * tracking change elsewhere never drops a typed value.
 */
export function formNutrients(
  shown: readonly Nutrient[],
  now: readonly Nutrient[],
) {
  return nutrients.filter((n) => shown.includes(n) || now.includes(n));
}
/** "450 kcal · 30g protein · 40g carbs", listing the tracked nutrients the meal recorded. */
export function foodSummary(
  meal: MealNutrition & { servingGrams?: number },
  tracked: readonly Nutrient[],
) {
  return [
    `${Math.round(meal.calories)} kcal`,
    `${Math.round(meal.protein)}g protein`,
    ...tracked.flatMap((n) => {
      const value = meal[n];
      return value === undefined
        ? []
        : [`${Math.round(value)}g ${nutrientInfo[n].label.toLowerCase()}`];
    }),
    ...(meal.servingGrams === undefined
      ? []
      : [`${meal.servingGrams} g serving`]),
    ...(meal.nutrition
      ? [
          {
            label: "Nutrition label",
            database: "Nutrition database",
            estimate: "Estimated nutrition",
          }[meal.nutrition.source],
          ...(meal.nutrition.confidence
            ? [`${meal.nutrition.confidence} confidence`]
            : []),
        ]
      : []),
  ].join(" · ");
}
/** The message for a meal form that doesn't validate. */
export function mealEntryError(tracked: readonly Nutrient[]) {
  const base = "Enter a meal name, calories and protein.";
  if (!tracked.length) return base;
  const names = nutrientList(tracked);
  return `${base} ${names[0]?.toUpperCase()}${names.slice(1)} ${tracked.length === 1 ? "is" : "are"} optional: enter grams or leave ${tracked.length === 1 ? "it" : "them"} empty.`;
}
/** "from 3 of 5 meals" when some of the day's meals didn't record the nutrient, else "". */
export function nutrientCoverage(total: NutrientTotal, meals: number) {
  return total.recorded < meals
    ? `from ${total.recorded} of ${meals} ${meals === 1 ? "meal" : "meals"}`
    : "";
}

function dateParts(date: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(date + "T12:00:00Z"));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return {
    weekday: part("weekday"),
    day: part("day"),
    month: part("month"),
    year: part("year"),
  };
}
/** "Fri 20 Nov 2026" */
export function formatDate(date: string) {
  const { weekday, day, month, year } = dateParts(date);
  return `${weekday} ${day} ${month} ${year}`;
}
/** "Fri 20 Nov" */
export function formatShortDate(date: string) {
  const { weekday, day, month } = dateParts(date);
  return `${weekday} ${day} ${month}`;
}
/** Omits the date from a URL when it is today, so saved links stay current. */
export function dateSearch(date: string, today: string) {
  return { date: date === today ? undefined : date };
}
export function sessionMinutes(routine: Routine, intro: boolean) {
  const seconds = routine.exercises.reduce((total, item) => {
    const e = effectivePrescription(item, intro);
    // Timed sets hold each side in turn, as reps do.
    const work = (e.mode === "seconds" ? e.max : e.max * 3) * (e.side ? 2 : 1);
    return total + e.sets * work + Math.max(0, e.sets - 1) * e.rest + 60;
  }, 300);
  return Math.ceil(seconds / 300) * 5;
}
export function setResult(
  set: Workout["exercises"][number]["sets"][number],
  exercise: Exercise,
  units: Settings["units"],
) {
  if (set.skipped) return "Skipped";
  if (exercise.mode === "seconds")
    return exercise.side
      ? `${set.value} s left / ${set.right ?? 0} s right`
      : `${set.value} seconds`;
  // Bands record no weight, so their sets show reps alone.
  if (!loadWording(exercise, units).weighed)
    return exercise.side
      ? `${set.value} reps left / ${set.right ?? 0} right`
      : `${set.value} reps`;
  const load = loadAmount(set.loadKg, exercise, units);
  return exercise.side
    ? `${load} × ${set.value} left / ${set.right ?? 0} right`
    : `${load} × ${set.value} reps`;
}

/**
 * A weight with what it measures, such as "40 kg on the bar". Dumbbell
 * weights, the usual case, read as the plain weight.
 */
export function loadAmount(
  kg: number,
  exercise: Pick<Exercise, "id" | "load" | "mode">,
  units: Settings["units"],
) {
  const type = loadTypeOf(exercise);
  return `${displayLoad(kg, units)} ${
    type === "dumbbell" ? units : loadTypeWording(type, units).unit
  }`;
}

/**
 * The load tag for a prescription that records weight some way other than
 * per dumbbell, such as "Whole bar" or "Band". Empty for dumbbell and timed
 * exercises.
 */
export function loadTag(exercise: Pick<Exercise, "id" | "load" | "mode">) {
  if (exercise.mode !== "reps") return "";
  const type = loadTypeOf(exercise);
  return type === "dumbbell" ? "" : loadTypeWording(type, "kg").tag;
}

/**
 * Projects workout corrections over the original completed workouts.
 * Originals stay unchanged in storage and exports; history, schedules and
 * weight suggestions use the projected results.
 */
export function trainingRecords(records: RecordEntry[]): RecordEntry[] {
  const corrections = new Map<string, Workout | null>();
  for (const record of records)
    if (record.data.kind === "workoutCorrection")
      corrections.set(record.data.workoutId, record.data.replacement);
  const projected = records.flatMap((record) => {
    if (record.data.kind === "workoutCorrection") return [];
    if (record.data.kind !== "workout" || !corrections.has(record.id))
      return [record];
    const replacement = corrections.get(record.id);
    if (!replacement) return [];
    return [
      {
        ...record,
        data:
          replacement.planSessionId &&
          replacement.planSessionId !== unplannedWorkoutSessionId &&
          replacement.date !== record.data.date
            ? { ...replacement, planSessionId: undefined }
            : replacement,
      },
    ];
  });
  if (
    !projected.some(
      ({ data }) => data.kind === "workout" && data.healthDuration,
    )
  )
    return projected;
  // Prefer the sets recorded in Fitness when the same strength session was
  // also timed by another app. Keep the original for later corrections.
  const sessions = new Map<string, { start: number; end: number }[]>();
  for (const { data } of projected) {
    if (
      data.kind !== "workout" ||
      data.healthDuration ||
      !data.finishedAt ||
      !data.exercises.some((exercise) => exercise.sets.some((set) => set.done))
    )
      continue;
    const day = sessions.get(data.date) ?? [];
    day.push({
      start: Date.parse(data.startedAt),
      end: Date.parse(data.finishedAt),
    });
    sessions.set(data.date, day);
  }
  return projected.filter(({ data }) => {
    if (data.kind !== "workout" || !data.healthDuration || !data.finishedAt)
      return true;
    const from = Date.parse(data.startedAt),
      to = Date.parse(data.finishedAt);
    return !sessions
      .get(data.date)
      ?.some(
        ({ start, end }) =>
          Math.min(to, end) - Math.max(start, from) >=
          0.8 * Math.max(to - from, end - start),
      );
  });
}

const prescriptionKeys = [
  "id",
  "name",
  "sets",
  "min",
  "max",
  "mode",
  "side",
  "rest",
  "load",
] satisfies (keyof Exercise)[];
/**
 * A correction can change a completed workout's date, set results and notes.
 * Returns a reason when the replacement changes anything else.
 */
export function correctionProblem(original: Workout, replacement: Workout) {
  const sameSession =
    replacement.routineId === original.routineId &&
    replacement.planSessionId === original.planSessionId &&
    replacement.name === original.name &&
    replacement.healthDuration === original.healthDuration &&
    replacement.startedAt === original.startedAt &&
    replacement.finishedAt === original.finishedAt &&
    replacement.restUntil === null &&
    replacement.exercises.length === original.exercises.length &&
    replacement.exercises.every((exercise, index) => {
      const before = original.exercises[index]?.prescription;
      return (
        before !== undefined &&
        prescriptionKeys.every(
          (key) => exercise.prescription[key] === before[key],
        )
      );
    });
  return sameSession
    ? null
    : "A correction can change the workout date, set results and notes only.";
}

/**
 * Builds the completed workout a correction saves from the edited results.
 * Returns a message instead when a set still needs Done or Skip, or when the
 * edit changes more than a correction can.
 */
export function correctionReplacement(
  original: Workout,
  draft: Workout,
  date: string,
): { replacement: Workout } | { problem: string } {
  const candidate = {
    ...draft,
    date,
    finishedAt: original.finishedAt,
    restUntil: null,
  };
  for (const exercise of candidate.exercises) {
    const index = exercise.sets.findIndex((set) => !set.done && !set.skipped);
    if (index >= 0)
      return {
        problem: `Mark ${exercise.prescription.name} set ${index + 1} Done or Skip it before saving the correction.`,
      };
  }
  const parsed = workoutSchema.safeParse(candidate);
  if (!parsed.success)
    return {
      problem:
        parsed.error.issues[0]?.message ?? "Check the corrected results.",
    };
  const problem = correctionProblem(original, parsed.data);
  return problem ? { problem } : { replacement: parsed.data };
}
