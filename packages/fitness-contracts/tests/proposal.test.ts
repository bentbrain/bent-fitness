import { describe, expect, test } from "bun:test";
import {
  createWorkout,
  defaultSettings,
  maximumExtraSessions,
  plannedSession,
  regularSessionId,
  scheduledSessions,
  settingsSchema,
} from "../src/domain";
import type { Entity, RecordEntry, Settings } from "../src/domain";
import {
  planChanges,
  planningProfile,
  planProposalSchema,
  proposalAdditions,
  proposalPageNeeded,
  proposalRunSchedule,
  reviewPlan,
  storePlan,
  storedPlanSchema,
} from "../src/proposal";
import type { PlanProposal, StoredPlan } from "../src/proposal";
import type { StructuredRun } from "../src/running";
import { removeDaySession, saveExtraSession } from "../src/week";

const today = "2026-11-30";
const proposal: PlanProposal = {
  summary: "Two full-body sessions a week with dumbbells.",
  goal: "Get stronger",
  schedule: ["strength", "rest", "run", "rest", "strength", "rest", "rest"],
  dumbbellsKg: [5, 10, 15],
  routines: [
    {
      name: "Full body",
      exercises: [
        { id: "squat", sets: 3, min: 8, max: 10 },
        { id: "row", sets: 3, min: 10, max: 12, rest: 90 },
        { id: "plank", sets: 2, min: 30, max: 45 },
      ],
    },
  ],
};
let next = 0;
const ids = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;

function current(): Settings {
  return settingsSchema.parse({
    ...defaultSettings("2026-11-02", "UTC"),
    dayPlans: {
      "2026-11-27": { type: "rest", routine: null },
      "2026-11-30": { type: "rest", routine: null },
      "2026-12-02": { type: "run", routine: null },
    },
  });
}

test("a stored plan gives each routine its own id", () => {
  const plan = storePlan(proposal, ids);
  expect(storedPlanSchema.parse(plan)).toEqual(plan);
  expect(plan.routines?.map((r) => r.id)).toEqual([
    "00000000-0000-4000-8000-000000000001",
  ]);
  expect(() =>
    planProposalSchema.parse({ ...proposal, routines: [], extra: 1 }),
  ).toThrow();
});

test("reviewing a plan fills catalogue details and keeps the rest of the account", () => {
  const plan = storePlan(proposal, ids);
  const check = reviewPlan(current(), plan, today);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  const settings = check.settings;
  expect(settings.goal).toBe("Get stronger");
  expect(settings.schedule).toEqual(proposal.schedule ?? []);
  expect(settings.dumbbellsKg).toEqual([5, 10, 15]);
  expect(settings.routines).toEqual([
    {
      id: plan.routines?.[0]?.id ?? "",
      name: "Full body",
      exercises: [
        {
          id: "squat",
          name: "Goblet squat",
          mode: "reps",
          side: false,
          sets: 3,
          min: 8,
          max: 10,
          rest: 120,
        },
        {
          id: "row",
          name: "Supported one-arm row",
          mode: "reps",
          side: true,
          sets: 3,
          min: 10,
          max: 12,
          rest: 90,
        },
        {
          id: "plank",
          name: "Forearm plank",
          mode: "seconds",
          side: false,
          sets: 2,
          min: 30,
          max: 45,
          rest: 75,
        },
      ],
    },
  ]);
  // Dated plans from today on would override the new week; earlier ones stay.
  expect(settings.dayPlans).toEqual({
    "2026-11-27": { type: "rest", routine: null },
  });
  const before = current();
  expect(settings.startDate).toBe(before.startDate);
  expect(settings.introductionWeeks).toBe(before.introductionWeeks);
  expect(settings.calories).toBe(before.calories);
  expect(settings.timezone).toBe(before.timezone);
});

test("a plan keeps the goal and dumbbells it leaves out", () => {
  const rest = { ...proposal, goal: undefined, dumbbellsKg: undefined };
  const base = { ...current(), dumbbellsKg: [12.5] };
  const check = reviewPlan(base, storePlan(rest, ids), today);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  expect(check.settings.goal).toBe(base.goal);
  expect(check.settings.dumbbellsKg).toEqual([12.5]);
});

