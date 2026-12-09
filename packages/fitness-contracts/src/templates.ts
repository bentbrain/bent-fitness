/**
 * Starting plans onboarding offers, and how they're ranked for the profile
 * a person gives. Both apps list them in the same order with the same words.
 */
import { requiredContract, storedExercises } from "./app";
import {
  catalogue,
  equipmentTypes,
  missingEquipment,
  storedEquipment,
} from "./catalogue";
import type { EquipmentType } from "./catalogue";
import {
  defaultSettings,
  exercises,
  settingsSchema,
  storedSettings,
} from "./domain";
import type { Settings } from "./domain";

export type Experience = NonNullable<Settings["experience"]>;
/**
 * What a template is built around: dumbbells at home, a gym, or bodyweight
 * exercises that need only the floor.
 */
export type Kit = "dumbbells" | "gym" | "bodyweight";
type Day = Settings["schedule"][number];

/** Equipment onboarding lists one piece at a time, for training at home. */
export const homeEquipment: EquipmentType[] = [
  "dumbbells",
  "adjustable-bench",
  "flat-bench",
  "kettlebells",
  "resistance-bands",
  "pull-up-bar",
  "wall-chair-counter",
];

/**
 * The home equipment onboarding offers while Fitness stores records
 * `contract`: each piece it can save in a profile.
 */
export function setupEquipment(contract: number) {
  return storedEquipment(homeEquipment, contract);
}

/**
 * The equipment "I train at a gym" adds: barbells, racks, cables and
 * machines. Dumbbells, benches and the other home pieces are ticked on
 * their own.
 */
export const gymEquipment: EquipmentType[] = [
  "barbell",
  "squat-rack",
  "cable-station",
  "lat-pulldown",
  "seated-row",
  "leg-press",
  "leg-curl",
  "leg-extension",
  "chest-press-machine",
  "shoulder-press-machine",
];

/** Whether `equipment` includes everything a gym adds. */
export function atGym(equipment: readonly EquipmentType[]) {
  return gymEquipment.every((item) => equipment.includes(item));
}

/** `equipment` with the gym's equipment added or taken away, in catalogue order. */
export function withGym(equipment: readonly EquipmentType[], gym: boolean) {
  return equipmentTypes.filter((item) =>
    gymEquipment.includes(item) ? gym : equipment.includes(item),
  );
}

/** `equipment` with `item` added or taken away, in catalogue order. */
export function withEquipment(
  equipment: readonly EquipmentType[],
  item: EquipmentType,
  on: boolean,
) {
  return equipmentTypes.filter((type) =>
    type === item ? on : equipment.includes(type),
  );
}

/** What onboarding asks before a person chooses how to set up their plan. */
export type SetupProfile = {
  goal: string;
  units: Settings["units"];
  /** Optional, from 16 to 120. */
  age: number | null;
  experience: Experience;
  /** Training days a week, runs included. */
  days: number;
  /** The equipment the person has, in catalogue order. */
  equipment: EquipmentType[];
};

/** The days-a-week choices onboarding offers. */
export const setupDays = [2, 3, 4, 5, 6] as const;

/** From this age, templates start with at least three lighter weeks. */
export const gentleAge = 50;

type TemplateRoutine = {
  id: string;
  name: string;
  /** Catalogue ids, with sets when the template uses fewer than the default. */
  exercises: (string | { id: string; sets: number })[];
};

export type PlanTemplate = {
  id: string;
  name: string;
  description: string;
  /** The experience levels it suits. */
  levels: readonly Experience[];
  /** What it's built around. Its exercises name the equipment it needs. */
  kit: Kit;
  schedule: readonly Day[];
  sessionMinutes: number;
  introductionWeeks: number;
  /** Ranked first from `gentleAge`. */
  gentle?: boolean;
  routines: readonly TemplateRoutine[];
};

const s = "strength",
  r = "run",
  o = "rest";

