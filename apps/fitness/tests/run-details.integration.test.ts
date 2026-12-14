import { applySchema } from "./apply-schema";
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
  bearer,
  configure,
  installClerkFake,
  iosClient,
  resource,
  syntheticOwner,
} from "./clerk-fake";
import { isolatedSchema } from "./isolated-schema";
import type { RunDetails } from "@bent/fitness-contracts/run-details";

const fake = installClerkFake();
const configured = Boolean(process.env.FITNESS_TEST_DATABASE_URL);
if (process.env.CI && !configured)
  throw new Error("FITNESS_TEST_DATABASE_URL is required in CI.");
// This suite runs in a schema of its own, dropped when it ends.
const isolated = isolatedSchema("fitness_run_details");
if (configured) configure(process.env.FITNESS_TEST_DATABASE_URL ?? "");
const { database } = await import("../src/server/db");
const devices = await import("../src/server/devices");
const { handleHealthImport } = await import("../src/server/health");
const { handleRunDetailsRead } = await import("../src/server/app-api");
const { exportResponse } = await import("../src/server/export");
const store = await import("../src/server/store");
const { loadRecords, loadRunDetails, saveRecord } = store;
const { appContract } = await import("@bent/fitness-contracts");
const { defaultSettings, settingsId } =
  await import("@bent/fitness-contracts/domain");
const { runDetailsContract, runDetailsSummary, workoutDistanceContract } =
  await import("@bent/fitness-contracts/run-details");
const { storeContractForTests } = await import("./stored-contract");

const owner = syntheticOwner.id;
const timezone = "Australia/Brisbane";
const now = new Date("2026-11-20T02:00:00Z");
const installation = "6f1c2a7e-3d4b-4c5a-8e9f-0a1b2c3d4e7a";
// Fitness stores details once this deployment serves records contract 11.
const servesDetails = configured && appContract >= runDetailsContract;

const details: RunDetails = {
  movingSeconds: 1500,
  elapsedSeconds: 1560,
  heartRate: { average: 152, maximum: 181 },
  cadence: 172,
  energyKcal: 360,
  ascentMetres: 42,
  weather: { celsius: 21, humidityPercent: 60, condition: "Clear" },
  effort: 7,
  splits: [
    { seconds: 300, metres: 1000, heartRate: 140 },
    { seconds: 290, metres: 1000, heartRate: 150 },
    { seconds: 280, metres: 1000, heartRate: 158 },
    { seconds: 270, metres: 1000, heartRate: 165 },
    { seconds: 260, metres: 1000, heartRate: 170 },
    { seconds: 100, metres: 400 },
  ],
  steps: [
    {
      index: 0,
      name: "Warm up",
      metric: "time",
      target: 600,
      seconds: 600,
      metres: 1900,
      ending: "targetReached",
      heartRate: 140,
    },
    {
      index: 1,
      name: "Fast",
      metric: "distance",
      target: 1000,
      pace: { fast: 240, slow: 255 },
      seconds: 250,
      metres: 1000,
      ending: "targetReached",
      heartRate: 175,
    },
  ],
  series: [
    { t: 0, m: 0, hr: 120, el: 0, cad: 160 },
    { t: 750, m: 2700, hr: 155, el: 30, cad: 172 },
    { t: 1500, m: 5400, hr: 176, el: 12, cad: 178 },
  ],
};

async function clean() {
  // Raw statements declare contract 4, which the write guard accepts only
  // while Fitness stores 4.
  await storeContractForTests(4);
  const sql = database();
  await sql`DELETE FROM fitness_device_enrollments WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_device_sequences WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_health_samples WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_run_details WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_operations WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_records WHERE owner_id=${owner}`;
  await sql`DELETE FROM fitness_accounts WHERE owner_id=${owner}`;
}
beforeAll(async () => {
  if (!configured) return;
  await isolated.create();
  await applySchema(database());
});
afterAll(async () => {
  if (configured) await isolated.drop();
});
let secret = "";
let sequence = 0;
beforeEach(async () => {
  if (!configured) return;
  fake.reset();
  devices.setEnrollmentBudget(1000, 1000);
  devices.setSharedEnrollmentLimit(100_000);
  store.forgetFullAttemptWindow();
  devices.setEnrollmentTiming();
  store.setEnrollmentWait();
  await clean();
  await saveRecord(owner, {
    operationId: crypto.randomUUID(),
    id: settingsId,
    revision: 0,
    data: defaultSettings("2026-11-01", timezone),
  });
  secret = await enroll(installation, "Synthetic iPhone");
});
/** Enrols an iPhone installation and returns its device secret. */
async function enroll(installationId: string, deviceName: string) {
  const token = "oat_" + crypto.randomUUID();
  fake.oauth.set(token, {
    userId: owner,
    clientId: iosClient,
    scopes: ["openid", "fitness:health:enroll"],
    aud: resource,
  });
  const response = await devices.handleDeviceEnroll(
    bearer(
      token,
      {
        method: "POST",
        body: JSON.stringify({
          installationId,
          deviceName,
          enrollmentSequence: ++sequence,
        }),
        headers: { "content-type": "application/json" },
      },
      "/api/health/devices",
    ),
  );
  if (response.status !== 201)
    throw new Error(`Enrollment failed with ${response.status}.`);
  return ((await response.json()) as { secret: string }).secret;
}