test("a plan with exercises outside the catalogue or uneven reps is refused", () => {
  const unknown = storePlan(
    {
      ...proposal,
      routines: [
        {
          name: "Gym",
          exercises: [{ id: "deadlift", sets: 3, min: 5, max: 5 }],
        },
      ],
    },
    ids,
  );
  expect(reviewPlan(current(), unknown, today)).toEqual({
    ok: false,
    errors: [
      {
        path: "routines.0.exercises.0.id",
        message: "Gym: deadlift is not in the exercise catalogue.",
      },
    ],
    warnings: [],
  });
  const fractional = storePlan(
    {
      ...proposal,
      routines: [
        {
          name: "Legs",
          exercises: [{ id: "squat", sets: 3, min: 8.5, max: 10 }],
        },
      ],
    },
    ids,
  );
  const check = reviewPlan(current(), fractional, today);
  expect(check.ok).toBe(false);
  expect(check.ok ? [] : check.errors.map((e) => e.message)).toEqual([
    "Legs: use whole numbers for the Goblet squat rep range.",
  ]);
});

test("a plan's profile is checked with it", () => {
  const plan = storePlan(
    {
      ...proposal,
      profile: { availableEquipment: ["dumbbells"], sessionMinutes: 20 },
    },
    ids,
  );
  const check = reviewPlan(current(), plan, today);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  expect(check.settings.availableEquipment).toEqual(["dumbbells"]);
  expect(check.warnings.map((w) => w.message)).toEqual([
    "Full body: Supported one-arm row needs flat bench, which the equipment list does not include.",
  ]);
});

test("earlier dated routines the owner changed don't block a plan", () => {
  const base = current();
  const routine = base.routines[0];
  if (!routine) throw new Error("Expected a routine.");
  const edited = {
    ...routine,
    exercises: routine.exercises.map((e) =>
      e.id === "squat" ? { ...e, side: true } : e,
    ),
  };
  const withHistory = settingsSchema.parse({
    ...base,
    dayPlans: {
      ...base.dayPlans,
      "2026-11-25": { type: "strength", routine: edited },
    },
  });
  const check = reviewPlan(withHistory, storePlan(proposal, ids), today);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  expect(check.settings.dayPlans?.["2026-11-25"]?.routine).toEqual(edited);
});

test("plan changes list each other setting a plan changes, compared as stored", () => {
  const base = { ...current(), dumbbellsKg: [8, 10] };
  const same = storePlan(
    { ...proposal, goal: base.goal, dumbbellsKg: [8, 10] },
    ids,
  );
  expect(planChanges(base, same)).toEqual([]);
  const cleared = storePlan({ ...proposal, dumbbellsKg: [] }, ids);
  expect(planChanges(base, cleared)).toEqual([
    { label: "Goal", from: base.goal, to: "Get stronger" },
    { label: "Dumbbells", from: "8, 10 kg", to: "None" },
  ]);
  // A change that rounds to the same label shows more decimals.
  const nudged = storePlan(
    { ...proposal, goal: base.goal, dumbbellsKg: [8.004, 10] },
    ids,
  );
  expect(planChanges(base, nudged)).toEqual([
    { label: "Dumbbells", from: "8, 10 kg", to: "8.004, 10 kg" },
  ]);
  const profiled = storePlan(
    {
      ...proposal,
      goal: base.goal,
      profile: {
        experience: "returning",
        sessionMinutes: 45,
        daysPerWeek: 4,
        availableEquipment: ["dumbbells", "flat-bench"],
        incrementsKg: { barbell: 2.5 },
      },
    },
    ids,
  );
  expect(
    planChanges(
      { ...base, dumbbellsKg: [5, 10, 15], daysPerWeek: 1 },
      profiled,
    ),
  ).toEqual([
    { label: "Experience", from: "Not set", to: "Returning to training" },
    { label: "Session length", from: "Not set", to: "45 min" },
    { label: "Days a week", from: "1 day", to: "4 days" },
    { label: "Equipment", from: "Not set", to: "Dumbbells, Flat bench" },
    {
      label: "Weight steps",
      from: "barbell default (2.5 kg), machine default (5 kg), cable default (2.5 kg)",
      to: "barbell 2.5 kg, machine default (5 kg), cable default (2.5 kg)",
    },
  ]);
});