/** The two routines the bodyweight templates alternate. */
const bodyweightA = [
  "bodyweight-squat",
  "push-up",
  "reverse-lunge",
  "single-leg-glute-bridge",
  "dead-bug",
  "side-plank",
];
const bodyweightB = [
  "bodyweight-split-squat",
  "pike-push-up",
  "lateral-lunge",
  "prone-back-extension",
  "mountain-climber",
  "hollow-body-hold",
];

/** Every template, in the order both apps list them before ranking. */
export const planTemplates: readonly PlanTemplate[] = [
  {
    id: "gentle-start",
    name: "Gentle start",
    description:
      "Two short full-body sessions and an easy run, with two sets per exercise.",
    levels: ["new", "returning"],
    kit: "dumbbells",
    schedule: [s, o, o, s, o, r, o],
    sessionMinutes: 30,
    introductionWeeks: 3,
    gentle: true,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000101",
        name: "Full body",
        exercises: [
          { id: "squat", sets: 2 },
          { id: "incline", sets: 2 },
          { id: "row", sets: 2 },
          { id: "rdl", sets: 2 },
          "plank",
        ],
      },
    ],
  },
  {
    id: "full-body-dumbbells",
    name: "Full-body dumbbells",
    description:
      "Three full-body sessions a week. Strength A and Strength B take turns.",
    levels: ["new", "returning"],
    kit: "dumbbells",
    schedule: [s, o, s, o, s, o, o],
    sessionMinutes: 45,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000111",
        name: "Strength A",
        exercises: ["squat", "bench", "row", "rdl", "raise", "plank"],
      },
      {
        id: "00000000-0000-4000-8000-000000000112",
        name: "Strength B",
        exercises: ["split", "incline", "row", "rdl", "press", "curl"],
      },
    ],
  },
  {
    id: "strength-and-runs",
    name: "Strength and easy runs",
    description:
      "Three dumbbell sessions and two easy runs. Strength A and Strength B take turns.",
    levels: ["returning", "experienced"],
    kit: "dumbbells",
    schedule: [s, r, s, o, s, r, o],
    sessionMinutes: 45,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-00000000000a",
        name: "Strength A",
        exercises: ["squat", "bench", "row", "rdl", "raise", "plank"],
      },
      {
        id: "00000000-0000-4000-8000-00000000000b",
        name: "Strength B",
        exercises: ["split", "incline", "row", "rdl", "press", "curl"],
      },
    ],
  },
  {
    id: "run-focus",
    name: "Run focus",
    description:
      "Three easy runs and one strength session for the legs, back and core.",
    levels: ["new", "returning", "experienced"],
    kit: "dumbbells",
    schedule: [r, s, o, r, o, r, o],
    sessionMinutes: 40,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000131",
        name: "Runner strength",
        exercises: ["split", "rdl", "squat", "row", "plank"],
      },
    ],
  },
  {
    id: "gym-machines",
    name: "Gym machines",
    description:
      "Three full-body sessions on machines and cables. Machines A and Machines B take turns.",
    levels: ["new", "returning"],
    kit: "gym",
    schedule: [s, o, s, o, s, o, o],
    sessionMinutes: 45,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000141",
        name: "Machines A",
        exercises: [
          "leg-press",
          "machine-chest-press",
          "seated-cable-row",
          "lying-leg-curl",
          "pallof-press",
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000142",
        name: "Machines B",
        exercises: [
          "leg-press",
          "lat-pulldown",
          "machine-shoulder-press",
          "leg-extension",
          "face-pull",
        ],
      },
    ],
  },
  {
    id: "upper-lower",
    name: "Upper and lower",
    description: "Four barbell sessions a week. Upper and Lower take turns.",
    levels: ["returning", "experienced"],
    kit: "gym",
    schedule: [s, s, o, s, s, o, o],
    sessionMinutes: 60,
    introductionWeeks: 1,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000151",
        name: "Upper",
        exercises: [
          "barbell-bench-press",
          "barbell-bent-over-row",
          "barbell-overhead-press",
          "lat-pulldown",
          "triceps-pushdown",
          "curl",
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000152",
        name: "Lower",
        exercises: [
          "barbell-back-squat",
          "barbell-romanian-deadlift",
          "leg-press",
          "lying-leg-curl",
          "plank",
        ],
      },
    ],
  },
  {
    id: "bodyweight-start",
    name: "Bodyweight start",
    description:
      "Two short full-body sessions with no equipment and an easy run, with two sets per exercise.",
    levels: ["new", "returning"],
    kit: "bodyweight",
    schedule: [s, o, o, s, o, r, o],
    sessionMinutes: 30,
    introductionWeeks: 3,
    gentle: true,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000171",
        name: "Full body",
        exercises: [
          { id: "bodyweight-squat", sets: 2 },
          { id: "knee-push-up", sets: 2 },
          { id: "glute-bridge", sets: 2 },
          { id: "bird-dog", sets: 2 },
          "plank",
        ],
      },
    ],
  },
  {
    id: "bodyweight-full-body",
    name: "Bodyweight full body",
    description:
      "Three full-body sessions with no equipment. Bodyweight A and Bodyweight B take turns.",
    levels: ["returning", "experienced"],
    kit: "bodyweight",
    schedule: [s, o, s, o, s, o, o],
    sessionMinutes: 45,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000181",
        name: "Bodyweight A",
        exercises: bodyweightA,
      },
      {
        id: "00000000-0000-4000-8000-000000000182",
        name: "Bodyweight B",
        exercises: bodyweightB,
      },
    ],
  },
  {
    id: "bodyweight-and-runs",
    name: "Bodyweight and easy runs",
    description:
      "Two bodyweight sessions and two easy runs. Bodyweight A and Bodyweight B take turns.",
    levels: ["returning", "experienced"],
    kit: "bodyweight",
    schedule: [s, r, o, s, o, r, o],
    sessionMinutes: 45,
    introductionWeeks: 2,
    routines: [
      {
        id: "00000000-0000-4000-8000-000000000191",
        name: "Bodyweight A",
        exercises: bodyweightA,
      },
      {
        id: "00000000-0000-4000-8000-000000000192",
        name: "Bodyweight B",
        exercises: bodyweightB,
      },
    ],
  },
];

