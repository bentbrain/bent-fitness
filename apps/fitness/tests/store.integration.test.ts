import { applySchema } from "./apply-schema";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { database, Pool, setDatabaseForTests } from "../src/server/db";
import {
  loadRecords,
  loadServedWithVersion,
  loadServed,
  saveHealthPage,
  saveRecord,
  servedVersion,
} from "../src/server/store";
import { appContract } from "@bent/fitness-contracts";
import { raiseStored } from "../scripts/contract-raise";
import { isolatedSchema } from "./isolated-schema";
import {
  addDays,
  createWorkout,
  defaultSettings,
  localDate,
  maximumExtraSessions,
  mondayOf,
  plannedSession,
  regularSessionId,
  reorganiseDays,
  routinesOn,
  scheduledFromStart,
  settingsId,
  unplannedWorkoutSessionId,
} from "@bent/fitness-contracts/domain";
import {
  removeDaySession,
  resetWeek,
  saveExtraSession,
} from "@bent/fitness-contracts/week";
import type {
  Mutation,
  Settings,
  Workout,
} from "@bent/fitness-contracts/domain";
const configured = Boolean(process.env.FITNESS_TEST_DATABASE_URL);
if (process.env.CI && !configured)
  throw new Error("FITNESS_TEST_DATABASE_URL is required in CI.");
if (configured)
  process.env.DATABASE_URL = process.env.FITNESS_TEST_DATABASE_URL;
beforeAll(async () => {
  if (configured) {
    const sql = database();
    await applySchema(sql);
  }
});
const ownerA = "integration:" + crypto.randomUUID(),
  ownerB = "integration:" + crypto.randomUUID(),
  ownerC = "integration:" + crypto.randomUUID(),
  ownerD = "integration:" + crypto.randomUUID(),
  ownerE = "integration:" + crypto.randomUUID(),
  ownerF = "integration:" + crypto.randomUUID(),
  ownerG = "integration:" + crypto.randomUUID();

