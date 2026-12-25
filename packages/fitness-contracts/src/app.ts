/**
 * The Fitness app API under `/api/app`, used by the byo.fitness iPhone app
 * with OAuth access tokens issued to its own client.
 */
import { z } from "zod";
import {
  plannedRunContract,
  runningContract,
  runRepeatsContract,
  watchSpeechContract,
} from "./running";
import type { StructuredRun } from "./running";
import { runDetailsContract } from "./run-details";
import {
  daysPerWeekContract,
  healthExchangeContract,
  healthFoodSchema,
  workoutSchema,
  mealDetailsContract,
  multipleSessionsContract,
  nutrients,
  planHistoryContract,
  planlessContract,
  recordSchema,
  routineHistoryContract,
  walkContract,
} from "./domain";
import { equipmentContract } from "./catalogue";
import type { EquipmentType } from "./catalogue";
import type { Entity, Exercise, Routine } from "./domain";

/**
 * The `/api/app` contract a client understands, sent in the
 * `X-Fitness-Contract` header. Builds without the header count as 1.
 *
 * - 1: the original settings, routines and records. Weights are per dumbbell.
 * - 2: carbs, fat and fibre on meals and saved meals, and the nutrients
 *   settings track.
 * - 3: load types on exercises outside the catalogue and the planning profile
 *   in settings.
 * - 4: exercises an assistant writes for the account (`customExercises` in
 *   settings), with their written guides, and `exerciseLinks` from those
 *   the owner switched to a catalogue entry.
 * - 5: twenty more catalogue exercises for barbells, machines, cables and
 *   bodyweight, and guides without an illustration, which show their
 *   written steps and tutorial video.
 * - 6: structured runs in the repeating week and on specific dates.
 * - 7: additional planned sessions on a date and their linked results.
 * - 8: nutrition provenance and saved meal serving weights.
 * - 9: whether Apple Watch speaks run cues (`watchSpeech` in settings).
 * - 10: photo requests name their account. A photo read sends `owner`,
 *   and a photo upload or removal sends `X-Fitness-Made-In`.
 * - 11: run details on runs from Apple Health (a `details` summary on the
 *   run, the stored details read on demand) and the run results screens.
 * - 12: the repeats the run planner made (`repeats` on a structured run).
 * - 13: settings with no routines, for a profile saved before its owner
 *   chooses a plan.
 * - 14: the planned run a run completed (`planned` on a run: its name and
 *   whether it had set steps), kept when the plan changes.
 * - 15: fifteen more bodyweight catalogue exercises that need only the
 *   floor, with guides that show their written steps and tutorial video.
 * - 16: the repeating weeks a plan replaced (`planHistory`,
 *   `planChangedOn` and `droppedStrengthDays` in settings), so earlier
 *   dates keep their sessions, and when each run was first recorded
 *   (`recordedAt` on a run), which orders runs on one date.
 * - 17: the days a week the owner wants to train (`daysPerWeek` in
 *   settings), the `wall-chair-counter` equipment, and three catalogue
 *   exercises that need it.
 * - 18: the Apple Health workout's total distance in run details
 *   (`distanceMetres`), which the iPhone matches a run's route on.
 * - 19: the routines each repeating week a plan replaced took turns
 *   through (`routines` in `planHistory`), so earlier strength days keep
 *   their routine when the routines change.
 *
 * - 20: individual Apple Health nutrient samples and strength summaries.
 * - 21: walks (`activity: "walk"` on a run), which come from Apple Health and
 *   which the owner can change to a run or back.
 *
 * A build declares a contract only once its screens show and keep every
 * field it adds, since Fitness serves those records to any build that
 * declares it. A build declaring a contract declares everything earlier
 * ones add.
 */
export const appContract = 21;
export const appContractHeader = "X-Fitness-Contract";
/** The contract a request declares, or 1 when it names none or an invalid one. */
export function requestContract(value: string | null) {
  const contract = Number(value);
  return value !== null && Number.isSafeInteger(contract) && contract > 0
    ? contract
    : 1;
}

/** Settings fields that contract 3 added. */
const contractThreeSettings = [
  "experience",
  "sessionMinutes",
  "limitations",
  "availableEquipment",
  "kettlebellsKg",
  "incrementsKg",
] as const;
/**
 * Catalogue exercises each contract added. Builds before it don't know
 * them, so they'd record their weights as one dumbbell and show no guide.
 */