/** Training days a week in `schedule`, runs included. */
export function trainingDays(schedule: readonly Day[]) {
  return schedule.filter((day) => day !== "rest").length;
}

/**
 * The planning profile fields onboarding saves with any plan, including
 * the days a week it asks for. `saved` is a profile saved earlier without
 * a plan: its other settings, such as ones an assistant changed, carry
 * over, and the plan starts `today`.
 */
export function profileSettings(
  profile: SetupProfile,
  timezone: string,
  today: string,
  saved?: Settings,
) {
  const goal = settingsSchema.shape.goal.safeParse(profile.goal.trim());
  if (!goal.success) return null;
  const age =
    profile.age === null
      ? null
      : settingsSchema.shape.age.safeParse(profile.age);
  if (age && !age.success) return null;
  const base: Settings = saved
    ? { ...saved, startDate: today }
    : defaultSettings(today, timezone);
  // A saved profile has an empty week, so its repeating runs have no days.
  delete base.weeklyRuns;
  return {
    ...base,
    goal: goal.data,
    units: profile.units,
    age: age ? age.data : null,
    experience: profile.experience,
    daysPerWeek: profile.days,
    availableEquipment: equipmentTypes.filter((item) =>
      profile.equipment.includes(item),
    ),
  } satisfies Settings;
}

/**
 * The profile with an empty week: no routines and rest on every day. An
 * assistant reads it while it plans. Saving it needs records contract 13.
 */
