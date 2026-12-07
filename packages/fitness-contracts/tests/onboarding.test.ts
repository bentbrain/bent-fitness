import { expect, test } from "bun:test";
import { requiredContract } from "../src/app";
import { planChosen, settingsSchema } from "../src/domain";
import {
  assistantClients,
  assistantConnector,
  assistantSetupCopy,
  parseAge,
  planSummary,
  profileError,
  savedProfile,
  setupCopy,
  startingProfile,
} from "../src/onboarding";
import {
  builtPlan,
  kitExercises,
  maximumRoutineExercises,
  planTemplates,
  profileOnly,
  rankTemplates,
  setupErrors,
  templatePlan,
} from "../src/templates";
import type { Settings } from "../src/domain";
import type { SetupProfile } from "../src/templates";

const profile: SetupProfile = {
  ...startingProfile(),
  goal: "  Get stronger  ",
  units: "lb",
};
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
  const settings = profileOnly({ ...profile, age: 40, kit: "gym" }, tz, today);
  expect(settings).not.toBeNull();
  if (!settings) return;
  expect(settings).toMatchObject({
    goal: "Get stronger",
    units: "lb",
    age: 40,
    experience: "new",
    routines: [],
    schedule: Array(7).fill("rest"),
  });
  expect(planChosen(settings)).toBe(false);
  expect(requiredContract(settings)).toBe(13);
  expect(savedProfile(settings)).toMatchObject({ kit: "gym", age: 40 });
  expect(profileOnly({ ...profile, goal: "" }, tz, today)).toBeNull();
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
    // Every exercise is one the template's kit supports.
    const supported = new Set(
      kitExercises(template.kit, 13).map((entry) => entry.id),
    );
    for (const routine of plan.routines)
      for (const exercise of routine.exercises)
        expect(supported.has(exercise.id)).toBe(true);
  }
});

test("ranks templates by experience, days and kit, gentle first from 50", () => {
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
    ids({ ...profile, experience: "experienced", days: 4, kit: "gym" })[0],
  ).toBe("upper-lower");
  expect(ids({ ...profile, experience: "new", days: 3, kit: "gym" })[0]).toBe(
    "gym-machines",
  );
  expect(
    ids({ ...profile, experience: "returning", days: 5, age: 58 })[0],
  ).toBe("gentle-start");
  // From 50, Gentle start comes first for every experience, kit and number of days.
  for (const experience of ["new", "returning", "experienced"] as const)
    for (const kit of ["dumbbells", "gym"] as const)
      for (const days of [2, 3, 4, 5, 6])
        expect(ids({ ...profile, experience, kit, days, age: 55 })[0]).toBe(
          "gentle-start",
        );
  // Gym templates use exercises records contract 5 added.
  expect(ids({ ...profile, kit: "gym" }, 4)).not.toContain("gym-machines");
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

test("lists only the exercises a kit supports", () => {
  const dumbbells = kitExercises("dumbbells", 13).map((e) => e.id);
  expect(dumbbells).toContain("incline");
  expect(dumbbells).not.toContain("leg-press");
  expect(kitExercises("gym", 4).map((e) => e.id)).not.toContain("leg-press");
  expect(kitExercises("gym", 13).map((e) => e.id)).toContain("leg-press");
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

test("the setup prompt asks the assistant to read the profile and send a proposal to review", () => {
  const { prompt } = assistantSetupCopy.conversation;
  expect(prompt).toStartWith("Help me set up my training in Fitness.");
  expect(prompt).toContain("Read my profile first.");
  expect(prompt).toContain("give me the link to review the plan in Fitness.");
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
  const gym = { ...profile, kit: "gym" as const };
  const ids = kitExercises("gym", 13).map(({ id }) => id);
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
  expect(builtPlan(week(maximumRoutineExercises), gym, tz, today).ok).toBe(
    true,
  );
  expect(builtPlan(week(maximumRoutineExercises + 1), gym, tz, today)).toEqual({
    ok: false,
    error: setupErrors.fullRoutine("Strength A"),
  });
});

test("resuming setup keeps the saved equipment and its kit", () => {
  const profileSaved = profileOnly(profile, tz, "2026-12-01");
  if (!profileSaved) throw new Error("profile");
  const saved: Settings = {
    ...profileSaved,
    experience: "new",
    availableEquipment: ["dumbbells", "flat-bench"],
  };
  const resumed = savedProfile(saved);
  expect(resumed.kit).toBe("dumbbells");
  expect(rankTemplates(resumed, 13)[0]?.kit).toBe("dumbbells");
  const plan = templatePlan(planTemplates[0]!, resumed, tz, today, saved);
  expect(plan?.availableEquipment).toEqual(["dumbbells", "flat-bench"]);
  // Templates and the builder offer only what that equipment supports.
  for (const template of rankTemplates(resumed, 13, saved))
    expect(
      templatePlan(template, resumed, tz, today, saved)?.routines.flatMap(
        (routine) => routine.exercises.map(({ id }) => id),
      ),
    ).not.toContain("incline");
  expect(rankTemplates(resumed, 13, saved).length).toBeGreaterThan(0);
  expect(
    kitExercises("dumbbells", 13, saved).map(({ id }) => id),
  ).not.toContain("incline");
  expect(kitExercises("dumbbells", 13).map(({ id }) => id)).toContain(
    "incline",
  );
  // Choosing the other kit uses that kit's equipment.
  const gym = templatePlan(
    planTemplates[0]!,
    { ...resumed, kit: "gym" },
    tz,
    today,
    saved,
  );
  expect(gym?.availableEquipment).toContain("barbell");
  expect(
    savedProfile({ ...saved, availableEquipment: ["dumbbells", "barbell"] })
      .kit,
  ).toBe("gym");
});