const addedExercises: Record<number, readonly string[]> = {
  5: [
    "barbell-back-squat",
    "barbell-bench-press",
    "barbell-deadlift",
    "barbell-romanian-deadlift",
    "pull-up",
    "dip",
    "lat-pulldown",
    "triceps-pushdown",
    "barbell-overhead-press",
    "barbell-bent-over-row",
    "barbell-hip-thrust",
    "leg-press",
    "leg-extension",
    "lying-leg-curl",
    "machine-chest-press",
    "machine-shoulder-press",
    "seated-cable-row",
    "face-pull",
    "cable-fly",
    "pallof-press",
  ],
  15: [
    "bodyweight-squat",
    "reverse-lunge",
    "lateral-lunge",
    "bodyweight-split-squat",
    "glute-bridge",
    "single-leg-glute-bridge",
    "push-up",
    "knee-push-up",
    "pike-push-up",
    "dead-bug",
    "side-plank",
    "bird-dog",
    "hollow-body-hold",
    "mountain-climber",
    "prone-back-extension",
  ],
  17: ["wall-sit", "single-leg-calf-raise", "incline-push-up"],
};
const exerciseContracts = new Map(
  Object.entries(addedExercises).flatMap(([contract, ids]) =>
    ids.map((id) => [id, Number(contract)] as const),
  ),
);
/** The oldest contract whose builds know catalogue exercise `id`. */
export function exerciseContract(id: string) {
  return exerciseContracts.get(id) ?? 1;
}
/**
 * What an exercise guide says about adding exercise `id` to a routine
 * while Fitness stores records up to `contract`. An exercise a newer
 * contract added can't go in a routine until Fitness stores that
 * contract, so its guide says it isn't available in routines yet instead of
 * pointing to Repeating week.
 */
export function routineAddition(id: string, contract: number) {
  return exerciseContract(id) <= contract
    ? { addable: true, text: "Add it to a routine from Repeating week." }
    : {
        addable: false,
        text: "This exercise isn't available in routines yet.",
      };
}
/**
 * The exercises a build can save while Fitness stores records up to
 * `contract` (`AppRecords.contract`). Saves of the others would be refused
 * until Fitness serves the contract that added them.
 */
export function storedExercises<T extends { id: string }>(
  items: readonly T[],
  contract: number,
): T[] {
  return items.filter((item) => exerciseContract(item.id) <= contract);
}
const routineIds = (routine: Routine | null | undefined) =>
  routine?.exercises.map((exercise) => exercise.id) ?? [];
const hasLoad = (exercise: Exercise) => exercise.load !== undefined;
const routineHasLoad = (routine: Routine | null | undefined) =>
  routine?.exercises.some(hasLoad) ?? false;
/** The oldest contract that can read `data`. */
export function requiredContract(data: Entity): number {
  return Math.max(
    dataContract(data),
    ...exerciseIds(data).map(exerciseContract),
    ...equipmentIds(data).map(equipmentContract),
  );
}
/** Every kind of equipment settings `data` lists. */
function equipmentIds(data: Entity): EquipmentType[] {
  if (data.kind !== "settings") return [];
  return [
    ...(data.availableEquipment ?? []),
    ...(data.customExercises ?? []).flatMap((exercise) => exercise.equipment),
  ];
}
/** Every exercise id `data` refers to. */
function exerciseIds(data: Entity): string[] {
  if (data.kind === "settings")
    return [
      ...data.routines.flatMap(routineIds),
      ...Object.values(data.dayPlans ?? {}).flatMap((plan) =>
        routineIds(plan.routine),
      ),
      ...Object.values(data.extraSessions ?? {}).flatMap((sessions) =>
        sessions.flatMap((session) =>
          session.type === "strength" ? routineIds(session.routine) : [],
        ),
      ),
      ...Object.values(data.exerciseLinks ?? {}),
    ];
  const workout =
    data.kind === "workout"
      ? data
      : data.kind === "workoutCorrection"
        ? data.replacement
        : null;
  return workout?.exercises.map((item) => item.prescription.id) ?? [];
}
/** Every structured run in settings: weekly, dated and additional. */
function settingsRuns(settings: Extract<Entity, { kind: "settings" }>) {
  return [
    ...Object.values(settings.weeklyRuns ?? {}),
    ...Object.values(settings.dayPlans ?? {}).map((plan) => plan.run),
    ...Object.values(settings.extraSessions ?? {}).flatMap((sessions) =>
      sessions.map((session) =>
        session.type === "run" ? session.run : undefined,
      ),
    ),
  ].filter((run): run is StructuredRun => run !== undefined);
}
/** The oldest contract that reads every field `data` uses. */
function dataContract(data: Entity): number {
  if (
    data.kind === "healthFood" ||
    (data.kind === "workout" && data.healthDuration !== undefined) ||
    (data.kind === "workoutCorrection" &&
      data.replacement?.healthDuration !== undefined)
  )
    return healthExchangeContract;
  if (data.kind === "settings") {
    if (data.planHistory?.some((week) => week.routines !== undefined))
      return routineHistoryContract;
    if (data.daysPerWeek !== undefined) return daysPerWeekContract;
    if (
      data.planHistory !== undefined ||
      data.planChangedOn !== undefined ||
      data.droppedStrengthDays !== undefined
    )
      return planHistoryContract;
    if (data.routines.length === 0) return planlessContract;
    if (settingsRuns(data).some((run) => run.repeats !== undefined))
      return runRepeatsContract;
    if (data.watchSpeech !== undefined) return watchSpeechContract;
    if (data.extraSessions !== undefined) return multipleSessionsContract;
    if (
      data.weeklyRuns !== undefined ||
      Object.values(data.dayPlans ?? {}).some((plan) => plan.run !== undefined)
    )
      return runningContract;
    if (data.customExercises !== undefined || data.exerciseLinks !== undefined)
      return 4;
    const three =
      contractThreeSettings.some((key) => data[key] !== undefined) ||
      data.routines.some(routineHasLoad) ||
      Object.values(data.dayPlans ?? {}).some((plan) =>
        routineHasLoad(plan.routine),
      );
    if (three) return 3;
    return data.nutrients === undefined ? 1 : 2;
  }
  if (data.kind === "meal" || data.kind === "regular") {
    if (
      data.nutrition !== undefined ||
      (data.kind === "regular" && data.servingGrams !== undefined)
    )
      return mealDetailsContract;
    return nutrients.some((nutrient) => data[nutrient] !== undefined) ? 2 : 1;
  }
  if (data.kind === "run" && data.activity !== undefined) return walkContract;
  if (data.kind === "run" && data.recordedAt !== undefined)
    return planHistoryContract;
  if (data.kind === "run" && data.planned !== undefined)
    return plannedRunContract;
  if (data.kind === "run" && data.details !== undefined)
    return runDetailsContract;
  if (data.kind === "run" && (data.planSessionId || data.unplanned))
    return multipleSessionsContract;
  const workout =
    data.kind === "workout"
      ? data
      : data.kind === "workoutCorrection"
        ? data.replacement
        : null;
  if (workout?.planSessionId) return multipleSessionsContract;
  return workout?.exercises.some((item) => hasLoad(item.prescription)) ? 3 : 1;
}