export function profileOnly(
  profile: SetupProfile,
  timezone: string,
  today: string,
  saved?: Settings,
): Settings | null {
  const base = profileSettings(profile, timezone, today, saved);
  if (!base) return null;
  return settingsSchema.parse({
    ...base,
    schedule: ["rest", "rest", "rest", "rest", "rest", "rest", "rest"],
    routines: [],
  });
}

/** The template's plan for `profile`, starting `today`. */
export function templatePlan(
  template: PlanTemplate,
  profile: SetupProfile,
  timezone: string,
  today: string,
  saved?: Settings,
): Settings | null {
  const base = profileSettings(profile, timezone, today, saved);
  if (!base) return null;
  const older = profile.age !== null && profile.age >= gentleAge;
  return settingsSchema.parse({
    ...base,
    schedule: [...template.schedule],
    sessionMinutes: template.sessionMinutes,
    introductionWeeks: Math.max(template.introductionWeeks, older ? 3 : 0),
    routines: template.routines.map((routine) => ({
      id: routine.id,
      name: routine.name,
      exercises: routine.exercises.map((item) => {
        const { id, sets } =
          typeof item === "string" ? { id: item, sets: undefined } : item;
        const exercise = exercises.find((entry) => entry.id === id);
        if (!exercise) throw new Error(`Unknown exercise ${id}`);
        return { ...exercise, ...(sets ? { sets } : {}) };
      }),
    })),
  });
}

/** 1 for a bodyweight template, which follows every equipment template that fits. */
const bodyweightLast = (template: PlanTemplate) =>
  Number(template.kit === "bodyweight");

/** Gentle templates suit people new to training more than people returning or experienced. */
function gentleScore(profile: SetupProfile) {
  return profile.experience === "new" ? 0 : 1;
}

/**
 * The templates `profile`'s equipment supports and that Fitness can save
 * while it stores records `contract`, best match first. Templates built
 * around equipment the person has come before bodyweight ones. Within each,
 * gentle templates rank first from `gentleAge`; otherwise experience counts
 * most, then how close the training days are, then whether the template
 * suits training at a gym, and gentle templates suit people new to training.
 */
export function rankTemplates(profile: SetupProfile, contract: number) {
  const older = profile.age !== null && profile.age >= gentleAge;
  const gym = atGym(profile.equipment);
  return (
    planTemplates
      .filter((template) =>
        template.routines.every((routine) =>
          routine.exercises.every((item) => {
            const id = typeof item === "string" ? item : item.id;
            const entry = catalogue.find((exercise) => exercise.id === id);
            return (
              entry && missingEquipment(entry, profile.equipment).length === 0
            );
          }),
        ),
      )
      .map((template, index) => {
        const plan = templatePlan(
          template,
          { ...profile, goal: profile.goal.trim() || "Train" },
          "UTC",
          "2026-01-05",
        );
        const score =
          (template.levels.includes(profile.experience) ? 0 : 4) +
          Math.abs(trainingDays(template.schedule) - profile.days) +
          ((template.kit === "gym") === gym ? 0 : 1) +
          (template.gentle ? gentleScore(profile) : 0);
        return { template, plan, score, index };
      })
      // Saves leave out profile fields Fitness can't keep yet, so only the
      // template's own sessions and exercises decide.
      .filter(
        ({ plan }) =>
          plan !== null &&
          requiredContract(storedSettings(plan, contract)) <= contract,
      )
      .sort(
        (a, b) =>
          bodyweightLast(a.template) - bodyweightLast(b.template) ||
          // From gentleAge, gentle templates come first within each group.
          (older
            ? Number(!a.template.gentle) - Number(!b.template.gentle)
            : 0) ||
          a.score - b.score ||
          a.index - b.index,
      )
      .map(({ template }) => template)
  );
}

