import { expect, test } from "bun:test";
import { requiredContract } from "../src/app";
import { planChosen, settingsSchema, storedSettings } from "../src/domain";
import {
  assistantClients,
  assistantConnector,
  assistantSetupCopy,
  noTemplatesText,
  parseAge,
  planSummary,
  profileError,
  savedProfile,
  setupCopy,
  startingProfile,
} from "../src/onboarding";
import {
  builtPlan,
  atGym,
  equipmentExercises,
  gymEquipment,
  maximumRoutineExercises,
  planTemplates,
  profileOnly,
  rankTemplates,
  setupErrors,
  templatePlan,
  withEquipment,
  withGym,
} from "../src/templates";
import type { EquipmentType } from "../src/catalogue";
import type { Settings } from "../src/domain";
import type { SetupProfile } from "../src/templates";

const profile: SetupProfile = {
  ...startingProfile(),
  goal: "  Get stronger  ",
  units: "lb",
};
const home: EquipmentType[] = ["dumbbells", "adjustable-bench"];
const gym: EquipmentType[] = withGym(
  ["dumbbells", "adjustable-bench", "pull-up-bar"],
  true,
);
const tz = "Australia/Brisbane";
const today = "2026-12-07";

test("checks the goal and age onboarding asks for", () => {
  expect(profileError(profile)).toBe("");
  expect(profileError({ ...profile, goal: "  " })).toBe(setupCopy.goalError);
  expect(profileError({ ...profile, goal: "a".repeat(161) })).toBe(
    setupCopy.goalError,
  );
  expect(profileError({ ...profile, age: 15 })).toBe(setupCopy.ageError);
  expect(profileError({ ...profile, age: Number.NaN })).toBe(
    setupCopy.ageError,
  );
  expect(profileError({ ...profile, age: 64 })).toBe("");
  expect(parseAge(" ")).toBeNull();
  expect(parseAge("42")).toBe(42);
  expect(parseAge("4.2")).toBeNaN();
});

test("a profile alone saves an empty week that needs records contract 13", () => {
  const settings = profileOnly(
    { ...profile, age: 40, equipment: gym },
    tz,
    today,
  );
  expect(settings).not.toBeNull();
  if (!settings) return;
  expect(settings).toMatchObject({
    goal: "Get stronger",
    units: "lb",
    age: 40,
    experience: "new",
    daysPerWeek: 3,
    routines: [],
    schedule: Array(7).fill("rest"),
  });
  expect(planChosen(settings)).toBe(false);
  // Days a week needs contract 17; until then saves leave it out.
  expect(requiredContract(settings)).toBe(17);
  expect(requiredContract(storedSettings(settings, 16))).toBe(13);
  expect(savedProfile(settings)).toMatchObject({ age: 40 });
  expect(atGym(savedProfile(settings).equipment)).toBe(true);
  expect(profileOnly({ ...profile, goal: "" }, tz, today)).toBeNull();
});

test("onboarding restores the days a week a saved profile keeps", () => {
  // Plan with an assistant saves the profile, then Choose another way
  // starts from it.
  const settings = profileOnly({ ...profile, days: 5 }, tz, today);
  if (!settings) throw new Error("profile");
  expect(settings.daysPerWeek).toBe(5);
  expect(savedProfile(settings).days).toBe(5);
  // A profile saved before Fitness kept it starts from three days.
  expect(savedProfile(storedSettings(settings, 16)).days).toBe(3);
  // Days an assistant set outside onboarding's choices become the nearest.
  expect(savedProfile({ ...settings, daysPerWeek: 1 }).days).toBe(2);
  expect(savedProfile({ ...settings, daysPerWeek: 7 }).days).toBe(6);
  // Every plan onboarding saves keeps the answer.
  const template = planTemplates[0];
  if (!template) throw new Error("template");
  expect(
    templatePlan(template, { ...profile, days: 4 }, tz, today)?.daysPerWeek,
  ).toBe(4);
});

test("settings with no routines keep every day empty", () => {
  const settings = profileOnly(profile, tz, today);
  if (!settings) throw new Error("profile");
  const schedule = (day: "strength" | "run") =>
    settings.schedule.map((rest, index) => (index === 0 ? day : rest));
  const empty: Settings[] = [
    { ...settings, schedule: schedule("strength") },
    { ...settings, schedule: schedule("run") },
    { ...settings, dayPlans: { [today]: { type: "run", routine: null } } },
  ];
  for (const plan of empty) {
    const parsed = settingsSchema.safeParse(plan);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe(
      "Add a routine to plan sessions.",
    );
  }
});