type Run = {
  ref: string;
  start?: string;
  duration?: number;
  km?: number;
  planSessionId?: string;
  details?: unknown;
};
async function sync(runs: Run[], device = secret) {
  const body = {
    data: {
      workouts: runs.map((run) => ({
        ref: run.ref,
        name: "Running",
        start: run.start ?? "2026-11-18T06:00:00.000+10:00",
        duration: run.duration ?? 1560,
        distance: { qty: run.km ?? 5.4, units: "km" },
        ...(run.planSessionId ? { planSessionId: run.planSessionId } : {}),
        ...(run.details === undefined ? {} : { details: run.details }),
      })),
    },
  };
  const response = await handleHealthImport(
    bearer(
      device,
      { method: "POST", body: JSON.stringify(body) },
      "/api/health/import",
    ),
    { now },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as {
    outcomes: { ref: string; code: string }[];
    runDetails?: true;
  };
}
async function runs() {
  const records = await loadRecords(owner);
  return records.filter((record) => record.data.kind === "run");
}
async function onlyRun() {
  const [run] = await runs();
  if (run?.data.kind !== "run") throw new Error("Expected the run.");
  return { ...run, data: run.data };
}
const ref = () => `r:${crypto.randomUUID()}`;
/** The summary of `expected`, checked to be the run's stored details. */
async function summary(runId: string, expected: RunDetails = details) {
  const stored = await loadRunDetails(owner, runId, appContract);
  expect(stored?.details).toEqual(expected);
  return runDetailsSummary(expected, stored?.version ?? 0);
}
const faster: RunDetails = {
  ...details,
  movingSeconds: 1450,
  heartRate: { average: 158, maximum: 184 },
};
const detailsRows = async () =>
  (
    await database()`SELECT count(*)::int AS count FROM fitness_run_details WHERE owner_id=${owner}`
  )[0]?.count;

test.skipIf(!configured)(
  "before records contract 11, runs sync without details and the reply doesn't ask for them",
  async () => {
    await storeContractForTests(runDetailsContract - 2);
    const reply = await sync([{ ref: ref(), details }]);
    expect(reply.outcomes[0]?.code).toBe("new");
    expect(reply.runDetails).toBeUndefined();
    const run = await onlyRun();
    expect(run.data.details).toBeUndefined();
    expect(await loadRunDetails(owner, run.id, appContract)).toBeNull();
  },
);

test.skipIf(!servesDetails)(
  "a new run carries a summary, and its details are served on their own",
  async () => {
    await storeContractForTests(runDetailsContract);
    const reply = await sync([{ ref: ref(), details }]);
    expect(reply.outcomes[0]?.code).toBe("new");
    expect(reply.runDetails).toBe(true);
    const run = await onlyRun();
    expect(run.data).toMatchObject({
      kind: "run",
      distanceKm: 5.4,
      minutes: 26,
    });
    const stored = await loadRunDetails(owner, run.id, appContract);
    // The workout's start, for finding it in Apple Health on the iPhone.
    expect(stored).toMatchObject({
      runId: run.id,
      start: "2026-11-17T20:00:00.000Z",
      details,
    });
    expect(run.data.details).toEqual({
      version: stored?.version ?? 0,
      movingSeconds: 1500,
      averageHeartRate: 152,
      ascentMetres: 42,
    });
    // Another account's request finds nothing.
    expect(
      await loadRunDetails("user_someone_else", run.id, appContract),
    ).toBeNull();
  },
);

test.skipIf(!configured || appContract < workoutDistanceContract)(
  "the workout's total distance is stored once byo.fitness stores records contract 18",
  async () => {
    const withDistance = { ...details, distanceMetres: 5412.4 };
    await storeContractForTests(workoutDistanceContract - 1);
    const sample = ref();
    await sync([{ ref: sample, details: withDistance }]);
    const run = await onlyRun();
    // Until then, the rest of the details are stored without it.
    await summary(run.id, details);
    await storeContractForTests(workoutDistanceContract);
    await sync([{ ref: sample, details: withDistance }]);
    const stored = await loadRunDetails(owner, run.id, appContract);
    expect(stored?.details).toEqual(withDistance);
    expect((await onlyRun()).data.details?.version).toBe(stored?.version);
    // A send without it keeps the stored distance.
    await sync([{ ref: sample, details }]);
    expect((await loadRunDetails(owner, run.id, appContract))?.details).toEqual(
      withDistance,
    );
  },
);

test.skipIf(!servesDetails)(
  "the iPhone reads one run's details with a read token",
  async () => {
    await storeContractForTests(runDetailsContract);
    await sync([{ ref: ref(), details }]);
    const run = await onlyRun();
    const token = "oat_" + crypto.randomUUID();
    fake.oauth.set(token, {
      userId: owner,
      clientId: iosClient,
      scopes: ["openid", "offline_access", "fitness:read"],
      aud: resource,
    });
    const read = (id: string) =>
      handleRunDetailsRead(
        bearer(
          token,
          { headers: { "X-Fitness-Contract": String(appContract) } },
          `/api/app/run-details/${id}`,
        ),
        id,
      );
    const found = await read(run.id);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({
      runId: run.id,
      version: run.data.details?.version,
      start: "2026-11-17T20:00:00.000Z",
      details,
    });
    expect((await read(crypto.randomUUID())).status).toBe(404);
    expect((await read("not-a-run")).status).toBe(404);
  },
);

test.skipIf(!servesDetails)(
  "a run synced earlier gets its details and keeps the owner's edits",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample }]);
    const first = await onlyRun();
    expect(first.data.details).toBeUndefined();
    const edited = await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: first.id,
      revision: first.revision,
      data: { ...first.data, notes: "Speed session" },
    });
    expect(edited.status).toBe("saved");
    const reply = await sync([{ ref: sample, details }]);
    expect(reply.outcomes[0]?.code).toBe("already_imported");
    const run = await onlyRun();
    expect(run.revision).toBe(first.revision + 1);
    expect(run.data).toMatchObject({
      notes: "Speed session",
      details: await summary(run.id),
    });
    // Sending the same details again changes nothing.
    await sync([{ ref: sample, details }]);
    expect((await onlyRun()).revision).toBe(run.revision);
    // Changed details get another version. The run keeps its revision.
    await sync([{ ref: sample, details: faster }]);
    const changed = await onlyRun();
    expect(changed.revision).toBe(run.revision);
    expect(changed.data.details).toEqual(await summary(run.id, faster));
    expect(changed.data.details?.version).not.toBe(run.data.details?.version);
  },
);