test("each changed weight stays visible however it rounds", () => {
  const base = { ...current(), dumbbellsKg: [8, 10] };
  const plan = (dumbbellsKg: number[]) =>
    storePlan({ ...proposal, goal: base.goal, dumbbellsKg }, ids);
  // Another weight changing too doesn't hide the one that rounds the same.
  expect(planChanges(base, plan([8.004, 12]))).toEqual([
    { label: "Dumbbells", from: "8, 10 kg", to: "8.004, 12 kg" },
  ]);
  expect(planChanges(base, plan([8.00000001, 10]))).toEqual([
    { label: "Dumbbells", from: "8, 10 kg", to: "8.00000001, 10 kg" },
  ]);
  // A cleared step shows the default progression then uses.
  const steps = storePlan(
    {
      ...proposal,
      goal: base.goal,
      dumbbellsKg: [8, 10],
      profile: { incrementsKg: { barbell: 1 } },
    },
    ids,
  );
  expect(planChanges({ ...base, incrementsKg: { machine: 1 } }, steps)).toEqual(
    [
      {
        label: "Weight steps",
        from: "barbell default (2.5 kg), machine 1 kg, cable default (2.5 kg)",
        to: "barbell 1 kg, machine default (5 kg), cable default (2.5 kg)",
      },
    ],
  );
});

test("distinct weights never share a label", () => {
  const base = { ...current(), dumbbellsKg: [8, 8.004] };
  const plan = (dumbbellsKg: number[], incrementsKg?: { barbell: number }) =>
    storePlan(
      {
        ...proposal,
        goal: base.goal,
        dumbbellsKg,
        ...(incrementsKg ? { profile: { incrementsKg } } : {}),
      },
      ids,
    );
  // A weight both lists share can't hide one that is removed.
  expect(planChanges(base, plan([8.004, 8.004]))).toEqual([
    { label: "Dumbbells", from: "8, 8.004 kg", to: "8.004, 8.004 kg" },
  ]);
  expect(
    planChanges(
      { ...base, incrementsKg: { barbell: 2.5 } },
      plan(base.dumbbellsKg, { barbell: 2.500000000000001 }),
    )[0]?.to,
  ).toStartWith("barbell 2.500000000000001 kg");
  // In lb, weights that round alike show their full pound value.
  const pounds = { ...base, units: "lb" as const, dumbbellsKg: [8] };
  expect(planChanges(pounds, plan([8.000000000000002]))[0]).toMatchObject({
    from: "17.6369809744 lb",
    to: "17.636980974400004 lb",
  });
  // Weights whose pound values match exactly show their stored kg too.
  expect(
    planChanges(
      { ...pounds, dumbbellsKg: [7.5] },
      plan([7.500000000000001]),
    )[0],
  ).toMatchObject({
    from: "16.5346696635 (7.5 kg) lb",
    to: "16.5346696635 (7.500000000000001 kg) lb",
  });
  // Every weight step that stays the same shows no change.
  expect(planChanges({ ...base }, plan(base.dumbbellsKg, undefined))).toEqual(
    [],
  );
  const empty = storePlan(
    {
      ...proposal,
      goal: base.goal,
      dumbbellsKg: base.dumbbellsKg,
      profile: { incrementsKg: {} },
    },
    ids,
  );
  expect(planChanges(base, empty)).toEqual([]);
});

test("the planning profile lists the fields settings hold", () => {
  const base = current();
  expect(planningProfile(base)).toEqual([]);
  expect(
    planningProfile({
      ...base,
      experience: "returning",
      sessionMinutes: 45,
      daysPerWeek: 3,
      limitations: "",
      availableEquipment: ["dumbbells", "flat-bench"],
      kettlebellsKg: [8, 12],
      incrementsKg: { machine: 1 },
    }),
  ).toEqual([
    { label: "Experience", value: "Returning to training" },
    { label: "Session length", value: "45 min" },
    { label: "Days a week", value: "3 days" },
    { label: "Injuries and limits", value: "None" },
    { label: "Equipment", value: "Dumbbells, Flat bench" },
    { label: "Kettlebells", value: "8, 12 kg" },
    {
      label: "Weight steps",
      value: "barbell default (2.5 kg), machine 1 kg, cable default (2.5 kg)",
    },
  ]);
});