test.skipIf(!configured)(
  "serialises changes to a planned session with the result it is linked to",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_linked_saves", { database: true });
    await isolated.create();
    try {
      await applySchema(database());
      await raiseStored(new Pool(isolated.pool(), isolated.schema), 7, null);
      const date = localDate("UTC");
      const settings = defaultSettings(date, "UTC");
      const routine = settings.routines[0];
      if (!routine) throw Error("Expected a routine");
      const planSessionId = crypto.randomUUID();
      const runSessionId = crypto.randomUUID();
      function save(
        owner: string,
        data: Mutation["data"],
        id = crypto.randomUUID(),
        revision = 0,
      ) {
        return saveRecord(owner, {
          operationId: crypto.randomUUID(),
          id,
          revision,
          data,
        });
      }
      const planned = {
        ...settings,
        extraSessions: {
          [date]: [
            { id: planSessionId, type: "strength" as const, routine },
            { id: runSessionId, type: "run" as const },
          ],
        },
      };
      await save(ownerA, planned, settingsId);
      const draft = createWorkout(
        settings,
        routine,
        date,
        false,
        [],
        planSessionId,
      );
      const race = await Promise.all([
        save(ownerA, draft),
        save(ownerA, settings, settingsId, 1),
      ]);
      // Either the workout starts first and the sessions stay, or the
      // sessions go first and the workout is kept as unplanned.
      const live = await loadRecords(ownerA);
      const stored = live.find(({ id }) => id === settingsId)?.data;
      if (stored?.kind !== "settings") throw Error("Missing settings");
      const started = live.find(({ data }) => data.kind === "workout")?.data;
      if (race[1]?.status === "saved") {
        expect(race[0]?.status).toBe("saved");
        expect(stored.extraSessions).toBeUndefined();
        expect(started).toMatchObject({
          planSessionId: unplannedWorkoutSessionId,
        });
      } else {
        expect(race[0]?.status).toBe("saved");
        expect(stored.extraSessions?.[date]).toHaveLength(2);
        expect(started).toMatchObject({ planSessionId });
      }

      await save(ownerB, planned, settingsId);
      const run = {
        kind: "run" as const,
        date,
        minutes: 25,
        distanceKm: 5,
        notes: "",
        planSessionId: runSessionId,
      };
      const duplicate = await Promise.all([
        save(ownerB, run),
        save(ownerB, run),
      ]);
      expect(duplicate.map(({ status }) => status).sort()).toEqual([
        "conflict",
        "saved",
      ]);
      expect(
        (await loadRecords(ownerB)).filter(({ data }) => data.kind === "run"),
      ).toHaveLength(1);

      const completed = {
        ...draft,
        finishedAt: new Date().toISOString(),
        exercises: draft.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => ({ ...set, skipped: true })),
        })),
      };
      const workoutId = crypto.randomUUID();
      const correctionId = crypto.randomUUID();
      await save(ownerB, completed, workoutId);
      await save(
        ownerB,
        {
          kind: "workoutCorrection",
          workoutId,
          replacement: null,
          reason: "Removed from History.",
        },
        correctionId,
      );
      await save(ownerB, completed);
      await expect(save(ownerB, null, correctionId, 1)).rejects.toThrow(
        "already has a result",
      );
      const repeat = { ...completed, planSessionId: unplannedWorkoutSessionId };
      expect((await save(ownerB, repeat)).status).toBe("saved");
      expect((await save(ownerB, repeat)).status).toBe("saved");

      const sameDay: Settings = {
        ...planned,
        dayPlans: { [date]: { type: "strength", routine } },
        extraSessions: {
          [date]: [
            ...planned.extraSessions[date]!,
            ...Array.from({ length: maximumExtraSessions - 2 }, () => ({
              id: crypto.randomUUID(),
              type: "run" as const,
            })),
          ],
        },
      };
      const plan = plannedSession(sameDay, date, regularSessionId);
      if (!plan) throw Error("Expected a regular plan");
      const removed = removeDaySession(sameDay, date, date, [], {
        id: regularSessionId,
        plan,
      });
      if ("error" in removed) throw Error(removed.error);

      await save(ownerC, sameDay, settingsId);
      await save(ownerC, { ...run, planSessionId: runSessionId });
      expect((await save(ownerC, removed.settings, settingsId, 1)).status).toBe(
        "saved",
      );
      // A workout started offline for the removed session reaches Fitness
      // as its start, its sets and its finish. Each save keeps it, as
      // unplanned.
      const queuedId = crypto.randomUUID();
      const queuedStart = { ...draft, planSessionId: regularSessionId };
      const queuedSets = {
        ...queuedStart,
        exercises: queuedStart.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => ({ ...set, skipped: true })),
        })),
      };
      expect(await save(ownerC, queuedStart, queuedId)).toMatchObject({
        status: "saved",
        record: { data: { planSessionId: unplannedWorkoutSessionId } },
      });
      // Another device resets the week, which brings the session back.
      // The workout's queued changes still name it, and it stays unplanned.
      expect(await save(ownerC, sameDay, settingsId, 2)).toMatchObject({
        status: "saved",
      });
      expect(await save(ownerC, queuedSets, queuedId, 1)).toMatchObject({
        status: "saved",
        record: { data: { planSessionId: unplannedWorkoutSessionId } },
      });
      expect(
        await save(
          ownerC,
          { ...queuedSets, finishedAt: new Date().toISOString() },
          queuedId,
          2,
        ),
      ).toMatchObject({
        status: "saved",
        record: {
          revision: 3,
          data: { planSessionId: unplannedWorkoutSessionId },
        },
      });
      expect((await save(ownerC, removed.settings, settingsId, 3)).status).toBe(
        "saved",
      );
      // A finished result for the removed session stays, as unplanned.
      const finishedId = crypto.randomUUID();
      expect(
        await save(
          ownerC,
          { ...completed, planSessionId: regularSessionId },
          finishedId,
        ),
      ).toMatchObject({ status: "saved" });
      const runId = crypto.randomUUID();
      const gone = crypto.randomUUID();
      expect(
        await save(ownerC, { ...run, planSessionId: gone }, runId),
      ).toMatchObject({ status: "saved" });
      const kept = await loadRecords(ownerC);
      expect(kept.find(({ id }) => id === finishedId)?.data).toMatchObject({
        planSessionId: unplannedWorkoutSessionId,
      });
      const keptRun = kept.find(({ id }) => id === runId)?.data;
      expect(keptRun).toMatchObject({ kind: "run", unplanned: true });
      expect(keptRun).not.toHaveProperty("planSessionId");
      // From records contract 14 it no longer keeps the planned run it was
      // saved for.
      await raiseStored(new Pool(isolated.pool(), isolated.schema), 14, null);
      const namedRunId = crypto.randomUUID();
      expect(
        await save(
          ownerC,
          {
            ...run,
            planSessionId: crypto.randomUUID(),
            planned: { name: "Tempo 20 min", structured: true },
          },
          namedRunId,
        ),
      ).toMatchObject({ status: "saved" });
      const keptNamed = (await loadRecords(ownerC)).find(
        ({ id }) => id === namedRunId,
      )?.data;
      expect(keptNamed).toMatchObject({ kind: "run", unplanned: true });
      expect(keptNamed).not.toHaveProperty("planned");
      // A run keeps a planned run only while it's linked to a session, and
      // an edit that keeps its date and link keeps what it kept.
      const linkedRun = (await loadRecords(ownerB)).find(
        ({ data }) => data.kind === "run",
      );
      if (linkedRun?.data.kind !== "run") throw Error("Expected a run");
      expect(
        await saveRecord(ownerB, {
          operationId: crypto.randomUUID(),
          id: linkedRun.id,
          revision: linkedRun.revision,
          data: {
            ...linkedRun.data,
            notes: "Windy",
            planned: { name: "Long run", structured: false },
          },
        }),
      ).toMatchObject({ status: "saved" });
      const edited = (await loadRecords(ownerB)).find(
        ({ id }) => id === linkedRun.id,
      )?.data;
      expect(edited).toMatchObject({ kind: "run", notes: "Windy" });
      expect(edited).not.toHaveProperty("planned");
      const looseId = crypto.randomUUID();
      expect(
        await save(
          ownerB,
          {
            ...run,
            date: addDays(date, -1),
            planSessionId: undefined,
            planned: { name: "Long run", structured: false },
          },
          looseId,
        ),
      ).toMatchObject({ status: "saved" });
      expect(
        (await loadRecords(ownerB)).find(({ id }) => id === looseId)?.data,
      ).not.toHaveProperty("planned");
      const refilled = saveExtraSession(
        removed.settings,
        date,
        date,
        await loadRecords(ownerC),
        { add: { id: crypto.randomUUID(), type: "run" } },
      );
      if ("error" in refilled) throw Error(refilled.error);
      expect(
        await save(ownerC, refilled.settings, settingsId, 4),
      ).toMatchObject({
        status: "saved",
      });

      // Another device can't change the steps of a run that has a result.
      const resteppedRun = {
        ...planned,
        extraSessions: {
          [date]: [
            planned.extraSessions[date]![0]!,
            {
              id: runSessionId,
              type: "run" as const,
              run: {
                name: "Tempo",
                steps: [
                  { name: "Tempo", metric: "distance" as const, target: 3000 },
                ],
              },
            },
          ],
        },
      };
      expect(await save(ownerB, resteppedRun, settingsId, 1)).toMatchObject({
        status: "conflict",
        reason: "week_activity",
      });

      await save(ownerD, sameDay, settingsId);
      await save(ownerD, { ...draft, planSessionId: regularSessionId });
      expect(await save(ownerD, removed.settings, settingsId, 1)).toMatchObject(
        {
          status: "conflict",
          current: { id: settingsId, revision: 1 },
          reason: "week_activity",
        },
      );
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);
test.skipIf(!configured)(
  "a queued correction follows its workout once Fitness keeps it as unplanned",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_unplanned_correction", {
      database: true,
    });
    await isolated.create();
    try {
      await applySchema(database());
      await raiseStored(new Pool(isolated.pool(), isolated.schema), 7, null);
      const date = localDate("UTC");
      const settings = defaultSettings(date, "UTC");
      const routine = settings.routines[0];
      if (!routine) throw Error("Expected a routine");
      const sessionId = crypto.randomUUID();
      function save(data: Mutation["data"], id = crypto.randomUUID()) {
        return saveRecord(ownerF, {
          operationId: crypto.randomUUID(),
          id,
          revision: 0,
          data,
        });
      }
      await saveRecord(ownerF, {
        operationId: crypto.randomUUID(),
        id: settingsId,
        revision: 0,
        data: settings,
      });
      // The iPhone finished a workout for an added session that another
      // device removed before the workout synced. The plan no longer has it.
      const draft = createWorkout(
        settings,
        routine,
        date,
        false,
        [],
        sessionId,
      );
      const completed: Workout = {
        ...draft,
        finishedAt: new Date().toISOString(),
        exercises: draft.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => ({ ...set, skipped: true })),
        })),
      };
      const workoutId = crypto.randomUUID();
      const stored = await save(completed, workoutId);
      if (stored.status !== "saved") throw Error("Expected the workout");
      expect(stored.record?.data).toMatchObject({
        planSessionId: unplannedWorkoutSessionId,
      });
      // A correction queued against the workout as the iPhone showed it.
      const corrected = await save({
        kind: "workoutCorrection",
        workoutId,
        replacement: { ...completed, notes: "Felt strong." },
        reason: "Edited in History.",
      });
      if (corrected.status !== "saved") throw Error("Expected the correction");
      expect(corrected.record?.data).toMatchObject({
        replacement: {
          notes: "Felt strong.",
          planSessionId: unplannedWorkoutSessionId,
        },
      });
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);
test.skipIf(!configured)(
  "from records contract 16, saves keep each run's recorded time and the repeating weeks a plan replaced",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_plan_history", {
      database: true,
    });
    await isolated.create();
    try {
      await applySchema(database());
      const pool = new Pool(isolated.pool(), isolated.schema);
      await raiseStored(pool, 15, null);
      const owner = "integration:" + crypto.randomUUID();
      const today = localDate("UTC");
      const settings = defaultSettings(addDays(today, -30), "UTC");
      const thursdayRun: Settings = {
        ...settings,
        schedule: settings.schedule.map((day, i) => (i === 3 ? "run" : day)),
      };
      const run = {
        kind: "run" as const,
        date: today,
        minutes: 30,
        distanceKm: 5,
        notes: "",
      };
      const current = async (id: string) => {
        const record = (await loadRecords(owner)).find((r) => r.id === id);
        if (!record) throw Error("Expected the record");
        return record;
      };
      const save = async (data: Mutation["data"], id: string) => {
        const revision = (await loadRecords(owner)).find(
          (r) => r.id === id,
        )?.revision;
        return saveRecord(owner, {
          operationId: crypto.randomUUID(),
          id,
          revision: revision ?? 0,
          data,
        });
      };
      // While Fitness stores 15, saves keep neither field and refuse them.
      expect(await save(settings, settingsId)).toMatchObject({
        status: "saved",
      });
      expect(await save(thursdayRun, settingsId)).toMatchObject({
        status: "saved",
      });
      expect((await current(settingsId)).data).not.toHaveProperty(
        "planHistory",
      );
      const legacyId = crypto.randomUUID();
      expect(await save(run, legacyId)).toMatchObject({ status: "saved" });
      const legacy = await current(legacyId);
      expect(legacy.data).not.toHaveProperty("recordedAt");
      await expect(
        save({ ...run, recordedAt: new Date().toISOString() }, legacyId),
      ).rejects.toThrow("fields the byo.fitness app can't read yet");

      await raiseStored(pool, 16, null);
      // A run saved before contract 16 keeps its place when edited.
      expect(await save({ ...run, notes: "Windy" }, legacyId)).toMatchObject({
        status: "saved",
      });
      expect((await current(legacyId)).data).toMatchObject({
        notes: "Windy",
        recordedAt: legacy.updatedAt,
      });
      // A new run keeps the time it arrives with, and edits keep it.
      const newId = crypto.randomUUID();
      const recordedAt = `${today}T06:00:00.000Z`;
      expect(await save({ ...run, recordedAt }, newId)).toMatchObject({
        status: "saved",
      });
      expect(
        await save(
          { ...run, notes: "Hills", recordedAt: new Date().toISOString() },
          newId,
        ),
      ).toMatchObject({ status: "saved" });
      expect((await current(newId)).data).toMatchObject({
        notes: "Hills",
        recordedAt,
      });
      // A run sent without one gets the time Fitness saved it.
      const plainId = crypto.randomUUID();
      const before = Date.now();
      expect(await save(run, plainId)).toMatchObject({ status: "saved" });
      const plain = (await current(plainId)).data;
      if (plain.kind !== "run") throw Error("Expected a run");
      expect(Date.parse(plain.recordedAt ?? "")).toBeGreaterThanOrEqual(
        before - 1000,
      );

      // History starts with the plan as it was: the first change keeps it.
      // A change an iPhone queued offline two days ago keeps that date.
      const queued = {
        until: addDays(today, -3),
        schedule: thursdayRun.schedule,
      };
      expect(
        await save(
          { ...settings, planChangedOn: addDays(today, -2) },
          settingsId,
        ),
      ).toMatchObject({ status: "saved" });
      const kept = (await current(settingsId)).data;
      if (kept.kind !== "settings") throw Error("Expected settings");
      expect(kept.planHistory).toEqual([queued]);
      expect(kept.planChangedOn).toBe(addDays(today, -2));
      // A change sent without a date takes yesterday.
      expect(await save(thursdayRun, settingsId)).toMatchObject({
        status: "saved",
      });
      const changed = (await current(settingsId)).data;
      if (changed.kind !== "settings") throw Error("Expected settings");
      expect(changed.planHistory).toEqual([
        queued,
        { until: addDays(today, -1), schedule: settings.schedule },
      ]);
      // A save can't rewrite or drop it.
      expect(
        await save(
          {
            ...changed,
            calories: 2600,
            planHistory: [
              { until: addDays(today, -20), schedule: settings.schedule },
            ],
          },
          settingsId,
        ),
      ).toMatchObject({ status: "saved" });
      const dropped: Settings = { ...changed, calories: 2700 };
      delete dropped.planHistory;
      expect(await save(dropped, settingsId)).toMatchObject({
        status: "saved",
      });
      const final = (await current(settingsId)).data;
      expect(final).toMatchObject({
        calories: 2700,
        planHistory: changed.planHistory,
      });
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);
test.skipIf(!configured)(
  "from records contract 19, saves keep the routines each earlier week took turns through",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_routine_history", {
      database: true,
    });
    await isolated.create();
    try {
      await applySchema(database());
      const pool = new Pool(isolated.pool(), isolated.schema);
      await raiseStored(pool, 18, null);
      const owner = "integration:" + crypto.randomUUID();
      const today = localDate("UTC");
      const settings = defaultSettings(addDays(today, -30), "UTC");
      const [first] = settings.routines;
      if (!first) throw Error("Expected a routine");
      const current = async () => {
        const record = (await loadRecords(owner)).find(
          (r) => r.id === settingsId,
        );
        if (record?.data.kind !== "settings") throw Error("Expected settings");
        return record;
      };
      const save = async (data: Settings) =>
        saveRecord(owner, {
          operationId: crypto.randomUUID(),
          id: settingsId,
          revision:
            (await loadRecords(owner)).find((r) => r.id === settingsId)
              ?.revision ?? 0,
          data,
        });
      // The latest earlier strength day on the second routine.
      const [day] = Array.from({ length: 14 }, (_, i) =>
        addDays(today, -1 - i),
      ).filter((date) => {
        const plan = scheduledFromStart(settings, date);
        return plan.type === "strength" && plan.routine?.id !== first.id;
      });
      if (!day) throw Error("Expected an earlier strength day");
      const name = scheduledFromStart(settings, day).routine?.name;
      expect(name).not.toBe(first.name);
      // While Fitness stores 18, removing a routine changes earlier days
      // and keeps no week, and saves that send routines are refused.
      expect(await save(settings)).toMatchObject({ status: "saved" });
      expect(await save({ ...settings, routines: [first] })).toMatchObject({
        status: "saved",
      });
      const removed = (await current()).data as Settings;
      expect(removed).not.toHaveProperty("planHistory");
      expect(scheduledFromStart(removed, day).routine?.name).toBe(first.name);
      expect(await save(settings)).toMatchObject({ status: "saved" });
      expect((await current()).data).not.toHaveProperty("planHistory");
      await expect(
        save({
          ...settings,
          planHistory: [
            {
              until: addDays(today, -1),
              schedule: settings.schedule,
              routines: settings.routines,
            },
          ],
        }),
      ).rejects.toThrow("fields the byo.fitness app can't read yet");

      // Once Fitness stores 19, removing it keeps the earlier day's routine.
      await raiseStored(pool, 19, null);
      expect(await save({ ...settings, routines: [first] })).toMatchObject({
        status: "saved",
      });
      const kept = (await current()).data as Settings;
      expect(kept.planHistory?.at(-1)).toEqual({
        until: addDays(today, -1),
        schedule: settings.schedule,
        routines: settings.routines,
      });
      expect(routinesOn(kept, day)).toEqual(settings.routines);
      expect(scheduledFromStart(kept, day).routine?.name).toBe(name);
      expect(routinesOn(kept, today)).toEqual([first]);
      // A save that leaves the routines out of the history keeps them.
      const sent: Settings = {
        ...kept,
        calories: 2600,
        planHistory: kept.planHistory?.map(({ until, schedule }) => ({
          until,
          schedule,
        })),
      };
      expect(await save(sent)).toMatchObject({ status: "saved" });
      expect((await current()).data).toMatchObject({
        calories: 2600,
        planHistory: kept.planHistory,
      });
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);
afterAll(async () => {
  if (!configured) return;
  const sql = database();
  for (const owner of [
    ownerA,
    ownerB,
    ownerC,
    ownerD,
    ownerE,
    ownerF,
    ownerG,
  ]) {
    await sql`DELETE FROM fitness_operations WHERE owner_id=${owner}`;
    await sql`DELETE FROM fitness_records WHERE owner_id=${owner}`;
    await sql`DELETE FROM fitness_accounts WHERE owner_id=${owner}`;
  }
});