test.skipIf(!servesDetails)(
  "an unedited run stays unedited after its details arrive, so a closer match can still take its entry",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample }]);
    await sync([{ ref: sample, details }]);
    const [link] =
      await database()`SELECT record_revision AS revision FROM fitness_health_samples WHERE owner_id=${owner}`;
    const run = await onlyRun();
    expect(run.data.details).toEqual(await summary(run.id));
    expect(link?.revision).toBe(run.revision);
  },
);

test.skipIf(!servesDetails)(
  "a run entered in Fitness that a Health run matched gets the details",
  async () => {
    await storeContractForTests(runDetailsContract);
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: crypto.randomUUID(),
      revision: 0,
      data: {
        kind: "run",
        date: "2026-11-18",
        minutes: 26,
        distanceKm: 5.4,
        notes: "Track",
      },
    });
    const reply = await sync([{ ref: ref(), details }]);
    expect(reply.outcomes[0]?.code).toBe("matched_existing");
    const all = await runs();
    expect(all).toHaveLength(1);
    expect(all[0]?.data).toMatchObject({
      notes: "Track",
      details: await summary(all[0]?.id ?? ""),
    });
  },
);

test.skipIf(!servesDetails)(
  "removing a run removes its details, and it stays removed when they arrive again",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample, details }]);
    const run = await onlyRun();
    expect(await detailsRows()).toBe(1);
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: run.id,
      revision: run.revision,
      data: null,
    });
    expect(await detailsRows()).toBe(0);
    expect(await loadRunDetails(owner, run.id, appContract)).toBeNull();
    const reply = await sync([{ ref: sample, details }]);
    expect(reply.outcomes[0]?.code).toBe("removed_in_fitness");
    expect(await runs()).toHaveLength(0);
    expect(await detailsRows()).toBe(0);
  },
);