test("a new repeating week keeps the regular session on dates with added sessions", () => {
  const base = defaultSettings("2026-11-02", "UTC");
  const routine = base.routines[0];
  if (!routine) throw Error("Expected a routine");
  // Thursday is a rest day in the repeating week, Friday a strength day.
  const full = "2026-12-03";
  const edited = "2026-12-04";
  const runs = (count: number) =>
    Array.from({ length: count }, () => ({
      id: crypto.randomUUID(),
      type: "run" as const,
    }));
  const withExtras: Settings = {
    ...base,
    extraSessions: {
      [full]: runs(maximumExtraSessions),
      [edited]: runs(1),
    },
  };
  // The eighth session on a full date goes in the regular slot.
  const eighth = saveExtraSession(withExtras, full, today, [], {
    add: { id: crypto.randomUUID(), type: "strength", routine },
  });
  if ("error" in eighth) throw Error(eighth.error);
  // Edit sessions removes Friday's regular session, leaving the added run.
  const regular = plannedSession(eighth.settings, edited, regularSessionId);
  if (!regular) throw Error("Expected a regular session");
  const removed = removeDaySession(eighth.settings, edited, today, [], {
    id: regularSessionId,
    plan: regular,
  });
  if ("error" in removed) throw Error(removed.error);
  const settings = removed.settings;
  const before = [full, edited].map((date) =>
    scheduledSessions(settings, date),
  );

  const check = reviewPlan(settings, storePlan(proposal, ids), today);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  expect(check.settings.dayPlans?.[full]).toEqual(settings.dayPlans?.[full]);
  expect(check.settings.dayPlans?.[edited]).toEqual({
    type: "rest",
    routine: null,
  });
  expect(
    [full, edited].map((date) => scheduledSessions(check.settings, date)),
  ).toEqual(before);
});

test("a new repeating week keeps a dated plan a corrected workout moved onto", () => {
  const base = defaultSettings("2026-11-02", "UTC");
  const routine = base.routines[0];
  if (!routine) throw Error("Expected a routine");
  // Thursday is a rest day in the repeating week.
  const thursday = "2026-12-03";
  const settings: Settings = {
    ...base,
    dayPlans: { [thursday]: { type: "strength", routine } },
  };
  const workout = {
    ...createWorkout(settings, routine, "2026-11-29", false, []),
    finishedAt: "2026-11-29T09:00:00.000Z",
  };
  const entry = (data: Entity, id: string): RecordEntry => ({
    id,
    revision: 1,
    data,
    updatedAt: "2026-11-30T08:00:00.000Z",
  });
  const records = [
    entry(workout, "00000000-0000-4000-8000-000000000901"),
    entry(
      {
        kind: "workoutCorrection",
        workoutId: "00000000-0000-4000-8000-000000000901",
        replacement: { ...workout, date: thursday },
        reason: "Wrong day",
      },
      "00000000-0000-4000-8000-000000000902",
    ),
  ];
  const check = reviewPlan(settings, storePlan(proposal, ids), today, records);
  if (!check.ok) throw new Error(JSON.stringify(check.errors));
  expect(check.settings.dayPlans?.[thursday]).toEqual(
    settings.dayPlans?.[thursday],
  );
  const run = {
    name: "Easy",
    steps: [{ name: "Easy", metric: "time" as const, target: 1200 }],
  };
  const dated = reviewPlan(
    settings,
    storePlan(
      { summary: "A run on Thursday.", datedRuns: { [thursday]: run } },
      ids,
    ),
    today,
    records,
  );
  expect(dated.ok).toBe(false);
});

test("a first plan starts the day it's accepted and must contain a plan", () => {
  const planless = settingsSchema.parse({
    ...defaultSettings("2026-11-02", "UTC"),
    schedule: Array(7).fill("rest"),
    routines: [],
  });
  const first = reviewPlan(planless, storePlan(proposal, ids), today);
  expect(first.ok).toBe(true);
  if (first.ok) expect(first.settings.startDate).toBe(today);
  // An account with a plan keeps its start date.
  const edit = reviewPlan(current(), storePlan(proposal, ids), today);
  if (edit.ok) expect(edit.settings.startDate).toBe("2026-11-02");
  // A first plan needs routines and a repeating week with a training day.
  const noPlan =
    "This account has no plan yet. Propose a repeating week with at least one training day, and its routines.";
  const empty: [PlanProposal, string][] = [
    [{ summary: "Run draft", weeklyRuns: {} }, noPlan],
    [{ ...proposal, schedule: Array(7).fill("rest") }, noPlan],
    [
      {
        summary: "One run",
        routines: proposal.routines,
        datedRuns: {
          "2026-12-02": {
            name: "Easy",
            steps: [{ name: "Easy", metric: "time", target: 1200 }],
          },
        },
      },
      noPlan,
    ],
    [
      {
        summary: "Runs only",
        weeklyRuns: {
          Monday: {
            name: "Easy",
            steps: [{ name: "Easy", metric: "time", target: 1200 }],
          },
        },
      },
      "Add a routine to plan sessions.",
    ],
  ];
  for (const [plan, message] of empty) {
    const check = reviewPlan(planless, storePlan(plan, ids), today);
    expect(check.ok).toBe(false);
    if (!check.ok)
      expect(check.errors.map(({ message }) => message)).toContain(message);
  }
});