test("every template builds a valid plan from catalogue exercises", () => {
  expect(new Set(planTemplates.map((t) => t.id)).size).toBe(
    planTemplates.length,
  );
  const routineIds = planTemplates.flatMap((t) => t.routines.map((r) => r.id));
  expect(new Set(routineIds).size).toBe(routineIds.length);
  for (const template of planTemplates) {
    const plan = templatePlan(template, profile, tz, today);
    expect(plan).not.toBeNull();
    if (!plan) continue;
    expect(planChosen(plan)).toBe(true);
    expect(plan.startDate).toBe(today);
    expect(plan.sessionMinutes).toBe(template.sessionMinutes);
    // Every exercise is one the equipment it's built around supports.
    const kit = { dumbbells: home, gym, bodyweight: [] }[template.kit];
    const supported = new Set(
      equipmentExercises(kit, 15).map((entry) => entry.id),
    );
    for (const routine of plan.routines)
      for (const exercise of routine.exercises)
        expect(supported.has(exercise.id)).toBe(true);
  }
});

test("ranks templates by experience, days and equipment, gentle first from 50", () => {
  const ids = (p: SetupProfile, contract = 13) =>
    rankTemplates(p, contract).map((t) => t.id);
  expect(ids({ ...profile, experience: "new", days: 3 })).toEqual([
    "gentle-start",
    "full-body-dumbbells",
    "run-focus",
    "strength-and-runs",
  ]);
  expect(ids({ ...profile, experience: "returning", days: 3 })[0]).toBe(
    "full-body-dumbbells",
  );
  expect(ids({ ...profile, experience: "returning", days: 5 })[0]).toBe(
    "strength-and-runs",
  );
  expect(
    ids({ ...profile, experience: "experienced", days: 4, equipment: gym })[0],
  ).toBe("upper-lower");
  expect(
    ids({ ...profile, experience: "new", days: 3, equipment: gym })[0],
  ).toBe("gym-machines");
  expect(
    ids({ ...profile, experience: "returning", days: 5, age: 58 })[0],
  ).toBe("gentle-start");
  // From 50, Gentle start comes first for every experience, equipment and number of days.
  for (const experience of ["new", "returning", "experienced"] as const)
    for (const equipment of [home, gym])
      for (const days of [2, 3, 4, 5, 6])
        expect(
          ids({ ...profile, experience, equipment, days, age: 55 })[0],
        ).toBe("gentle-start");
  // Gym templates use exercises records contract 5 added.
  expect(ids({ ...profile, equipment: gym }, 4)).not.toContain("gym-machines");
  // Without equipment that fits, no template shows before contract 15.
  expect(ids({ ...profile, equipment: [] })).toEqual([]);
});

test("offers bodyweight templates from contract 15, after templates for the person's equipment", () => {
  const ids = (p: SetupProfile, contract = 15) =>
    rankTemplates(p, contract).map((t) => t.id);
  const none: EquipmentType[] = [];
  expect(
    ids({ ...profile, experience: "new", days: 3, equipment: none }),
  ).toEqual([
    "bodyweight-start",
    "bodyweight-full-body",
    "bodyweight-and-runs",
  ]);
  expect(
    ids({ ...profile, experience: "returning", days: 3, equipment: none })[0],
  ).toBe("bodyweight-full-body");
  expect(
    ids({ ...profile, experience: "experienced", days: 4, equipment: none })[0],
  ).toBe("bodyweight-and-runs");
  // A pull-up bar or bands alone fit only the bodyweight templates.
  expect(
    ids({ ...profile, equipment: ["pull-up-bar", "resistance-bands"] }),
  ).toHaveLength(3);
  // Dumbbell and gym templates keep their order ahead of the bodyweight ones.
  for (const equipment of [home, gym])
    for (const experience of ["new", "returning", "experienced"] as const)
      for (const days of [2, 3, 4, 5, 6]) {
        const p = { ...profile, experience, equipment, days };
        const ranked = ids(p);
        expect(ranked.slice(0, -3)).toEqual(ids(p, 14));
        expect(ranked.slice(-3).sort()).toEqual([
          "bodyweight-and-runs",
          "bodyweight-full-body",
          "bodyweight-start",
        ]);
      }
  // From 50, the gentle template comes first among those that fit.
  expect(
    ids({
      ...profile,
      experience: "experienced",
      days: 5,
      equipment: none,
      age: 60,
    })[0],
  ).toBe("bodyweight-start");
  expect(ids({ ...profile, days: 5, equipment: home, age: 60 })[0]).toBe(
    "gentle-start",
  );
  const gymOnly = withGym([], true);
  expect(ids({ ...profile, equipment: gymOnly, age: 60 })[0]).toBe(
    "gym-machines",
  );
});