test.skipIf(!servesDetails)(
  "details byo.fitness can't read are left out and the run still syncs",
  async () => {
    await storeContractForTests(runDetailsContract);
    const reply = await sync([
      { ref: ref(), details: { ...details, heartRate: { average: 400 } } },
    ]);
    expect(reply.outcomes[0]?.code).toBe("new");
    expect((await onlyRun()).data.details).toBeUndefined();
    expect(await detailsRows()).toBe(0);
  },
);

test.skipIf(!servesDetails)(
  "a save keeps the stored summary, whether it leaves it out or sends another",
  async () => {
    await storeContractForTests(runDetailsContract);
    await sync([{ ref: ref(), details }]);
    const run = await onlyRun();
    const omitted = { ...run.data, distanceKm: 5.5 };
    delete omitted.details;
    const left = await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: run.id,
      revision: run.revision,
      data: omitted,
    });
    expect(left.status).toBe("saved");
    const after = await onlyRun();
    const kept = await summary(run.id);
    expect(after.data).toMatchObject({ distanceKm: 5.5, details: kept });
    const sent = await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: run.id,
      revision: after.revision,
      data: {
        ...after.data,
        details: { version: 9, movingSeconds: 60, averageHeartRate: 60 },
      },
    });
    expect(sent.status).toBe("saved");
    expect((await onlyRun()).data.details).toEqual(kept);
    // A run that has no details stored gets no summary.
    const id = crypto.randomUUID();
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id,
      revision: 0,
      data: {
        kind: "run",
        date: "2026-11-10",
        minutes: 30,
        distanceKm: 6,
        notes: "",
        details: kept,
      },
    });
    const entered = (await runs()).find((record) => record.id === id);
    expect(
      entered?.data.kind === "run" && entered.data.details,
    ).toBeUndefined();
  },
);

test.skipIf(!servesDetails)(
  "the account export includes each run's details",
  async () => {
    await storeContractForTests(runDetailsContract);
    await sync([{ ref: ref(), details }]);
    const run = await onlyRun();
    const response = await exportResponse(owner, appContract);
    const exported = (await response.json()) as { runDetails: unknown[] };
    expect(exported.runDetails).toEqual([
      {
        runId: run.id,
        version: run.data.details?.version,
        start: "2026-11-17T20:00:00.000Z",
        details,
      },
    ]);
  },
);

test.skipIf(!servesDetails)(
  "details keep the run's revision and the assistant's mark on it",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample }]);
    const before = await onlyRun();
    // An assistant logged this run, then Health matched it.
    await storeContractForTests(4);
    await database()`UPDATE fitness_records SET mcp_connection=${"connection:" + before.revision} WHERE owner_id=${owner} AND id=${before.id}`;
    await storeContractForTests(runDetailsContract);
    await sync([{ ref: sample, details }]);
    const after = await onlyRun();
    expect(after.revision).toBe(before.revision);
    expect(after.data.details).toEqual(await summary(after.id));
    const [row] =
      await database()`SELECT mcp_connection FROM fitness_records WHERE owner_id=${owner} AND id=${before.id}`;
    expect(row?.mcp_connection).toBe("connection:" + before.revision);
  },
);

test.skipIf(!servesDetails)(
  "details sent again without measurements keep the stored ones",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample, details }]);
    const workoutOnly: RunDetails = {
      movingSeconds: details.movingSeconds,
      elapsedSeconds: details.elapsedSeconds,
      splits: details.splits.map(({ seconds, metres }) => ({
        seconds,
        metres,
      })),
      series: details.series.map(({ t, m }) => ({ t, m })),
      steps: details.steps?.map((step) => ({ ...step, heartRate: undefined })),
    };
    const before = (await onlyRun()).data.details;
    await sync([{ ref: sample, details: workoutOnly }]);
    const run = await onlyRun();
    expect(run.data.details).toEqual(await summary(run.id));
    expect(run.data.details).toEqual(before);
    // Without distance access the iPhone sends no splits or series distances.
    await sync([
      {
        ref: sample,
        details: {
          ...workoutOnly,
          splits: [],
          series: details.series.map(({ t }) => ({ t })),
        },
      },
    ]);
    expect((await onlyRun()).data.details).toEqual(await summary(run.id));
  },
);