test.skipIf(!configured)(
  "week reordering refuses a planned day that gained activity after it was opened",
  async () => {
    const today = localDate("UTC");
    const first = today === mondayOf(today) ? today : addDays(today, -1);
    const second = addDays(first, 1);
    // The repeating week rests, so the dated run is the day's only session.
    const settings: Settings = {
      ...defaultSettings(addDays(today, -28), "UTC"),
      schedule: Array.from({ length: 7 }, () => "rest" as const),
      dayPlans: {
        [first]: { type: "run", routine: null },
        [second]: { type: "rest", routine: null },
      },
    };
    expect((await write(ownerE, settingsId, 0, settings)).status).toBe("saved");
    const proposed = reorganiseDays(settings, first, second, first, []);

    const run = await write(ownerE, crypto.randomUUID(), 0, {
      kind: "run",
      date: first,
      minutes: 20,
      distanceKm: 3,
      notes: "",
    });
    expect(run.status).toBe("saved");
    expect(await write(ownerE, settingsId, 1, proposed)).toMatchObject({
      status: "conflict",
      reason: "week_activity",
      current: { id: settingsId, revision: 1, data: settings },
    });
    expect(await loadRecords(ownerE)).toContainEqual(
      expect.objectContaining({ id: settingsId, revision: 1, data: settings }),
    );
    const changedUnits: Settings = { ...settings, units: "lb" };
    expect((await write(ownerE, settingsId, 1, changedUnits)).status).toBe(
      "saved",
    );
    // Removing the dated plan from the day with the run would leave the run
    // without the session it completed.
    expect(
      await write(ownerE, settingsId, 2, { ...changedUnits, dayPlans: {} }),
    ).toMatchObject({
      status: "conflict",
      reason: "week_activity",
      current: { id: settingsId, revision: 2, data: changedUnits },
    });
    const reset = resetWeek(
      changedUnits,
      [first, second],
      await loadRecords(ownerE),
    );
    expect(reset.dayPlans).toEqual({
      [first]: { type: "run", routine: null },
    });
    expect((await write(ownerE, settingsId, 2, reset)).status).toBe("saved");
  },
);
test.skipIf(!configured)(
  "reset refuses a day that a workout correction moved a result to",
  async () => {
    const today = localDate("UTC");
    const day = addDays(today, -1);
    const recorded = addDays(today, -2);
    const defaults = defaultSettings(addDays(today, -28), "UTC");
    const routine = defaults.routines[0];
    if (!routine) throw Error("Expected a routine");
    const settings: Settings = {
      ...defaults,
      schedule: Array.from({ length: 7 }, () => "rest" as const),
      dayPlans: { [day]: { type: "strength", routine } },
    };
    expect((await write(ownerF, settingsId, 0, settings)).status).toBe("saved");
    const workoutId = crypto.randomUUID();
    const workout = finished(recorded);
    expect((await write(ownerF, workoutId, 0, workout)).status).toBe("saved");
    // A reset made before the correction sees no activity on the day.
    const reset = resetWeek(settings, [day], await loadRecords(ownerF));
    expect(reset.dayPlans).toEqual({});
    const moved = { ...workout, date: day };
    expect(
      (
        await write(
          ownerF,
          crypto.randomUUID(),
          0,
          correction(workoutId, moved),
        )
      ).status,
    ).toBe("saved");
    expect(await write(ownerF, settingsId, 1, reset)).toMatchObject({
      status: "conflict",
      reason: "week_activity",
    });
    expect(
      resetWeek(settings, [day], await loadRecords(ownerF)).dayPlans,
    ).toEqual(settings.dayPlans);
  },
);
test.skipIf(!configured).each([
  ["with an empty destination", "empty"],
  ["with the same session ID on both dates", "reused"],
  ["with the same sessions in different orders", "order"],
] as const)(
  "week reordering refuses moving an added session off a day that gained activity %s",
  async (_case, variant) => {
    const normal = database();
    const isolated = isolatedSchema("fitness_week_activity", {
      database: true,
    });
    await isolated.create();
    try {
      await applySchema(database());
      await raiseStored(new Pool(isolated.pool(), isolated.schema), 7, null);
      const first = mondayOf(localDate("UTC"));
      const second = addDays(first, 1);
      const extra = { id: crypto.randomUUID(), type: "run" as const };
      const defaults = defaultSettings(addDays(first, -28), "UTC");
      const routine = defaults.routines[0];
      if (!routine) throw Error("Expected a routine");
      const strength = {
        id: crypto.randomUUID(),
        type: "strength" as const,
        routine,
      };
      const firstSessions = variant === "order" ? [extra, strength] : [extra];
      const secondSessions =
        variant === "order"
          ? [strength, extra]
          : variant === "reused"
            ? [{ ...strength, id: extra.id }]
            : undefined;
      const settings: Settings = {
        ...defaults,
        dayPlans: {
          [first]: { type: "rest", routine: null },
          [second]: { type: "rest", routine: null },
        },
        extraSessions: {
          [first]: firstSessions,
          ...(secondSessions ? { [second]: secondSessions } : {}),
        },
      };
      expect((await write(ownerE, settingsId, 0, settings)).status).toBe(
        "saved",
      );
      const proposed = reorganiseDays(settings, first, second, first, []);
      const run = await write(ownerE, crypto.randomUUID(), 0, {
        kind: "run",
        date: first,
        minutes: 20,
        distanceKm: 3,
        notes: "",
      });
      expect(run.status).toBe("saved");
      expect(await write(ownerE, settingsId, 1, proposed)).toMatchObject({
        status: "conflict",
        reason: "week_activity",
        current: { id: settingsId, revision: 1, data: settings },
      });
      const addedOnSameDay = {
        ...settings,
        extraSessions: {
          ...settings.extraSessions,
          [first]: [...firstSessions, { ...extra, id: crypto.randomUUID() }],
        },
      };
      expect((await write(ownerE, settingsId, 1, addedOnSameDay)).status).toBe(
        "saved",
      );
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);

test.skipIf(!configured)(
  "reset week retains the recorded session when its ID also appeared on another day",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_week_reset", { database: true });
    await isolated.create();
    try {
      await applySchema(database());
      await raiseStored(new Pool(isolated.pool(), isolated.schema), 7, null);
      // Last week, so Tuesday's run is never a future date, even on a Monday.
      const first = addDays(mondayOf(localDate("UTC")), -7);
      const second = addDays(first, 1);
      const defaults = defaultSettings(addDays(first, -28), "UTC");
      const routine = defaults.routines[0];
      if (!routine) throw Error("Expected a routine");
      const extra = { id: crypto.randomUUID(), type: "run" as const };
      const settings: Settings = {
        ...defaults,
        dayPlans: {
          [first]: { type: "rest", routine: null },
          [second]: { type: "rest", routine: null },
        },
        extraSessions: {
          [first]: [extra],
          [second]: [
            extra,
            { id: crypto.randomUUID(), type: "strength", routine },
          ],
        },
      };
      expect((await write(ownerE, settingsId, 0, settings)).status).toBe(
        "saved",
      );
      const staleSwap = reorganiseDays(settings, first, second, first, []);
      expect(
        (
          await write(ownerE, crypto.randomUUID(), 0, {
            kind: "run",
            date: second,
            minutes: 20,
            distanceKm: 3,
            notes: "",
            planSessionId: extra.id,
          })
        ).status,
      ).toBe("saved");
      expect(await write(ownerE, settingsId, 1, staleSwap)).toMatchObject({
        status: "conflict",
        reason: "week_activity",
      });
      // Tuesday has the run, so only Monday resets.
      const reset = resetWeek(
        settings,
        [first, second],
        await loadRecords(ownerE),
      );
      expect(reset.dayPlans).toEqual({
        [second]: { type: "rest", routine: null },
      });
      expect(reset.extraSessions).toEqual({
        [second]: settings.extraSessions?.[second] ?? [],
      });
      expect(await write(ownerE, settingsId, 1, reset)).toMatchObject({
        status: "saved",
        record: { revision: 2, data: reset },
      });
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);

test.skipIf(!configured)(
  "real Postgres isolates owners, deduplicates retries, rejects stale writes and preserves deletion revisions",
  async () => {
    const id = crypto.randomUUID();
    const request = {
      id,
      operationId: crypto.randomUUID(),
      revision: 0,
      data: { kind: "weight", date: "2026-01-05", kg: 70 },
    };
    // Validation enters through the same function used by authenticated server actions.
    const first = await saveRecord(ownerA, {
      ...request,
      data: { kind: "weight", date: "2026-01-05", kg: 70 },
    });
    if (first.status !== "saved") throw new Error("The first save conflicted");
    // A retry returns the first reply's status, with the record as it is now.
    expect(
      await saveRecord(ownerA, {
        ...request,
        data: { kind: "weight", date: "2026-01-05", kg: 70 },
      }),
    ).toEqual({
      status: "saved",
      record: null,
      replayed: { current: first.record },
      contract: 4,
    });
    expect(first.first).toBe(true);
    expect(await loadRecords(ownerB)).toEqual([]);
    expect(
      (
        await saveRecord(ownerB, {
          operationId: crypto.randomUUID(),
          id,
          revision: 1,
          data: null,
        })
      ).status,
    ).toBe("conflict");
    const results = await Promise.all(
      [71, 72].map((kg) =>
        saveRecord(ownerA, {
          id,
          operationId: crypto.randomUUID(),
          revision: 1,
          data: { kind: "weight", date: "2026-01-05", kg },
        }),
      ),
    );
    expect(results.filter((r) => r.status === "saved")).toHaveLength(1);
    expect(results.filter((r) => r.status === "conflict")).toHaveLength(1);
    expect(
      (
        await saveRecord(ownerA, {
          id,
          operationId: crypto.randomUUID(),
          revision: 2,
          data: null,
        })
      ).status,
    ).toBe("saved");
    expect(
      (
        await saveRecord(ownerA, {
          id,
          operationId: crypto.randomUUID(),
          revision: 0,
          data: { kind: "weight", date: "2026-01-05", kg: 73 },
        })
      ).status,
    ).toBe("conflict");
    expect(await loadRecords(ownerA)).toEqual([]);
    await expect(
      saveRecord(ownerA, {
        id,
        operationId: crypto.randomUUID(),
        revision: 3,
        data: defaultSettings("2026-01-05", "UTC"),
      }),
    ).rejects.toThrow("Invalid settings");
    expect(
      (
        await saveRecord(ownerA, {
          id: settingsId,
          operationId: crypto.randomUUID(),
          revision: 0,
          data: defaultSettings("2026-01-05", "UTC"),
        })
      ).status,
    ).toBe("saved");
  },
);

test.skipIf(!configured)(
  "completed workouts reject edits, deletion and replacement",
  async () => {
    const settings = defaultSettings("2026-01-05", "UTC");
    const routine = settings.routines[0];
    if (!routine) throw new Error("Missing routine");
    const workout = createWorkout(settings, routine, "2026-01-05", true, []);
    workout.exercises.forEach((exercise) =>
      exercise.sets.forEach((set) => {
        set.done = true;
      }),
    );
    workout.finishedAt = new Date().toISOString();
    const id = crypto.randomUUID();
    expect(
      (
        await saveRecord(ownerA, {
          id,
          operationId: crypto.randomUUID(),
          revision: 0,
          data: workout,
        })
      ).status,
    ).toBe("saved");
    for (const data of [null, { ...workout, notes: "Changed result" }]) {
      await expect(
        saveRecord(ownerA, {
          id,
          operationId: crypto.randomUUID(),
          revision: 1,
          data,
        }),
      ).rejects.toThrow("Completed workouts keep their original results.");
    }
    expect(
      (await loadRecords(ownerA)).find((entry) => entry.id === id)?.data,
    ).toEqual(workout);
  },
);

function finished(date: string) {
  const settings = defaultSettings("2026-01-05", "UTC");
  const routine = settings.routines[0];
  if (!routine) throw new Error("Missing routine");
  const workout = createWorkout(settings, routine, date, false, []);
  for (const exercise of workout.exercises)
    for (const set of exercise.sets) set.done = true;
  workout.finishedAt = `${date}T08:00:00.000Z`;
  return workout;
}
function write(
  owner: string,
  id: string,
  revision: number,
  data: Mutation["data"],
) {
  return saveRecord(owner, {
    id,
    revision,
    data,
    operationId: crypto.randomUUID(),
  });
}
function correction(workoutId: string, replacement: Workout | null) {
  return {
    kind: "workoutCorrection" as const,
    workoutId,
    replacement,
    reason: "Entered the wrong weight",
  };
}

test.skipIf(!configured)(
  "workout corrections keep originals immutable, stay owner-scoped and reject duplicate or stale edits",
  async () => {
    const workoutId = crypto.randomUUID();
    const original = finished("2026-01-05");
    expect((await write(ownerC, workoutId, 0, original)).status).toBe("saved");
    const lighter = structuredClone(original);
    for (const set of lighter.exercises[0]?.sets ?? []) set.loadKg = 4;

    // Another account cannot target this workout, even with its ID.
    await expect(
      write(ownerD, crypto.randomUUID(), 0, correction(workoutId, lighter)),
    ).rejects.toThrow("Choose one of your completed workouts to correct.");
    expect(await loadRecords(ownerD)).toEqual([]);

    // Two devices creating a correction at once: one saves, one conflicts.
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const concurrent = await Promise.all(
      [first, second].map((id) =>
        write(ownerC, id, 0, correction(workoutId, lighter)),
      ),
    );
    expect(concurrent.map((r) => r.status).sort()).toEqual([
      "conflict",
      "saved",
    ]);
    const savedIndex = concurrent.findIndex((r) => r.status === "saved");
    const active = savedIndex === 0 ? first : second;
    const other = savedIndex === 0 ? second : first;
    const duplicate = concurrent[savedIndex === 0 ? 1 : 0];
    expect(
      duplicate?.status === "conflict" ? duplicate.current?.id : null,
    ).toBe(active);
    expect(
      (await write(ownerC, other, 0, correction(workoutId, lighter))).status,
    ).toBe("conflict");

    // Stale and retargeted edits are rejected.
    expect(
      (await write(ownerC, active, 0, correction(workoutId, original))).status,
    ).toBe("conflict");
    const secondWorkout = crypto.randomUUID();
    expect(
      (await write(ownerC, secondWorkout, 0, finished("2026-01-06"))).status,
    ).toBe("saved");
    await expect(
      write(ownerC, active, 1, correction(secondWorkout, lighter)),
    ).rejects.toThrow("A correction stays linked to its original workout.");
    const renamed = { ...structuredClone(lighter), name: "Other routine" };
    await expect(
      write(ownerC, active, 1, correction(workoutId, renamed)),
    ).rejects.toThrow(
      "A correction can change the workout date, set results and notes only.",
    );

    // Drafts and other record types cannot be corrected.
    const draftId = crypto.randomUUID();
    const draft = { ...finished("2026-01-07"), finishedAt: null };
    for (const exercise of draft.exercises)
      for (const set of exercise.sets) set.done = false;
    expect((await write(ownerC, draftId, 0, draft)).status).toBe("saved");
    await expect(
      write(ownerC, crypto.randomUUID(), 0, correction(draftId, lighter)),
    ).rejects.toThrow("Choose one of your completed workouts to correct.");

    // Removing, then restoring, never changes the original record.
    expect(
      (await write(ownerC, active, 1, correction(workoutId, null))).status,
    ).toBe("saved");
    for (const data of [null, { ...original, notes: "Changed" }])
      await expect(write(ownerC, workoutId, 1, data)).rejects.toThrow(
        "Completed workouts keep their original results.",
      );
    expect((await write(ownerC, active, 2, null)).status).toBe("saved");
    const restored = await loadRecords(ownerC);
    expect(restored.find((r) => r.id === workoutId)?.data).toEqual(original);
    expect(restored.some((r) => r.data.kind === "workoutCorrection")).toBe(
      false,
    );
    // After a restore, a new correction can be made.
    expect(
      (
        await write(
          ownerC,
          crypto.randomUUID(),
          0,
          correction(workoutId, lighter),
        )
      ).status,
    ).toBe("saved");
  },
);

test.skipIf(!configured)(
  "activity dates cannot be after the owner's local day, and existing drafts stay editable",
  async () => {
    const zone = "Pacific/Kiritimati";
    const settings = defaultSettings("2026-01-05", zone);
    expect((await write(ownerD, settingsId, 0, settings)).status).toBe("saved");
    const today = localDate(zone);
    const tomorrow = addDays(today, 1);
    const run = (date: string) => ({
      kind: "run" as const,
      date,
      minutes: 20,
      distanceKm: 3,
      notes: "",
    });
    expect(
      (await write(ownerD, crypto.randomUUID(), 0, run(today))).status,
    ).toBe("saved");
    await expect(
      write(ownerD, crypto.randomUUID(), 0, run(tomorrow)),
    ).rejects.toThrow("Record training on today or an earlier date.");
    // An owner on UTC is a day behind Kiritimati for most of the UTC day.
    if (today > localDate("UTC"))
      await expect(
        write(ownerC, crypto.randomUUID(), 0, run(today)),
      ).rejects.toThrow("Record training on today or an earlier date.");
    const future = { ...finished(tomorrow), finishedAt: null };
    for (const exercise of future.exercises)
      for (const set of exercise.sets) set.done = false;
    await expect(write(ownerD, crypto.randomUUID(), 0, future)).rejects.toThrow(
      "Record training on today or an earlier date.",
    );
    const workoutId = crypto.randomUUID();
    const original = finished(today);
    expect((await write(ownerD, workoutId, 0, original)).status).toBe("saved");
    const moved = { ...structuredClone(original), date: tomorrow };
    await expect(
      write(ownerD, crypto.randomUUID(), 0, correction(workoutId, moved)),
    ).rejects.toThrow("Record training on today or an earlier date.");
    const earlier = { ...structuredClone(original), date: addDays(today, -1) };
    expect(
      (
        await write(
          ownerD,
          crypto.randomUUID(),
          0,
          correction(workoutId, earlier),
        )
      ).status,
    ).toBe("saved");
    // A draft created before this rule keeps its date and can still be saved.
    const legacyId = crypto.randomUUID();
    const sql = database();
    await sql`INSERT INTO fitness_records(owner_id,id,revision,data,deleted) VALUES(${ownerD},${legacyId},1,${sql.json(future)},false)`;
    const updated = { ...future, notes: "Still editable" };
    expect((await write(ownerD, legacyId, 1, updated)).status).toBe("saved");
    await expect(
      write(ownerD, legacyId, 2, { ...updated, date: addDays(tomorrow, 1) }),
    ).rejects.toThrow("Record training on today or an earlier date.");
  },
);

test.skipIf(!configured)(
  "the version of an account's records changes with each change a load would show",
  async () => {
    const sql = database();
    const read = () => loadServedWithVersion(ownerG, appContract);
    const now = () => servedVersion(ownerG, appContract);
    const empty = await read();
    expect(empty.records).toEqual([]);
    expect(await now()).toBe(empty.version);
    // A save.
    const id = crypto.randomUUID();
    const weight = { kind: "weight", date: "2026-01-05", kg: 70 } as const;
    await saveRecord(ownerG, {
      operationId: crypto.randomUUID(),
      id,
      revision: 0,
      data: weight,
    });
    const saved = await read();
    expect(saved.records).toEqual(await loadRecords(ownerG));
    expect(saved.version).not.toBe(empty.version);
    expect(await now()).toBe(saved.version);
    // A change to a record's data that keeps its revision, as a run's
    // summary refresh makes.
    await sql`UPDATE fitness_records SET data=jsonb_set(data, '{kg}', '71') WHERE owner_id=${ownerG} AND id=${id}`;
    expect(await now()).not.toBe(saved.version);
    const refreshed = await read();
    expect(await now()).toBe(refreshed.version);
    // A deletion.
    await saveRecord(ownerG, {
      operationId: crypto.randomUUID(),
      id,
      revision: 1,
      data: null,
    });
    expect(await now()).not.toBe(refreshed.version);
    expect((await read()).records).toEqual([]);
  },
);

test.skipIf(!configured)(
  "Health pages require contract 20, keep removals and isolate owners",
  async () => {
    const normal = database();
    const isolated = isolatedSchema("fitness_health_exchange", {
      database: true,
    });
    await isolated.create();
    try {
      await applySchema(database());
      const pool = new Pool(isolated.pool(), isolated.schema);
      await raiseStored(pool, 19, null);
      const owner = "integration:" + crypto.randomUUID();
      const date = localDate("UTC");
      const group = crypto.randomUUID();
      const id = crypto.randomUUID();
      const page = {
        owner,
        timezone: "UTC",
        added: [
          {
            id,
            data: { kind: "healthFood" as const, date, group, protein: 18 },
          },
        ],
        removed: [],
      };
      await expect(saveHealthPage(owner, 20, page)).rejects.toThrow("Refresh");
      await raiseStored(pool, 20, null);
      await expect(saveHealthPage(owner, 19, page)).rejects.toThrow();
      await expect(
        saveHealthPage(owner, 20, { ...page, owner: "other" }),
      ).rejects.toThrow("Refresh");
      await expect(
        saveHealthPage(owner, 20, { ...page, timezone: "Australia/Brisbane" }),
      ).rejects.toThrow("Refresh");
      expect(await saveHealthPage(owner, 20, page)).toEqual({ changed: true });
      expect(await saveHealthPage(owner, 20, page)).toEqual({ changed: false });
      expect(await loadServed(owner, 20, true)).toMatchObject({
        records: page.added,
        healthLinkedIds: [],
      });
      const meal = crypto.randomUUID();
      await saveRecord(
        owner,
        {
          id: meal,
          revision: 0,
          operationId: crypto.randomUUID(),
          data: {
            kind: "meal",
            date,
            name: "Breakfast",
            calories: 320,
            protein: 20,
          },
        },
        20,
      );
      expect(
        await saveHealthPage(owner, 20, {
          ...page,
          added: [],
          removed: [id, meal],
        }),
      ).toEqual({ changed: true });
      expect(await saveHealthPage(owner, 20, page)).toEqual({ changed: false });
      expect(await loadRecords(owner)).toMatchObject([{ id: meal }]);
      const settings = defaultSettings(date, "UTC");
      const workout = createWorkout(
        settings,
        settings.routines[0]!,
        date,
        false,
        [],
        unplannedWorkoutSessionId,
      );
      const manual = crypto.randomUUID();
      await saveRecord(
        owner,
        {
          id: manual,
          operationId: crypto.randomUUID(),
          revision: 0,
          data: workout,
        },
        20,
      );
      const imported = crypto.randomUUID();
      const summary = {
        ...workout,
        routineId: imported,
        name: "Strength training · Apple Health",
        exercises: [],
        startedAt: date + "T00:00:00.000Z",
        finishedAt: date + "T00:30:00.000Z",
        healthDuration: 1800,
      };
      const strength = { ...page, added: [{ id: imported, data: summary }] };
      expect(await saveHealthPage(owner, 20, strength)).toEqual({
        changed: true,
      });
      await saveRecord(
        owner,
        {
          id: crypto.randomUUID(),
          operationId: crypto.randomUUID(),
          revision: 0,
          data: {
            kind: "workoutCorrection",
            workoutId: imported,
            replacement: null,
            reason: "Removed",
          },
        },
        20,
      );
      expect(
        await saveHealthPage(owner, 20, {
          ...page,
          added: [],
          removed: [imported, manual],
        }),
      ).toEqual({ changed: true });
      expect(await saveHealthPage(owner, 20, strength)).toEqual({
        changed: false,
      });
      expect((await loadRecords(owner)).map((r) => r.id).sort()).toEqual(
        [manual, meal].sort(),
      );
    } finally {
      await isolated.drop();
      setDatabaseForTests(normal);
    }
  },
);