test("says templates aren't available yet when they fit but need a newer contract", () => {
  const gymOnly = withGym([], true);
  // Before contract 5 nothing fits gym equipment alone, and before 15 nothing fits no equipment.
  expect(rankTemplates({ ...profile, equipment: gymOnly }, 4)).toEqual([]);
  expect(rankTemplates({ ...profile, equipment: [] }, 14)).toEqual([]);
  for (const equipment of [gymOnly, []])
    expect(noTemplatesText({ ...profile, equipment })).toBe(
      setupCopy.templates.later,
    );
  // A profile no template can be built for keeps the original words.
  expect(noTemplatesText({ ...profile, equipment: [], age: 5 })).toBe(
    setupCopy.templates.none,
  );
});

test("templates start with at least three lighter weeks from 50", () => {
  const template = planTemplates.find((t) => t.id === "upper-lower");
  if (!template) throw new Error("template");
  expect(templatePlan(template, profile, tz, today)?.introductionWeeks).toBe(1);
  expect(
    templatePlan(template, { ...profile, age: 50 }, tz, today)
      ?.introductionWeeks,
  ).toBe(3);
});

test("builds a week from chosen days and exercises", () => {
  const schedule = [
    "strength",
    "rest",
    "run",
    "rest",
    "strength",
    "rest",
    "rest",
  ] as const;
  const built = builtPlan(
    { schedule: [...schedule], routines: [["squat", "row"], ["rdl"]] },
    profile,
    tz,
    today,
  );
  expect(built.ok).toBe(true);
  if (!built.ok) return;
  expect(built.settings.routines.map((r) => r.name)).toEqual([
    "Strength A",
    "Strength B",
  ]);
  expect(planSummary(built.settings).strength).toBe(
    "2 days · Strength A and Strength B take turns",
  );
  type Day = "rest" | "strength" | "run";
  const build = (schedule: Day[], routines: string[][]) =>
    builtPlan({ schedule, routines }, profile, tz, today);
  const rest = Array<Day>(7).fill("rest");
  expect(build(rest, [])).toEqual({ ok: false, error: setupErrors.noDays });
  const oneStrength: Day[] = ["strength", ...rest.slice(1)];
  expect(build(oneStrength, [])).toEqual({
    ok: false,
    error: setupErrors.noRoutine,
  });
  expect(build(oneStrength, [["squat"], []])).toEqual({
    ok: false,
    error: setupErrors.emptyRoutine("Strength B"),
  });
  const oneRun: Day[] = ["run", ...rest.slice(1)];
  // Settings keeps at least one routine, so a week needs a strength day.
  for (const routines of [[], [["squat"]]])
    expect(build(oneRun, routines)).toEqual({
      ok: false,
      error: setupErrors.runsOnly,
    });
});

test("lists only the exercises the equipment supports", () => {
  const dumbbells = equipmentExercises(home, 13).map((e) => e.id);
  expect(dumbbells).toContain("incline");
  expect(dumbbells).not.toContain("leg-press");
  expect(
    equipmentExercises(["dumbbells", "flat-bench"], 13).map((e) => e.id),
  ).not.toContain("incline");
  expect(equipmentExercises(gym, 4).map((e) => e.id)).not.toContain(
    "leg-press",
  );
  expect(equipmentExercises(gym, 13).map((e) => e.id)).toContain("leg-press");
});

test("the gym choice adds and removes only the gym's own equipment", () => {
  const flat: EquipmentType[] = ["dumbbells", "flat-bench"];
  const atTheGym = withGym(flat, true);
  expect(atGym(atTheGym)).toBe(true);
  expect(atTheGym).toEqual(expect.arrayContaining([...flat, ...gymEquipment]));
  // Home pieces change on their own, and the gym choice stays.
  expect(atGym(withEquipment(atTheGym, "flat-bench", false))).toBe(true);
  expect(withGym(atTheGym, false)).toEqual(flat);
  expect(withEquipment(flat, "kettlebells", true)).toEqual([
    "dumbbells",
    "flat-bench",
    "kettlebells",
  ]);
  expect(withEquipment(flat, "flat-bench", false)).toEqual(["dumbbells"]);
});

test("offers each assistant with its connector help page, ending with any MCP client", () => {
  expect(assistantClients.map((client) => client.label)).toEqual([
    "Claude",
    "ChatGPT",
    "Other MCP client",
  ]);
  for (const client of assistantClients.slice(0, 2))
    expect(new URL(client.instructions ?? "").protocol).toBe("https:");
  expect(assistantClients.at(-1)?.instructions).toBeNull();
  expect(assistantSetupCopy.connect.instructions("ChatGPT")).toBe(
    "Connector instructions for ChatGPT",
  );
});