test.skipIf(!servesDetails)(
  "a resend with only some fields, or nulls, updates those and keeps the rest",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample, details }]);
    const run = await onlyRun();
    await sync([{ ref: sample, details: { cadence: 180, heartRate: null } }]);
    const expected = { ...details, cadence: 180 };
    expect((await onlyRun()).data.details).toEqual(
      await summary(run.id, expected),
    );
    // Without stored details, details have to be complete.
    const other = ref();
    await sync([
      {
        ref: other,
        start: "2026-11-19T06:00:00.000+10:00",
        details: { cadence: 180 },
      },
    ]);
    const added = (await runs()).find((r) => r.id !== run.id);
    expect(
      added && (await loadRunDetails(owner, added.id, appContract)),
    ).toBeNull();
  },
);

test.skipIf(!servesDetails)(
  "a second iPhone without distance or heart rate keeps the first one's splits, distances and heart rate",
  async () => {
    await storeContractForTests(runDetailsContract);
    const sample = ref();
    await sync([{ ref: sample, details }]);
    const run = await onlyRun();
    // The second iPhone reads the workout but none of its distance or heart
    // rate samples, and samples its series more finely.
    const second = await enroll(crypto.randomUUID(), "Second iPhone");
    const sparse: RunDetails = {
      movingSeconds: details.movingSeconds,
      elapsedSeconds: details.elapsedSeconds,
      splits: [],
      series: [0, 300, 600, 900, 1200, 1500].map((t) => ({ t })),
    };
    await sync([{ ref: sample, details: sparse }], second);
    const stored = await loadRunDetails(owner, run.id, appContract);
    expect(stored?.details.splits).toEqual(details.splits);
    expect(stored?.details.heartRate).toEqual(details.heartRate);
    // Every stored point keeps its distance and readings; the second
    // iPhone's times are added without any.
    expect(stored?.details.series).toEqual(
      expect.arrayContaining(details.series),
    );
    expect(stored?.details.series.at(-1)).toEqual(details.series.at(-1));
    expect((await onlyRun()).data.details).toEqual(
      runDetailsSummary(details, stored?.version ?? 0),
    );
  },
);

test.skipIf(!servesDetails)(
  "when a closer Health run takes a matched entry, each run keeps its own sample's details",
  async () => {
    await storeContractForTests(runDetailsContract);
    const entered = crypto.randomUUID();
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: entered,
      revision: 0,
      data: {
        kind: "run",
        date: "2026-11-18",
        minutes: 26,
        distanceKm: 5.4,
        notes: "Track",
      },
    });
    const first = ref();
    await sync([{ ref: first, km: 5.5, details }]);
    expect((await runs()).map((run) => run.id)).toEqual([entered]);
    // An exact match arrives later the same day.
    const reply = await sync([
      {
        ref: ref(),
        start: "2026-11-18T17:00:00.000+10:00",
        km: 5.4,
        details: faster,
      },
    ]);
    expect(reply.outcomes[0]?.code).toBe("matched_existing");
    const all = await runs();
    expect(all).toHaveLength(2);
    const own = all.find((run) => run.id !== entered);
    const kept = all.find((run) => run.id === entered);
    if (own?.data.kind !== "run" || kept?.data.kind !== "run")
      throw new Error("Expected both runs.");
    expect(own.data.distanceKm).toBe(5.5);
    expect(await loadRunDetails(owner, own.id, appContract)).toMatchObject({
      details,
    });
    expect(own.data.details?.averageHeartRate).toBe(152);
    expect(await loadRunDetails(owner, entered, appContract)).toMatchObject({
      details: faster,
    });
    expect(kept.data.details?.averageHeartRate).toBe(158);
  },
);