describe("changes to added sessions", () => {
  const tuesday = "2026-12-01";
  const easyId = "00000000-0000-4000-8000-000000000501";
  const strengthId = "00000000-0000-4000-8000-000000000502";
  const pace = { fast: 330, slow: 390 };
  const easy: StructuredRun = {
    name: "Easy 8 km",
    steps: [{ name: "Easy", metric: "distance", target: 8000, pace }],
  };
  const cooldown: StructuredRun = {
    name: "Easy with strides",
    steps: [
      { name: "Easy", metric: "distance", target: 6000, pace },
      { name: "Strides", metric: "time", target: 120 },
      { name: "Cooldown", metric: "distance", target: 2000, pace },
    ],
  };
  function withAdded(): Settings {
    const base = defaultSettings("2026-11-02", "UTC");
    const routine = base.routines[0];
    if (!routine) throw Error("Expected a routine");
    return settingsSchema.parse({
      ...base,
      extraSessions: {
        [tuesday]: [
          { id: easyId, type: "run", run: easy },
          { id: strengthId, type: "strength", routine },
        ],
      },
    });
  }
  const changes = (
    sessionChanges: NonNullable<PlanProposal["sessionChanges"]>,
  ) => storePlan({ summary: "Today's run.", sessionChanges }, ids);

  test("removing an added run and adding the new one leaves one run", () => {
    const settings = withAdded();
    const plan = storePlan(
      {
        summary: "Today's run.",
        sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        additionalSessions: { [tuesday]: [{ type: "run", run: cooldown }] },
      },
      ids,
    );
    const check = reviewPlan(settings, plan, today);
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    // Tuesday's regular session is the repeating week's easy run.
    const runs = scheduledSessions(check.settings, tuesday).filter(
      ({ type, id }) => type === "run" && id !== undefined,
    );
    expect(runs.map(({ run }) => run)).toEqual([cooldown]);
    expect(runs[0]?.id).not.toBe(easyId);
    expect(planChanges(settings, plan, check.settings)).toContainEqual({
      label: "Easy 8 km on Tue 1 Dec",
      from: "Easy 8 km · 8 km total · Easy 8 km · 5:30–6:30 /km",
      to: "Removed",
    });
    expect(proposalPageNeeded(plan)).toBe(3);
  });

  test("a swap or addition before the start date lists only that date's sessions alongside it", () => {
    // The plan starts the Monday after Tuesday, so Tuesday has no repeating
    // session, as Week shows it.
    const settings = settingsSchema.parse({
      ...withAdded(),
      startDate: "2026-12-07",
    });
    const routineName = settings.routines[0]?.name;
    const swap = storePlan(
      {
        summary: "Swap Tuesday's run.",
        sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        additionalSessions: { [tuesday]: [{ type: "run", run: cooldown }] },
      },
      ids,
    );
    const addition = storePlan(
      {
        summary: "Add a run on Tuesday.",
        additionalSessions: { [tuesday]: [{ type: "run", run: cooldown }] },
      },
      ids,
    );
    for (const [plan, alongside] of [
      [swap, [routineName]],
      [addition, [easy.name, routineName]],
    ] as const) {
      const check = reviewPlan(settings, plan, today);
      if (!check.ok) throw new Error(JSON.stringify(check.errors));
      expect(
        proposalAdditions(check.settings, plan).map(
          ({ alongsideLabels }) => alongsideLabels,
        ),
      ).toEqual([[...alongside]]);
      expect(
        proposalRunSchedule(settings, plan, today, check.settings)
          .weeks.flatMap((week) => week.runs)
          .filter(({ additional }) => additional)
          .map(({ alongsideLabels }) => alongsideLabels),
      ).toEqual([[...alongside]]);
    }
  });

  const trackSteps: StructuredRun["steps"] = [
    { name: "Fast", metric: "distance", target: 400 },
    { name: "Jog", metric: "time", target: 90 },
    { name: "Fast", metric: "distance", target: 400 },
  ];
  const trackRepeats: NonNullable<StructuredRun["repeats"]> = [
    { first: 0, length: 2, count: 2, skipLast: true },
  ];
  /** Tuesday's only added session is a track run that repeats its steps. */
  function withTrack(): Settings {
    return settingsSchema.parse({
      ...withAdded(),
      extraSessions: {
        [tuesday]: [
          {
            id: easyId,
            type: "run",
            run: { name: "Track", steps: trackSteps, repeats: trackRepeats },
          },
        ],
      },
    });
  }
  /** Tuesday's added runs as the review page shows them. */
  const shownTuesdayRuns = (
    settings: Settings,
    plan: StoredPlan,
    accepted: Settings,
  ) =>
    proposalRunSchedule(settings, plan, today, accepted)
      .weeks.flatMap((week) => week.runs)
      .filter(({ date, additional }) => date === tuesday && additional)
      .map(({ run }) => run);

  test("a renamed copy of a removed run saves and previews the repeats it carries", () => {
    const settings = withTrack();
    const renamed = {
      name: "Track 400s",
      steps: trackSteps,
      repeats: trackRepeats,
    };
    const plan = storePlan(
      {
        summary: "Rename the track session.",
        sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        additionalSessions: { [tuesday]: [{ type: "run", run: renamed }] },
      },
      ids,
    );
    const check = reviewPlan(settings, plan, today);
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    expect(check.settings.extraSessions?.[tuesday]).toEqual([
      { id: expect.any(String), type: "run", run: renamed },
    ]);
    // The review page shows the run as it will be saved.
    expect(shownTuesdayRuns(settings, plan, check.settings)).toEqual([renamed]);
  });

  test("a swap with the same steps and no repeats saves and previews the run without them", () => {
    const settings = withTrack();
    const unrepeated = { name: "Track", steps: trackSteps };
    const plan = storePlan(
      {
        summary: "Swap the track session.",
        sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        additionalSessions: { [tuesday]: [{ type: "run", run: unrepeated }] },
      },
      ids,
    );
    const check = reviewPlan(settings, plan, today);
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    // Fitness saves the run as proposed, without the removed run's repeats.
    expect(check.settings.extraSessions?.[tuesday]).toStrictEqual([
      { id: expect.any(String), type: "run", run: unrepeated },
    ]);
    expect(shownTuesdayRuns(settings, plan, check.settings)).toStrictEqual([
      unrepeated,
    ]);
  });

  test("a stale swap's preview leaves out the run it removes", () => {
    const settings = withAdded();
    const missing = "00000000-0000-4000-8000-000000000599";
    const plan = storePlan(
      {
        summary: "Swap two runs.",
        sessionChanges: {
          [tuesday]: [{ id: easyId, remove: true }],
          "2026-12-02": [{ id: missing, remove: true }],
        },
        additionalSessions: { [tuesday]: [{ type: "run", run: cooldown }] },
      },
      ids,
    );
    // The Wednesday session was removed before the review, so the proposal no
    // longer passes, and the preview falls back to the current plan.
    expect(reviewPlan(settings, plan, today).ok).toBe(false);
    const tuesdayRuns = proposalRunSchedule(settings, plan, today)
      .weeks.flatMap((week) => week.runs)
      .filter(({ date, additional }) => date === tuesday && additional);
    expect(tuesdayRuns.map(({ run }) => run)).toEqual([cooldown]);
  });

  test("removals of same-name sessions are numbered as the week numbers them", () => {
    const base = withAdded();
    const twin = "00000000-0000-4000-8000-000000000503";
    const settings = settingsSchema.parse({
      ...base,
      extraSessions: {
        [tuesday]: [
          ...(base.extraSessions?.[tuesday] ?? []),
          { id: twin, type: "run", run: easy },
        ],
      },
    });
    const plan = changes({ [tuesday]: [{ id: twin, remove: true }] });
    const labels = planChanges(settings, plan).map(({ label }) => label);
    expect(labels).toEqual(["Easy 8 km (2 of 2) on Tue 1 Dec"]);
  });

  test("removing every added session clears the date", () => {
    const settings = withAdded();
    const plan = changes({
      [tuesday]: [
        { id: easyId, remove: true },
        { id: strengthId, remove: true },
      ],
    });
    const check = reviewPlan(settings, plan, today);
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    expect(check.settings.extraSessions?.[tuesday]).toBeUndefined();
    expect(planChanges(settings, plan, check.settings)).toContainEqual({
      label: "Easy 8 km on Tue 1 Dec",
      from: "Easy 8 km · 8 km total · Easy 8 km · 5:30–6:30 /km",
      to: "Removed",
    });
  });

  test("a removal frees its place for an addition on a full date", () => {
    const base = withAdded();
    const others = Array.from(
      { length: maximumExtraSessions - 2 },
      (_, index) => ({
        id: `00000000-0000-4000-8000-0000000006${String(index).padStart(2, "0")}`,
        type: "run" as const,
        run: easy,
      }),
    );
    const settings = settingsSchema.parse({
      ...base,
      extraSessions: {
        [tuesday]: [...(base.extraSessions?.[tuesday] ?? []), ...others],
      },
    });
    const plan = storePlan(
      {
        summary: "Swap a run.",
        sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        additionalSessions: {
          [tuesday]: [{ type: "run", run: cooldown }],
        },
      },
      ids,
    );
    const check = reviewPlan(settings, plan, today);
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    expect(check.settings.extraSessions?.[tuesday]).toHaveLength(
      maximumExtraSessions,
    );
  });

  test("sessionChanges names at least one date", () => {
    expect(
      planProposalSchema.safeParse({ summary: "Nothing.", sessionChanges: {} })
        .success,
    ).toBe(false);
  });

  test("a change names an added session that can still change", () => {
    const settings = withAdded();
    const unknown = "00000000-0000-4000-8000-000000000599";
    const refused = reviewPlan(
      settings,
      changes({
        [tuesday]: [
          { id: unknown, remove: true },
          { id: regularSessionId, remove: true },
        ],
        "2026-11-27": [{ id: easyId, remove: true }],
      }),
      today,
    );
    expect(refused.ok).toBe(false);
    expect(refused.ok ? [] : refused.errors.map(({ path }) => path)).toEqual([
      "sessionChanges.2026-12-01.0.id",
      "sessionChanges.2026-12-01.1.id",
      "sessionChanges.2026-11-27",
    ]);
    const recorded: RecordEntry[] = [
      {
        id: "00000000-0000-4000-8000-000000000598",
        revision: 1,
        updatedAt: "2026-11-30T00:00:00.000Z",
        data: {
          kind: "run",
          date: tuesday,
          minutes: 50,
          distanceKm: 8,
          notes: "",
          planSessionId: easyId,
        },
      },
    ];
    const plan = changes({ [tuesday]: [{ id: easyId, remove: true }] });
    const locked = reviewPlan(settings, plan, today, recorded);
    expect(locked.ok ? [] : locked.errors).toEqual([
      {
        path: "sessionChanges.2026-12-01.0",
        message:
          "Easy 8 km on Tue 1 Dec has a started or recorded result, so it stays.",
      },
    ]);
    // A planning-only connection can't read activity; acceptance checks it.
    expect(
      reviewPlan(settings, plan, today, recorded, { checkActivity: false }).ok,
    ).toBe(true);
  });

  test("a dated run on a date with an added run warns that both stay", () => {
    const settings = withAdded();
    const check = reviewPlan(
      settings,
      storePlan(
        { summary: "Today's run.", datedRuns: { [tuesday]: cooldown } },
        ids,
      ),
      today,
    );
    if (!check.ok) throw new Error(JSON.stringify(check.errors));
    expect(check.warnings).toContainEqual({
      path: `datedRuns.${tuesday}`,
      message: "Tue 1 Dec will have 2 runs: Easy with strides, Easy 8 km.",
    });
    // Removing the added run in the same proposal leaves one.
    const single = reviewPlan(
      settings,
      storePlan(
        {
          summary: "Today's run.",
          datedRuns: { [tuesday]: cooldown },
          sessionChanges: { [tuesday]: [{ id: easyId, remove: true }] },
        },
        ids,
      ),
      today,
    );
    if (!single.ok) throw new Error(JSON.stringify(single.errors));
    expect(single.warnings.map(({ path }) => path)).not.toContain(
      `datedRuns.${tuesday}`,
    );
  });
});