test("connect explains what each permission shares before the connector URL", () => {
  const { access } = assistantSetupCopy.connect;
  expect(access).toContain("Plan access");
  expect(access).toContain(
    "read access can see your entries, including Apple Health imports",
  );
  expect(access).toContain(
    "each weigh-in's date and weight and each run's date, distance, duration and notes",
  );
  expect(access).toContain(
    "If an import matches a run you already logged, the assistant can read your original note.",
  );
  expect(access).toContain(
    "The connector excludes heart rate, routes and other run details from Apple Health.",
  );
  expect(access).toContain("its own privacy policy");
});

test("the setup prompt asks the assistant to read the profile and send a proposal to review", () => {
  const { prompt } = assistantSetupCopy.conversation;
  expect(prompt).toStartWith("Help me set up my training in byo.fitness.");
  expect(prompt).toContain("Read my profile first.");
  expect(prompt).toContain(
    "give me the link to review the plan in byo.fitness.",
  );
});

test("accepts only an HTTPS Fitness MCP endpoint as the connector URL", () => {
  expect(assistantConnector("https://fitness.example.org/api/mcp")).toBe(
    "https://fitness.example.org/api/mcp",
  );
  for (const value of [
    null,
    undefined,
    42,
    "",
    "not a url",
    "http://fitness.example.org/api/mcp",
    "https://fitness.example.org/api/mcp/",
    "https://fitness.example.org/mcp",
    "https://fitness.example.org/api/mcp?next=1",
    "https://fitness.example.org/api/mcp#top",
    "https://user:secret@fitness.example.org/api/mcp",
    "HTTPS://Fitness.example.org/api/mcp",
  ])
    expect(assistantConnector(value)).toBeNull();
});

test("a plan chosen after saving a profile keeps the profile's other settings", () => {
  const profileSaved = profileOnly(profile, tz, "2026-12-01");
  if (!profileSaved) throw new Error("profile");
  // An assistant turned off spoken Watch cues before a plan was chosen.
  const saved: Settings = { ...profileSaved, watchSpeech: false };
  const template = planTemplates[0]!;
  const plan = templatePlan(template, profile, tz, today, saved);
  expect(plan?.watchSpeech).toBe(false);
  expect(plan?.startDate).toBe(today);
  expect(plan?.schedule).toEqual([...template.schedule]);
  const built = builtPlan(
    {
      schedule: ["strength", "rest", "rest", "rest", "rest", "rest", "rest"],
      routines: [["squat"]],
    },
    profile,
    tz,
    today,
    saved,
  );
  expect(built.ok && built.settings.watchSpeech).toBe(false);
  expect(profileOnly(profile, tz, today, saved)?.watchSpeech).toBe(false);
});

test("a built routine keeps up to the routine limit", () => {
  const atTheGym = { ...profile, equipment: gym };
  const ids = equipmentExercises(gym, 13).map(({ id }) => id);
  const week = (count: number) => ({
    schedule: [
      "strength",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ] as Settings["schedule"],
    routines: [ids.slice(0, count)],
  });
  expect(ids.length).toBeGreaterThan(maximumRoutineExercises);
  expect(builtPlan(week(maximumRoutineExercises), atTheGym, tz, today).ok).toBe(
    true,
  );
  expect(
    builtPlan(week(maximumRoutineExercises + 1), atTheGym, tz, today),
  ).toEqual({
    ok: false,
    error: setupErrors.fullRoutine("Strength A"),
  });
});

test("resuming setup keeps the saved equipment", () => {
  const profileSaved = profileOnly(profile, tz, "2026-12-01");
  if (!profileSaved) throw new Error("profile");
  for (const equipment of [
    ["dumbbells", "flat-bench"],
    ["dumbbells", "barbell", "flat-bench"],
  ] as EquipmentType[][]) {
    const saved: Settings = { ...profileSaved, availableEquipment: equipment };
    const resumed = savedProfile(saved);
    expect(resumed.equipment).toEqual(equipment);
    expect(atGym(resumed.equipment)).toBe(false);
    const ranked = rankTemplates(resumed, 13);
    expect(ranked.length).toBeGreaterThan(0);
    for (const template of ranked) {
      const plan = templatePlan(template, resumed, tz, today, saved);
      expect(plan?.availableEquipment).toEqual(equipment);
      // Templates offer only what that equipment supports.
      const supported = new Set(
        equipmentExercises(equipment, 13).map(({ id }) => id),
      );
      for (const routine of plan?.routines ?? [])
        for (const exercise of routine.exercises)
          expect(supported.has(exercise.id)).toBe(true);
    }
  }
});