test.skipIf(!servesDetails)(
  "a matched entry left without its sample loses that sample's details",
  async () => {
    await storeContractForTests(runDetailsContract);
    const entered = crypto.randomUUID();
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: entered,
      revision: 0,
      data: {
        kind: "run",
        date: "2026-11-18",
        minutes: 26,
        distanceKm: 5.4,
        notes: "Track",
      },
    });
    await sync([{ ref: ref(), km: 5.5, details }]);
    await sync([
      { ref: ref(), start: "2026-11-18T17:00:00.000+10:00", km: 5.4 },
    ]);
    const kept = (await runs()).find((run) => run.id === entered);
    expect(kept?.data.kind === "run" && kept.data.details).toBeUndefined();
    expect(await loadRunDetails(owner, entered, appContract)).toBeNull();
    const own = (await runs()).find((run) => run.id !== entered);
    expect(own?.data.kind === "run" && own.data.details).toEqual(
      await summary(own?.id ?? ""),
    );
  },
);

test.skipIf(!servesDetails)(
  "a plan tag that moves a sample to the planned run it matches moves its details",
  async () => {
    await storeContractForTests(runDetailsContract);
    const session = crypto.randomUUID();
    const settings = defaultSettings("2026-11-01", timezone);
    expect(
      (
        await saveRecord(owner, {
          operationId: crypto.randomUUID(),
          id: settingsId,
          revision: 1,
          data: {
            ...settings,
            extraSessions: { "2026-11-18": [{ type: "run", id: session }] },
          },
        })
      ).status,
    ).toBe("saved");
    const sample = ref();
    await sync([{ ref: sample, details }]);
    const imported = await onlyRun();
    expect(imported.data.details).toEqual(await summary(imported.id));
    const planned = crypto.randomUUID();
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: planned,
      revision: 0,
      data: {
        kind: "run",
        date: "2026-11-18",
        minutes: 26,
        distanceKm: 5.4,
        notes: "",
        planSessionId: session,
      },
    });
    // The Watch's plan tag arrives in a later sync, without details.
    const reply = await sync([{ ref: sample, planSessionId: session }]);
    expect(reply.outcomes[0]?.code).toBe("matched_existing");
    const run = await onlyRun();
    expect(run.id).toBe(planned);
    expect(run.data.details).toEqual(await summary(planned));
    expect(await loadRunDetails(owner, imported.id, appContract)).toBeNull();
    expect(await detailsRows()).toBe(1);
  },
);

/** Every key in `value`, at any depth. */
function keysOf(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, keys);
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) {
      keys.add(key);
      keysOf(item, keys);
    }
  return keys;
}

test.skipIf(!servesDetails)(
  "assistants read a Health run's date, time, distance and notes, and none of its details",
  async () => {
    // The privacy policy lists what an assistant receives from Apple Health
    // runs. The record carries a details summary with heart rate, and the
    // details table holds the rest; neither reaches an assistant.
    await storeContractForTests(appContract);
    await sync([{ ref: ref(), details }]);
    const run = await onlyRun();
    expect(run.data.details?.averageHeartRate).toBe(152);
    const { Client } =
      await import("@modelcontextprotocol/sdk/client/index.js");
    const { InMemoryTransport } =
      await import("@modelcontextprotocol/sdk/inMemory.js");
    const { createFitnessMcpServer } = await import("../src/server/mcp");
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "privacy", version: "1" });
    const server = createFitnessMcpServer(owner, {
      connectionId: "test:privacy",
      read: true,
      write: true,
      targets: true,
      plan: true,
    });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    try {
      const date = run.data.date;
      const calls: [string, Record<string, unknown>][] = [
        ["fitness_get_day", { date }],
        ["fitness_get_day", { date, sections: ["runs", "plan"] }],
        ["fitness_get_history", { from: date, to: date }],
        ["fitness_get_trends", { to: date, weeks: 2 }],
        ["fitness_get_weekly_training", { date }],
        ["fitness_review_runs", { date }],
        ["fitness_list_schedule", { from: date, to: date }],
      ];
      const replies = [];
      for (const [name, args] of calls) {
        const result = await client.callTool({ name, arguments: args });
        expect(result.isError).toBeFalsy();
        replies.push(result.structuredContent);
      }
      expect(replies[1]).toMatchObject({
        runs: [
          {
            id: run.id,
            minutes: run.data.minutes,
            distanceKm: 5.4,
            notes: "Apple Health",
          },
        ],
      });
      const keys = keysOf(replies);
      for (const detail of [
        "details",
        "averageHeartRate",
        "heartRate",
        "movingSeconds",
        "ascentMetres",
        "recordedAt",
        "series",
        "splits",
      ])
        expect(keys.has(detail)).toBeFalse();
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  },
);
