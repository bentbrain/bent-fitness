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

const fake = installClerkFake();
const configured = Boolean(process.env.FITNESS_TEST_DATABASE_URL);
if (process.env.CI && !configured)
  throw new Error("FITNESS_TEST_DATABASE_URL is required in CI.");
// This suite runs in a schema of its own, dropped when it ends.
const isolated = isolatedSchema("fitness_walks");
if (configured) configure(process.env.FITNESS_TEST_DATABASE_URL ?? "");
const { database } = await import("../src/server/db");
const devices = await import("../src/server/devices");
const { handleHealthImport } = await import("../src/server/health");
const store = await import("../src/server/store");
const { loadRecords, loadRunDetails, saveRecord } = store;
const { getDay, getHistory, getTrends } = await import("../src/server/agent");
const { appContract, DeviceEnrollResponse, DeviceReply } =
  await import("@bent/fitness-contracts");
const { defaultSettings, regularSessionId, settingsId, walkContract } =
  await import("@bent/fitness-contracts/domain");
const { editedRunLink } = await import("@bent/fitness-contracts/week");
const { storeContractForTests } = await import("./stored-contract");

const owner = syntheticOwner.id;
const full = { read: true, write: true, targets: true, plan: true };
const now = new Date("2026-11-20T02:00:00Z");
// Tuesday 17 November, a planned run day, in the account's timezone.
const date = "2026-11-17";
const start = "2026-11-17T07:00:00+10:00";
const details = {
  movingSeconds: 1790,
  elapsedSeconds: 1800,
  heartRate: { average: 155, maximum: 178 },
  splits: [],
  series: [],
};
let secret = "";
let sequence = 0;

beforeAll(async () => {
  if (!configured) return;
  await isolated.create();
  await applySchema(database());
});
afterAll(async () => {
  if (configured) await isolated.drop();
});
beforeEach(async () => {
  if (!configured) return;
  fake.reset();
  devices.setEnrollmentBudget(1000, 1000);
  devices.setSharedEnrollmentLimit(100_000);
  store.forgetFullAttemptWindow();
  devices.setEnrollmentTiming();
  store.setEnrollmentWait();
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
  await storeContractForTests(walkContract);
  await saveRecord(owner, {
    operationId: crypto.randomUUID(),
    id: settingsId,
    revision: 0,
    data: defaultSettings("2026-11-01", "Australia/Brisbane"),
  });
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
          installationId: "6f1c2a7e-3d4b-4c5a-8e9f-0a1b2c3d4e7b",
          deviceName: "Synthetic iPhone",
          enrollmentSequence: ++sequence,
        }),
        headers: { "content-type": "application/json" },
      },
      "/api/health/devices",
    ),
  );
  expect(response.status).toBe(201);
  secret = DeviceEnrollResponse.parse(await response.json()).secret;
});

const walk = (extra: Record<string, unknown> = {}) => ({
  ref: `k:${crypto.randomUUID()}`,
  name: "Walking",
  start,
  duration: 1800,
  distance: { qty: 5, units: "km" },
  details,
  ...extra,
});
const send = (workouts: object[]) =>
  handleHealthImport(
    bearer(
      secret,
      { method: "POST", body: JSON.stringify({ data: { workouts } }) },
      "/api/health/import",
    ),
    { now },
  );
async function sync(...workouts: object[]) {
  const response = await send(workouts);
  expect(response.status).toBe(200);
  const reply = DeviceReply.parse(await response.json());
  return reply.outcomes.map(({ type, code }) => `${type} ${code}`);
}
async function runs() {
  return (await loadRecords(owner)).flatMap((record) =>
    record.data.kind === "run" ? [{ ...record, data: record.data }] : [],
  );
}
async function onlyRun() {
  const all = await runs();
  expect(all).toHaveLength(1);
  const [run] = all;
  if (!run) throw new Error("Expected one run.");
  return run;
}
const logRun = (minutes: number, distanceKm: number) =>
  saveRecord(owner, {
    operationId: crypto.randomUUID(),
    id: crypto.randomUUID(),
    revision: 0,
    data: { kind: "run", date, minutes, distanceKm, notes: "Logged by hand" },
  });

test.skipIf(!configured)(
  "a walk syncs once, with its details, outside the plan",
  async () => {
    const sample = walk();
    expect(await sync(sample)).toEqual(["walk new"]);
    expect(await sync(sample)).toEqual(["walk already_imported"]);
    const saved = await onlyRun();
    expect(saved.data).toMatchObject({
      activity: "walk",
      date,
      minutes: 30,
      distanceKm: 5,
      details: { averageHeartRate: 155 },
    });
    expect(saved.data.planSessionId).toBeUndefined();
    expect(
      (await loadRunDetails(owner, saved.id, appContract))?.details,
    ).toEqual(details);
  },
);