export const photoTypes = ["image/jpeg", "image/png", "image/webp"] as const;

/** The contract from which photo requests must name their account. */
export const photoAccountContract = 10;
/**
 * The account a photo upload, photo removal or export was started in.
 * Fitness refuses the request when another account is signed in. Builds
 * declaring `photoAccountContract` or later must send it with photo
 * uploads and removals; earlier builds that leave it out are checked
 * against the signed-in account only.
 */
export const madeInHeader = "X-Fitness-Made-In";
/** The reply to a photo request that doesn't name its account. */
export const photoAccountMissingMessage =
  "This photo request didn't say which account it's for. Update the app and try again.";
/** The reply to a photo change sent from another account. */
export const photoOtherAccountMessage =
  "This photo change was made in another account, so it wasn't saved. Sign in to that account and try again.";
/** The reply to an export started in another account. */
export const exportOtherAccountMessage =
  "This export was started in another account, so nothing was downloaded. Sign in to that account and try again.";
/** The reply to a photo list or photo read for another account. */
export const photosOtherAccountMessage =
  "Another account is signed in, so these photos can't show here. Reload the page to see that account's photos.";
/**
 * The query parameter naming the account a photo is shown for. Fitness
 * refuses the read when another account is signed in, and each account's
 * photo has its own URL. Builds declaring `photoAccountContract` or later
 * must send it.
 */
export const photoOwnerParam = "owner";

/** `POST /api/app/photos`: a JPEG, PNG or WebP photo of up to 2 MB. */
export const PhotoUpload = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(160),
    type: z.enum(photoTypes),
    base64: z
      .string()
      .max(2796204)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
  })
  .strict();
export type PhotoUpload = z.infer<typeof PhotoUpload>;

export const PhotoSummary = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(photoTypes),
});
export type PhotoSummary = z.infer<typeof PhotoSummary>;

/** `GET /api/app/photos`. */
export const PhotoList = z.object({ photos: z.array(PhotoSummary) });

/** `GET /api/app/records`: every record the account holds. */
export const AppRecords = z.object({
  owner: z.string(),
  records: z.array(recordSchema),
  healthLinkedIds: z.array(z.uuid()).optional(),
  /**
   * The newest records contract Fitness stores, so a build offers only
   * fields Fitness can save. Fitness releases before contract 2 leave it
   * out, which means 1.
   */
  contract: z.number().int().positive().optional(),
});
export type AppRecords = z.infer<typeof AppRecords>;

/** A page of changes read on the signed-in phone. IDs are account-scoped hashes. */
export const HealthPage = z.strictObject({
  owner: z.string().min(1),
  timezone: z.string().min(1),
  added: z
    .array(
      z.strictObject({
        id: z.uuid(),
        data: z.union([
          healthFoodSchema,
          workoutSchema.refine(
            (workout) => workout.healthDuration !== undefined,
          ),
        ]),
      }),
    )
    .max(200),
  removed: z.array(z.uuid()).max(200),
});
export type HealthPage = z.infer<typeof HealthPage>;
export const HealthPageResult = z.object({ changed: z.boolean() });