/** The most routines a plan built in onboarding has. */
export const maximumBuiltRoutines = 3;
/** The most exercises a routine keeps. */
export const maximumRoutineExercises = 15;
/** The names built routines take, in order, matching their colours. */
export const builtRoutineNames = ["Strength A", "Strength B", "Strength C"];
/** Ids for built routines, in order. */
const builtRoutineIds = [
  "00000000-0000-4000-8000-000000000161",
  "00000000-0000-4000-8000-000000000162",
  "00000000-0000-4000-8000-000000000163",
];

/**
 * The catalogue exercises `equipment` supports that Fitness can save while
 * it stores records `contract`, in catalogue order.
 */
export function equipmentExercises(
  equipment: readonly EquipmentType[],
  contract: number,
) {
  return storedExercises(catalogue, contract).filter(
    (entry) => missingEquipment(entry, equipment).length === 0,
  );
}

/** A week someone builds in onboarding: their days and each routine's exercises. */
export type BuiltWeek = {
  schedule: Day[];
  /** Catalogue ids for each routine, in order. */
  routines: string[][];
};

/**
 * The plan from a week built in onboarding, or the first problem with it.
 * Strength days take turns through the routines, so the week needs at
 * least one strength day with a routine.
 */
export function builtPlan(
  week: BuiltWeek,
  profile: SetupProfile,
  timezone: string,
  today: string,
  saved?: Settings,
): { ok: true; settings: Settings } | { ok: false; error: string } {
  const base = profileSettings(profile, timezone, today, saved);
  if (!base) return { ok: false, error: setupErrors.profile };
  if (trainingDays(week.schedule) === 0)
    return { ok: false, error: setupErrors.noDays };
  if (!week.schedule.includes("strength"))
    return { ok: false, error: setupErrors.runsOnly };
  const routines = week.routines.slice(0, maximumBuiltRoutines);
  if (routines.length === 0) return { ok: false, error: setupErrors.noRoutine };
  const full = routines.findIndex(
    (ids) => ids.length > maximumRoutineExercises,
  );
  if (full >= 0)
    return {
      ok: false,
      error: setupErrors.fullRoutine(builtRoutineNames[full] ?? "Strength"),
    };
  const empty = routines.findIndex((ids) => ids.length === 0);
  if (empty >= 0)
    return {
      ok: false,
      error: setupErrors.emptyRoutine(builtRoutineNames[empty] ?? "Strength"),
    };
  const parsed = settingsSchema.safeParse({
    ...base,
    schedule: week.schedule,
    routines: routines.map((ids, index) => ({
      id: builtRoutineIds[index],
      name: builtRoutineNames[index],
      exercises: ids.map((id) => {
        const exercise = exercises.find((entry) => entry.id === id);
        if (!exercise) throw new Error(`Unknown exercise ${id}`);
        return { ...exercise };
      }),
    })),
  });
  if (!parsed.success) return { ok: false, error: setupErrors.invalid };
  return { ok: true, settings: parsed.data };
}

/** Errors setting up a plan shows, in both apps. */
export const setupErrors = {
  profile: "Enter a goal of up to 160 characters and an age from 16 to 120.",
  noDays: "Choose at least one training day.",
  noRoutine: "Add a routine for your strength days.",
  emptyRoutine: (name: string) => `Add at least one exercise to ${name}.`,
  runsOnly: "Add a strength day with a routine to save this week.",
  fullRoutine: (name: string) =>
    `Keep ${name} to ${maximumRoutineExercises} exercises.`,
  invalid: "Check your week and routines, then save again.",
};

/** Strength days spread through the week, for the week builder to start from. */
const spread: Record<number, number[]> = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 4, 5],
  6: [0, 1, 2, 3, 4, 5],
};

/** The week the builder starts with: `days` strength days and one empty routine. */
export function startingWeek(days: number): BuiltWeek {
  const chosen = spread[days] ?? spread[3] ?? [];
  return {
    schedule: Array.from({ length: 7 }, (_, index) =>
      chosen.includes(index) ? "strength" : "rest",
    ),
    routines: [[]],
  };
}