test.skipIf(!configured)(
  "a walk changed to a run stays a run when Health sends it again",
  async () => {
    const sample = walk();
    await sync(sample);
    const saved = await onlyRun();
    const settings = defaultSettings("2026-11-01", "Australia/Brisbane");
    await saveRecord(owner, {
      operationId: crypto.randomUUID(),
      id: saved.id,
      revision: saved.revision,
      data: {
        // What the run form sends: details and first save time stay with the
        // stored run.
        kind: "run",
        date,
        minutes: 30,
        distanceKm: 5,
        notes: saved.data.notes,
        ...editedRunLink(
          settings,
          await loadRecords(owner),
          walkContract,
          saved.data,
          { date, activity: "run" },
        ),
      },
    });
    const run = await onlyRun();
    expect(run.data).toMatchObject({
      planSessionId: regularSessionId,
      details: { averageHeartRate: 155 },
    });
    const updated = { ...details, movingSeconds: 1785 };
    expect(await sync({ ...sample, details: updated })).toEqual([
      "walk already_imported",
    ]);
    const changed = await onlyRun();
    expect(changed.id).toBe(saved.id);
    expect(changed.data.activity).toBeUndefined();
    expect(changed.data).toMatchObject({ minutes: 30, distanceKm: 5 });
    expect(changed.data.details?.movingSeconds).toBe(1785);
    // Another run that day leaves it in place.
    expect(
      await sync({
        ...walk({ start: "2026-11-17T17:00:00+10:00" }),
        ref: `r:${crypto.randomUUID()}`,
        name: "Running",
      }),
    ).toEqual(["run new"]);
    expect(await runs()).toHaveLength(2);
    expect((await runs()).find(({ id }) => id === saved.id)?.data).toEqual(
      changed.data,
    );
  },
);

test.skipIf(!configured)(
  "a walk matches a logged run with about the same distance and duration",
  async () => {
    await logRun(30.5, 5.1);
    const sample = walk();
    expect(await sync(sample)).toEqual(["walk matched_existing"]);
    expect(await sync(sample)).toEqual(["walk matched_existing"]);
    const kept = await onlyRun();
    expect(kept.data).toMatchObject({
      minutes: 30.5,
      distanceKm: 5.1,
      notes: "Logged by hand",
      details: { averageHeartRate: 155 },
    });
    expect(kept.data.activity).toBeUndefined();
  },
);

test.skipIf(!configured)(
  "a slower walk over a logged run's distance is an activity of its own",
  async () => {
    await logRun(30, 5);
    expect(await sync(walk({ duration: 3600 }))).toEqual(["walk new"]);
    expect(
      (await runs()).map(({ data }) => data.activity ?? "run").sort(),
    ).toEqual(["run", "walk"]);
  },
);

test.skipIf(!configured)(
  "a walk leaves a logged run that this import moved another run to",
  async () => {
    const run = (hour: string, km: number) => ({
      ...walk({ start: `2026-11-17T${hour}:00:00+10:00` }),
      ref: `r:${crypto.randomUUID()}`,
      name: "Running",
      distance: { qty: km, units: "km" },
    });
    await logRun(30, 5);
    await logRun(30, 5.35);
    expect(await sync(run("06", 5.16))).toEqual(["run matched_existing"]);
    // The closer run takes the 5 km entry, and the first moves to 5.35 km.
    expect(
      await sync(
        run("09", 5),
        walk({
          start: "2026-11-17T17:00:00+10:00",
          distance: { qty: 5.35, units: "km" },
        }),
      ),
    ).toEqual(["run matched_existing", "walk new"]);
    expect(await runs()).toHaveLength(3);
  },
);

test.skipIf(!configured)(
  "a walk leaves its day free for moving the planned session",
  async () => {
    await sync(walk());
    const settings = (await loadRecords(owner)).find(
      ({ id }) => id === settingsId,
    );
    if (settings?.data.kind !== "settings")
      throw new Error("Expected the settings.");
    const rest = { type: "rest" as const, routine: null };
    const move = (revision: number) =>
      saveRecord(owner, {
        operationId: crypto.randomUUID(),
        id: settingsId,
        revision,
        data: {
          ...defaultSettings("2026-11-01", "Australia/Brisbane"),
          dayPlans: {
            [date]: rest,
            "2026-11-19": { type: "run", routine: null },
          },
        },
      });
    expect(await move(settings.revision)).toMatchObject({ status: "saved" });
  },
);

test.skipIf(!configured)(
  "a run and a walk of one distance on one day both sync",
  async () => {
    const run = {
      ...walk({ start: "2026-11-17T17:00:00+10:00" }),
      ref: `r:${crypto.randomUUID()}`,
      name: "Running",
    };
    expect(await sync(walk(), run)).toEqual(["walk new", "run new"]);
    expect(await runs()).toHaveLength(2);
  },
);

test.skipIf(!configured)(
  "walks wait for records contract 21, and runs don't",
  async () => {
    await storeContractForTests(walkContract - 1);
    expect((await send([walk()])).status).toBe(400);
    expect(await runs()).toHaveLength(0);
    expect(
      await sync({
        ...walk(),
        ref: `r:${crypto.randomUUID()}`,
        name: "Running",
      }),
    ).toEqual(["run new"]);
  },
);

test.skipIf(!configured)(
  "assistants see walks apart from runs, and out of run totals",
  async () => {
    await sync(walk());
    const connection = { connectionId: "walks", ...full };
    const input = { date, sections: ["runs" as const] };
    expect(await getDay(owner, connection, input)).toMatchObject({
      runs: [],
      walks: [{ distanceKm: 5, minutes: 30 }],
    });
    const history = await getHistory(owner, { from: date, to: date });
    expect(history.days[0]).toMatchObject({
      runs: [],
      walks: ["5 km in 30 min"],
    });
    const trends = await getTrends(owner, { to: date, weeks: 1 });
    expect(trends.weeks[0]?.training).toMatchObject({ runs: 0, distanceKm: 0 });
  },
);
