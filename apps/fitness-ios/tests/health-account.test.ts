import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { defaultSettings, settingsId, type RecordEntry } from "@bent/fitness-contracts/domain";
import type { HealthPage } from "@bent/fitness-contracts";
import type { SyncStatus } from "../modules/fitness-health";

const owner = "user_synthetic";
const timezone = "Australia/Brisbane";
const date = "2026-01-02";
const updatedAt = date + "T02:00:00.000Z";
const id = crypto.randomUUID();
const group = crypto.randomUUID();
const records: RecordEntry[] = [
  { id: settingsId, revision: 1, updatedAt, data: defaultSettings(date, timezone) },
  {
    id: crypto.randomUUID(),
    revision: 3,
    updatedAt,
    data: { kind: "meal", name: "Lunch", date, calories: 500, protein: 30 },
  },
];
const app = { currentState: "active" };
const status: SyncStatus = {
  state: "active",
  healthAvailable: true,
  origin: "https://example.com",
  pendingRevocations: 0,
  retryPending: false,
  owner,
  enrollmentId: "synthetic",
  cutoff: Date.parse(date),
  directions: ["readFood", "writeFood"],
};
let connection: SyncStatus;
let current: boolean;
let fail: boolean;
let checkpoint: string | undefined;
const refresh = mock(async () => true);
const verifyExchange = mock(async (enrollmentId: string) => enrollmentId === connection.enrollmentId);
const snapshots = mock(async () => ({ owner, contract: 20, records, healthLinkedIds: [] }));
const writes = mock(async (value: string) => {
  expect(JSON.parse(value).owner).toBe(owner);
  return [];
});
const uploads = mock(async (page: HealthPage) => {
  expect(page.owner).toBe(owner);
  if (fail) throw new Error();
  return { changed: true };
});
const queries = mock(async (value: string) => {
  const { key, anchor } = JSON.parse(value);
  return JSON.stringify({
    anchor: "accepted",
    more: false,
    removed: [],
    added: key === "protein" && !anchor ? [{ id, group, start: Date.parse(updatedAt), amount: 10 }] : [],
  });
});
void mock.module("react-native", () => ({ AppState: app }));
void mock.module("../modules/fitness-health", () => ({
  FitnessHealth: {
    getStatus: async () => connection,
    verifyExchange,
    addListener: () => ({ remove: () => undefined }),
    healthChanges: queries,
    saveToHealth: writes,
  },
}));
void mock.module("../src/data/storage", () => ({
  deviceValues: { get: () => null, set: () => undefined },
  healthCursors: {
    load: () => checkpoint,
    save: (_owner: string, _scope: string, cursors: string) => {
      checkpoint = cursors;
    },
    clear: () => {
      checkpoint = undefined;
    },
  },
}));
const { connectHealthAccount, syncHealthAccount, healthReport } = await import("../src/data/health-exchange");
let close: () => void;
beforeEach(() => {
  fail = false;
  checkpoint = undefined;
  current = true;
  connection = { ...status };
  app.currentState = "active";
  for (const call of [snapshots, uploads, queries, writes, refresh, verifyExchange]) call.mockClear();
  close = connectHealthAccount(
    {
      subscribe: () => () => false,
      getState: () => {
        throw new Error();
      },
      refresh,
    },
    { healthSnapshot: snapshots, healthPage: uploads },
    owner,
    1,
    () => current,
  );
});
afterEach(() => close());
test("revoking the sync key stops nutrition in both directions with no background imports", async () => {
  verifyExchange.mockResolvedValueOnce(false);
  await syncHealthAccount();
  expect(verifyExchange).toHaveBeenCalledWith(status.enrollmentId);
  for (const call of [snapshots, queries, uploads, writes]) expect(call).not.toHaveBeenCalled();
  expect(checkpoint).toBeUndefined();
});
test("a rejected page resumes from the last acknowledged cursor, with no repeat uploads", async () => {
  fail = true;
  await syncHealthAccount();
  expect(healthReport.read()?.message).toContain("paused");
  expect(JSON.parse(checkpoint ?? "{}")).toEqual({ calories: "accepted" });
  expect(writes).not.toHaveBeenCalled();
  fail = false;
  await syncHealthAccount();
  await syncHealthAccount();
  expect(uploads).toHaveBeenCalledTimes(2);
  expect(uploads.mock.calls[1]![0]).toMatchObject({ owner, timezone, added: [{ id, data: { group, protein: 10 } }] });
  expect(JSON.parse(writes.mock.calls[0]![0]).entries).toMatchObject([
    { name: "Lunch", values: { calories: 500, protein: 30 } },
  ]);
});
test("account exchange stays off in the background, before consent and for another account", async () => {
  app.currentState = "background";
  await syncHealthAccount();
  app.currentState = "active";
  connection = { ...status, owner: "different" };
  await syncHealthAccount();
  connection = { ...status, awaitingHealthStep: true };
  await syncHealthAccount();
  connection = { ...status, directions: ["readRun", "readWeight"] };
  await syncHealthAccount();
  expect(snapshots).not.toHaveBeenCalled();
  expect(writes).not.toHaveBeenCalled();
});
test("a sign-out during a Health read prevents uploading, checkpointing and writing", async () => {
  queries.mockImplementationOnce(async () => {
    current = false;
    return JSON.stringify({ anchor: "new", more: false, removed: [id], added: [] });
  });
  await syncHealthAccount();
  expect(queries).toHaveBeenCalledTimes(1);
  expect(uploads).not.toHaveBeenCalled();
  expect(checkpoint).toBeUndefined();
  expect(writes).not.toHaveBeenCalled();
});

test.each([true, false])(
  "a partial import refreshes immediately and retries a failed refresh (first refresh %s)",
  async (succeeds) => {
    refresh.mockResolvedValueOnce(succeeds);
    const empty = async () => JSON.stringify({ anchor: "next", more: false, removed: [], added: [] });
    queries
      .mockImplementationOnce(async () =>
        JSON.stringify({
          anchor: "saved",
          more: false,
          removed: [],
          added: [{ id, group, start: Date.parse(updatedAt), amount: 300 }],
        }),
      )
      .mockImplementationOnce(async () => {
        throw new Error();
      })
      .mockImplementationOnce(empty)
      .mockImplementationOnce(empty);
    await syncHealthAccount();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(JSON.parse(checkpoint ?? "{}")).toEqual({ calories: "saved" });
    expect(healthReport.read()?.message).toContain("paused");
    await syncHealthAccount();
    expect(uploads).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(succeeds ? 1 : 2);
    expect(healthReport.read()?.at).toBeDefined();
  },
);
