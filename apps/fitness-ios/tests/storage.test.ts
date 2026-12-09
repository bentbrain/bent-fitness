import { Database as SQLite } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  defaultSettings,
  recordSchema,
  routinesOn,
  settingsFit,
  settingsId,
  settingsSchema,
  withSaveHistory,
} from "@bent/fitness-contracts/domain";
import { appContract, requiredContract } from "@bent/fitness-contracts";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import type { StructuredRun } from "@bent/fitness-contracts/running";
import {
  fieldsCheckedThrough,
  forgetAccountIn,
  openTables,
  preparedDatabase,
  readableBy,
  recordsMarker,
  tableDrafts,
  tableStorage,
} from "../src/data/tables";
import type { Database } from "../src/data/tables";
import type { Pending } from "../src/data/sync-engine";
import { SyncEngine as OlderEngine } from "./fixtures/contract-4/sync-engine";
import { contractSixteenRecords, contractSixteenSettings } from "./fixtures/contract-16-records";
import { contractSeventeenRecords, contractSeventeenSettings } from "./fixtures/contract-17-records";
import { contractNineteenRecords, contractNineteenSettings } from "./fixtures/contract-19-records";
import type { SyncStorage as OlderStorage } from "./fixtures/contract-4/sync-engine";

const owner = "user_synthetic";
const other = "user_other";
const records: RecordEntry[] = [
  {
    id: settingsId,
    revision: 3,
    data: defaultSettings("2026-11-02", "Australia/Brisbane"),
    updatedAt: "2026-11-20T00:00:00.000Z",
  },
];
const change = (operationId: string, at: number): Pending => ({
  request: {
    operationId,
    id: "00000000-0000-4000-8000-0000000000b1",
    revision: 0,
    data: { kind: "weight", date: "2026-11-20", kg: 80 },
  },
  at,
});
const operation = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

/** expo-sqlite's synchronous calls over an in-memory bun:sqlite database. */
function device() {
  const sqlite = new SQLite(":memory:");
  const db: Database = {
    execSync: (source) => void sqlite.exec(source),
    runSync: (source, ...params) => sqlite.query(source).run(...params),
    getFirstSync: (source, ...params) => sqlite.query(source).get(...params) ?? null,
    getAllSync: (source, ...params) => sqlite.query(source).all(...params),
    withTransactionSync: (task) => sqlite.transaction(task)(),
  };
  const rows = (table: string) => sqlite.query(`SELECT * FROM ${table} ORDER BY 1`).all();
  return { sqlite, db, rows };
}

/** The tables a build before records contract 5 keeps, with its rows. */
function olderBuild(sqlite: SQLite, queued: Pending[], snapshot = records) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS snapshots (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending (
      operation_id TEXT PRIMARY KEY NOT NULL,
      owner TEXT NOT NULL,
      at INTEGER NOT NULL,
      item TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    CREATE TABLE IF NOT EXISTS device (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  `);
  sqlite.query("INSERT OR REPLACE INTO snapshots (owner, records) VALUES (?, ?)").run(owner, JSON.stringify(snapshot));
  for (const item of queued)
    sqlite
      .query("INSERT INTO pending (operation_id, owner, at, item) VALUES (?, ?, ?, ?)")
      .run(item.request.operationId, owner, item.at, JSON.stringify(item));
  sqlite.query("INSERT OR REPLACE INTO drafts (owner, key, value) VALUES (?, ?, ?)").run(owner, "typed", "12");
  sqlite.query("INSERT OR REPLACE INTO device (key, value) VALUES (?, ?)").run("reminders", "on");
}

/** The snapshot an older build reads, with its own query; none without its table. */
function olderSnapshot(sqlite: SQLite) {
  if (!sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'snapshots'").get()) return null;
  const row = sqlite.query("SELECT records FROM snapshots WHERE owner = ?").get(owner) as { records: string } | null;
  return row ? (JSON.parse(row.records) as unknown) : null;
}

describe("device storage", () => {
  test("moves the contract 6 queue and leaves contract 6 a readable snapshot and a pending export after the raise", () => {
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v3 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v3 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v3 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v3 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO contracts_v3 VALUES (?, 6)").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v3', '')").run(owner);
    const pending = change(operation(1), 1);
    sqlite.query("INSERT INTO pending_v3 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(pending));

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(6);
    expect(storage.readPending(owner)).toEqual([pending]);
    expect(rows("pending_v3")).toEqual([]);

    const date = "2026-11-20";
    const planSessionId = operation(5);
    const raised: RecordEntry[] = [
      {
        id: settingsId,
        revision: 4,
        updatedAt: "2026-11-20T00:00:00.000Z",
        data: {
          ...defaultSettings(date, "Australia/Brisbane"),
          extraSessions: { [date]: [{ type: "run", id: planSessionId }] },
        },
      },
      {
        id: operation(7),
        revision: 1,
        updatedAt: "2026-11-20T02:00:00.000Z",
        data: { kind: "run", date, minutes: 25, distanceKm: 5, notes: "", planSessionId },
      },
      {
        id: operation(8),
        revision: 1,
        updatedAt: "2026-11-20T03:00:00.000Z",
        data: { kind: "run", date, minutes: 48, distanceKm: 5, notes: "", unplanned: true },
      },
    ];
    storage.writeSnapshot(owner, raised, 7);
    const newChange = {
      ...change(operation(2), 2),
      request: { ...change(operation(2), 2).request, data: raised[1]?.data ?? null },
    };
    storage.addPending(owner, newChange);
    expect(storage.readSnapshot(owner)).toEqual(raised);
    expect(storage.readContract(owner)).toBe(7);
    expect(rows("snapshots_v3")).toHaveLength(1);
    const mirror = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v3 WHERE owner = ?").values(owner)[0]?.[0]),
    );
    expect(mirror.map(({ data }: RecordEntry) => requiredContract(data))).toEqual([1, 1, 1]);
    expect(rows("contracts_v3")).toEqual([{ owner, contract: 6 }]);
    expect(rows("pending_v3")).toEqual([]);
    const exportRow = sqlite.query("SELECT value FROM drafts WHERE owner = ? AND key = ?").values(owner, recordsMarker);
    expect(JSON.parse(String(exportRow[0]?.[0])).pending).toEqual([pending, newChange]);

    openTables(db);
    expect(storage.readSnapshot(owner)).toEqual(raised);
    expect(storage.readPending(owner)).toEqual([pending, newChange]);
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(rows("snapshots_v3")).toEqual([]);
  });
  test("keeps nutrition details and the moved queue across a contract 7 downgrade", () => {
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v4 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v4 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v4 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v4 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO contracts_v4 VALUES (?, 7)").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v4', '')").run(owner);
    const oldChange = change(operation(1), 1);
    sqlite.query("INSERT INTO pending_v4 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(oldChange));

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(7);
    expect(storage.readPending(owner)).toEqual([oldChange]);
    expect(rows("pending_v4")).toEqual([]);

    const meal: RecordEntry = {
      id: operation(3),
      revision: 4,
      updatedAt: "2026-11-20T00:00:00.000Z",
      data: {
        kind: "regular",
        name: "Yoghurt",
        calories: 130,
        protein: 13,
        servingGrams: 140,
        nutrition: { source: "label", confidence: "high" },
      },
    };
    storage.writeSnapshot(owner, [...records, meal], 8);
    const newChange = {
      ...change(operation(2), 2),
      request: { ...change(operation(2), 2).request, data: meal.data },
    };
    storage.addPending(owner, newChange);
    const mirror = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v4 WHERE owner = ?").values(owner)[0]?.[0]),
    );
    expect(mirror.at(-1)).toMatchObject({
      revision: Number.MAX_SAFE_INTEGER - 1,
      data: { name: "Yoghurt", kind: "regular", calories: 130, protein: 13 },
    });
    expect(mirror.map(({ data }: RecordEntry) => requiredContract(data))).toEqual([1, 1]);
    expect(rows("contracts_v4")).toEqual([{ owner, contract: 7 }]);
    const value = sqlite.query("SELECT value FROM drafts WHERE owner = ? AND key = ?").values(owner, recordsMarker);
    expect(JSON.parse(String(value[0]?.[0])).pending).toEqual([oldChange, newChange]);

    openTables(db);
    expect(storage.readSnapshot(owner)?.at(-1)).toEqual(meal);
    expect(storage.readContract(owner)).toBe(8);
    expect(storage.readPending(owner)).toEqual([oldChange, newChange]);
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(rows("snapshots_v4")).toEqual([]);
  });

  test("keeps the Apple Watch speech choice and the moved queue across a contract 8 downgrade", () => {
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v5 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v5 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v5 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v5 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO contracts_v5 VALUES (?, 8)").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v5', '')").run(owner);
    const oldChange = change(operation(1), 1);
    sqlite.query("INSERT INTO pending_v5 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(oldChange));

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(8);
    expect(storage.readPending(owner)).toEqual([oldChange]);
    expect(rows("pending_v5")).toEqual([]);

    const settings = records.find((record) => record.id === settingsId);
    if (settings?.data.kind !== "settings") throw new Error("Expected settings.");
    const quiet: RecordEntry = {
      ...settings,
      revision: settings.revision + 1,
      data: { ...settings.data, watchSpeech: false },
    };
    const updated = records.map((record) => (record.id === settingsId ? quiet : record));
    storage.writeSnapshot(owner, updated, 9);
    const mirror = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v5 WHERE owner = ?").values(owner)[0]?.[0]),
    ) as RecordEntry[];
    const mirrored = mirror.find((record) => record.id === settingsId);
    expect(mirrored?.revision).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(mirrored?.data).not.toHaveProperty("watchSpeech");
    expect(mirror.map(({ data }) => requiredContract(data)).every((contract) => contract <= 8)).toBe(true);
    expect(rows("contracts_v5")).toEqual([{ owner, contract: 8 }]);

    openTables(db);
    expect(storage.readSnapshot(owner)?.find((record) => record.id === settingsId)).toEqual(quiet);
    expect(storage.readContract(owner)).toBe(9);
    expect(storage.readPending(owner)).toEqual([oldChange]);
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(rows("snapshots_v5")).toEqual([]);
  });

  test("builds that declare 9 to 16 keep a copy of contract 16 records they can read, and their queue moves", () => {
    // The tables the build that declares 16 left: its own records in
    // `snapshots_v6`, a queued change with repeats, and its marker.
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v6 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v5 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v5 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    const text = JSON.stringify(contractSixteenRecords);
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, ?)").run(owner, text);
    // Its copy for the build that declares 8 kept the newer fields.
    sqlite.query("INSERT INTO snapshots_v5 VALUES (?, ?)").run(owner, text);
    sqlite.query("INSERT INTO contracts_v6 VALUES (?, 16)").run(owner);
    sqlite.query("INSERT INTO contracts_v5 VALUES (?, 8)").run(owner);
    const queued: Pending = {
      request: { operationId: operation(1), id: settingsId, revision: 9, data: contractSixteenSettings },
      at: 1,
    };
    sqlite.query("INSERT INTO pending_v6 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(queued));
    sqlite
      .query("INSERT INTO drafts VALUES (?, 'fitness:records:v6', ?)")
      .run(owner, JSON.stringify({ pending: [queued] }));

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(contractSixteenRecords);
    expect(storage.readContract(owner)).toBe(16);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(rows("pending_v6")).toEqual([]);

    // The copy in `snapshots_v6`, in the shape the build that declares 9
    // reads: no run details, repeats, planned run, plan history or
    // recordedAt.
    const copy = (version: number) =>
      JSON.parse(
        String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
      ) as RecordEntry[];
    const plain: StructuredRun = {
      name: "Track 400s",
      steps: [
        { name: "Fast", metric: "distance", target: 400 },
        { name: "Jog", metric: "time", target: 90 },
        { name: "Fast", metric: "distance", target: 400 },
      ],
    };
    const settings = defaultSettings("2026-11-02", "Australia/Brisbane");
    expect(copy(6)).toEqual([
      {
        id: settingsId,
        revision: Number.MAX_SAFE_INTEGER - 1,
        updatedAt: "2026-11-20T00:00:00.000Z",
        data: {
          ...settings,
          extraSessions: { "2026-11-20": [{ type: "run", id: "00000000-0000-4000-8000-0000000000c1", run: plain }] },
          watchSpeech: false,
          weeklyRuns: { Tuesday: plain },
          dayPlans: { "2026-11-21": { type: "run", routine: null, run: plain } },
        },
      },
      {
        id: "00000000-0000-4000-8000-0000000000c2",
        revision: Number.MAX_SAFE_INTEGER - 1,
        updatedAt: "2026-11-20T02:00:00.000Z",
        data: {
          kind: "run",
          date: "2026-11-20",
          minutes: 31,
          distanceKm: 5.2,
          notes: "",
          planSessionId: "00000000-0000-4000-8000-0000000000c1",
        },
      },
      ...contractSixteenRecords.slice(2),
    ]);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    // Each older copy follows the build that reads it.
    for (const [version, maximum] of [
      [3, 6],
      [4, 7],
      [5, 8],
      [6, 10],
      [7, 16],
      [8, 18],
    ] as const) {
      const records = copy(version);
      expect(records.map(({ data }) => requiredContract(data) <= maximum)).toEqual([true, true, true, true]);
      expect(records.map(({ id }) => id)).toEqual(contractSixteenRecords.map(({ id }) => id));
      // Fitness stores 16, which builds that declare 17 or 18 read as it is.
      expect(rows(`contracts_v${version}`)).toEqual([{ owner, contract: Math.min(maximum, 16) }]);
    }

    // The older build reads its queue, now empty, and exports this
    // build's queue from the current marker with its typed values.
    const typed = Object.fromEntries(
      (
        sqlite
          .query(
            "SELECT key, value FROM drafts WHERE owner = ? AND key NOT IN ('fitness:records:v2', 'fitness:records:v3', 'fitness:records:v4', 'fitness:records:v5', 'fitness:records:v6', 'fitness:records:v7', 'fitness:records:v8')",
          )
          .all(owner) as { key: string; value: string }[]
      ).map(({ key, value }) => [key, value]),
    );
    expect(Object.keys(typed)).toEqual([recordsMarker]);
    expect(JSON.parse(typed[recordsMarker] ?? "").pending).toEqual([queued]);
    expect(rows("drafts")).toContainEqual({
      owner,
      key: "fitness:records:v6",
      value: JSON.stringify({ note: "Changes a newer bent Fitness build had not saved yet.", pending: [] }),
    });

    // A change the older build queues moves in at the next launch, and
    // the copies stay as they are.
    const older = change(operation(2), 2);
    sqlite.query("INSERT INTO pending_v6 VALUES (?, ?, 2, ?)").run(operation(2), owner, JSON.stringify(older));
    const before = copy(6);
    openTables(db);
    expect(storage.readPending(owner)).toEqual([queued, older]);
    expect(copy(6)).toEqual(before);
    expect(copy(7)).toEqual(contractSixteenRecords);

    // An older build signing out deletes this build's records with its own.
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    for (const version of [3, 4, 5, 6, 7, 8]) expect(rows(`snapshots_v${version}`)).toEqual([]);
  });

  test("later builds that declare 16 keep a copy of contract 17 records they can read, and their queue moves", () => {
    // The tables a later build that declares 16 left: its own records in
    // `snapshots_v7`, a queued change, its marker and the copy for builds
    // that declare 9 to 16.
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v7 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v7 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v7 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v7 VALUES (?, ?)").run(owner, JSON.stringify(contractSixteenRecords));
    sqlite.query("INSERT INTO contracts_v7 VALUES (?, 16)").run(owner);
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO contracts_v6 VALUES (?, 10)").run(owner);
    const queued: Pending = {
      request: { operationId: operation(1), id: settingsId, revision: 9, data: contractSixteenSettings },
      at: 1,
    };
    sqlite.query("INSERT INTO pending_v7 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(queued));
    sqlite
      .query("INSERT INTO drafts VALUES (?, 'fitness:records:v7', ?)")
      .run(owner, JSON.stringify({ pending: [queued] }));
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v6', '')").run(owner);

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(contractSixteenRecords);
    expect(storage.readContract(owner)).toBe(16);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(rows("pending_v7")).toEqual([]);
    expect(rows("drafts")).toContainEqual({
      owner,
      key: "fitness:records:v7",
      value: JSON.stringify({ note: "Changes a newer bent Fitness build had not saved yet.", pending: [] }),
    });

    // A load under contract 17 keeps its fields out of the copy those
    // builds read, and keeps the fields of 16 and earlier.
    storage.writeSnapshot(owner, contractSeventeenRecords, 17);
    expect(storage.readSnapshot(owner)).toEqual(contractSeventeenRecords);
    const copy = (version: number) =>
      JSON.parse(
        String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
      ) as RecordEntry[];
    const [settings, ...others] = copy(7);
    expect(settings).toEqual({
      id: settingsId,
      updatedAt: "2026-11-20T00:00:00.000Z",
      revision: Number.MAX_SAFE_INTEGER - 1,
      data: {
        ...contractSeventeenSettings,
        daysPerWeek: undefined,
        availableEquipment: ["dumbbells"],
        customExercises: contractSeventeenSettings.customExercises?.map((exercise) => ({ ...exercise, equipment: [] })),
      },
    });
    expect(others).toEqual(contractSixteenRecords.slice(1));
    expect(copy(7).map(({ data }) => requiredContract(data))).toEqual([16, 16, 8, 1]);
    expect(rows("contracts_v7")).toEqual([{ owner, contract: 16 }]);
    expect(copy(6).every(({ data }) => requiredContract(data) <= 10)).toBe(true);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);

    // A change the later build queues moves in at the next launch, and the
    // copy stays as it is.
    const older = change(operation(2), 2);
    sqlite.query("INSERT INTO pending_v7 VALUES (?, ?, 2, ?)").run(operation(2), owner, JSON.stringify(older));
    const before = copy(7);
    openTables(db);
    expect(storage.readPending(owner)).toEqual([queued, older]);
    expect(copy(7)).toEqual(before);

    // That build signing out deletes this build's records with its own.
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    for (const version of [3, 4, 5, 6, 7]) expect(rows(`snapshots_v${version}`)).toEqual([]);
  });

  test("builds that declare 17 or 18 keep a copy of contract 19 records without the routines of earlier weeks, and their queue moves", () => {
    // The tables a build that declares 18 left: its own records in
    // `snapshots_v8`, a queued change, its marker and the copies for
    // earlier builds.
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v8 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v8 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v7 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v7 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(owner, JSON.stringify(contractSeventeenRecords));
    sqlite.query("INSERT INTO contracts_v8 VALUES (?, 18)").run(owner);
    sqlite.query("INSERT INTO snapshots_v7 VALUES (?, ?)").run(owner, JSON.stringify(contractSixteenRecords));
    sqlite.query("INSERT INTO contracts_v7 VALUES (?, 16)").run(owner);
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO contracts_v6 VALUES (?, 10)").run(owner);
    const queued: Pending = {
      request: { operationId: operation(1), id: settingsId, revision: 10, data: contractSeventeenSettings },
      at: 1,
    };
    sqlite.query("INSERT INTO pending_v8 VALUES (?, ?, 1, ?)").run(operation(1), owner, JSON.stringify(queued));
    sqlite
      .query("INSERT INTO drafts VALUES (?, 'fitness:records:v8', ?)")
      .run(owner, JSON.stringify({ pending: [queued] }));
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v7', '')").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v6', '')").run(owner);

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(contractSeventeenRecords);
    expect(storage.readContract(owner)).toBe(18);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(rows("pending_v8")).toEqual([]);
    expect(rows("drafts")).toContainEqual({
      owner,
      key: "fitness:records:v8",
      value: JSON.stringify({ note: "Changes a newer bent Fitness build had not saved yet.", pending: [] }),
    });

    // A load under contract 19 keeps the routines of earlier weeks out of
    // the copy those builds read, and keeps the fields of 18 and earlier.
    storage.writeSnapshot(owner, contractNineteenRecords, 19);
    expect(storage.readSnapshot(owner)).toEqual(contractNineteenRecords);
    const copy = (version: number) =>
      JSON.parse(
        String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
      ) as RecordEntry[];
    const [settings, ...others] = copy(8);
    expect(settings).toEqual({
      id: settingsId,
      updatedAt: "2026-11-20T00:00:00.000Z",
      revision: Number.MAX_SAFE_INTEGER - 1,
      data: {
        ...contractNineteenSettings,
        planHistory: [
          ...(contractSeventeenSettings.planHistory ?? []),
          { until: "2026-11-17", schedule: contractSeventeenSettings.schedule },
        ],
      },
    });
    expect(settings?.data.kind === "settings" && settings.data.planHistory?.some((week) => "routines" in week)).toBe(
      false,
    );
    // Records without the field keep their revision, so their edits sync.
    expect(others).toEqual(contractSeventeenRecords.slice(1));
    expect(copy(8).map(({ data }) => requiredContract(data))).toEqual([17, 16, 8, 1]);
    expect(z.array(recordSchema).parse(copy(8))).toEqual(copy(8));
    expect(rows("contracts_v8")).toEqual([{ owner, contract: 18 }]);
    expect(copy(7).every(({ data }) => requiredContract(data) <= 16)).toBe(true);
    expect(rows("contracts_v7")).toEqual([{ owner, contract: 16 }]);
    expect(copy(6).every(({ data }) => requiredContract(data) <= 10)).toBe(true);

    // A change the build that declares 18 queues moves in at the next
    // launch, and the copy stays as it is.
    const older = change(operation(2), 2);
    sqlite.query("INSERT INTO pending_v8 VALUES (?, ?, 2, ?)").run(operation(2), owner, JSON.stringify(older));
    const before = copy(8);
    openTables(db);
    expect(storage.readPending(owner)).toEqual([queued, older]);
    expect(copy(8)).toEqual(before);

    // That build signing out deletes this build's records with its own.
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    for (const version of [3, 4, 5, 6, 7, 8]) expect(rows(`snapshots_v${version}`)).toEqual([]);
  });

  test("a settings save made from a copy for earlier builds keeps the routines Fitness kept", () => {
    const { db, sqlite } = device();
    openTables(db);
    tableStorage(() => db).writeSnapshot(owner, contractNineteenRecords, 19);
    // The copies for builds that declare 16 to 18 keep plan history.
    for (const version of [7, 8]) {
      const [stored] = JSON.parse(
        String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
      ) as RecordEntry[];
      if (stored?.data.kind !== "settings") throw Error("The copy keeps settings first.");
      // An earlier build edits the goal from its copy, and a current build
      // sends that change from its queue once Fitness stores 19.
      const edited = { ...stored.data, goal: "Run a half marathon" };
      const saved = withSaveHistory(edited, contractNineteenSettings, 19, new Date("2026-11-20T00:00:00Z"), {
        queued: true,
      });
      if (saved.kind !== "settings") throw Error("Settings stay settings.");
      // Fitness keeps the earlier weeks it stored, routines and all, so
      // earlier strength days keep their routine.
      expect(saved.planHistory).toEqual(contractNineteenSettings.planHistory);
      expect(saved.planChangedOn).toBe(contractNineteenSettings.planChangedOn);
      expect(routinesOn(saved, "2026-11-17")).toEqual(contractNineteenSettings.routines.slice(0, 1));
      expect(saved.goal).toBe("Run a half marathon");
    }
  });

  test("a snapshot builds that declare 9 to 16 save in snapshots_v6 leaves the later copies for 16 to 18 as they are", () => {
    const { db, sqlite, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, contractNineteenRecords, 19);
    const later = rows("snapshots_v7");
    const latest = rows("snapshots_v8");
    // An earlier build that declares 16 then loads and saves its own records.
    sqlite
      .query("UPDATE snapshots_v6 SET records = ? WHERE owner = ?")
      .run(JSON.stringify(contractSixteenRecords), owner);
    sqlite.query("UPDATE contracts_v6 SET contract = 16 WHERE owner = ?").run(owner);
    openTables(db);
    expect(rows("snapshots_v7")).toEqual(later);
    expect(rows("contracts_v7")).toEqual([{ owner, contract: 16 }]);
    expect(rows("snapshots_v8")).toEqual(latest);
    expect(rows("contracts_v8")).toEqual([{ owner, contract: 18 }]);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    const copy = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v6 WHERE owner = ?").values(owner)[0]?.[0]),
    ) as RecordEntry[];
    expect(copy.every(({ data }) => requiredContract(data) <= 10)).toBe(true);
  });

  test("an account that builds that declare 9 to 16 kept gets a copy for later builds that declare 16 to 18 when this build opens", () => {
    const { db, sqlite, rows } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, ?)").run(owner, JSON.stringify(contractSixteenRecords));
    sqlite.query("INSERT INTO contracts_v6 VALUES (?, 16)").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v6', '')").run(owner);

    openTables(db);
    // A later build that declares 16 installed before this build loads
    // reads every record the earlier build saved.
    expect(rows("snapshots_v7")).toEqual([{ owner, records: JSON.stringify(contractSixteenRecords) }]);
    expect(rows("contracts_v7")).toEqual([{ owner, contract: 16 }]);
    expect(rows("snapshots_v8")).toEqual([{ owner, records: JSON.stringify(contractSixteenRecords) }]);
    expect(rows("contracts_v8")).toEqual([{ owner, contract: 16 }]);
    const copy = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v6 WHERE owner = ?").values(owner)[0]?.[0]),
    ) as RecordEntry[];
    expect(copy.every(({ data }) => requiredContract(data) <= 10)).toBe(true);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
  });

  test("copies for earlier builds name the load type of each exercise contract 17 added", () => {
    const { db, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const wallSit = {
      id: "wall-sit",
      name: "Wall sit",
      sets: 1,
      min: 20,
      max: 45,
      mode: "seconds",
      side: false,
      rest: 90,
    } as const;
    const inclinePushUp = {
      id: "incline-push-up",
      name: "Incline push-up",
      sets: 1,
      min: 8,
      max: 15,
      mode: "reps",
      side: false,
      rest: 90,
    } as const;
    const settings = {
      ...contractSixteenSettings,
      routines: [{ id: "00000000-0000-4000-8000-00000000017a", name: "Home", exercises: [wallSit, inclinePushUp] }],
    };
    const set = { loadKg: 0, value: 30, right: null, done: true, skipped: false, rir: 2, controlled: true };
    const workout = {
      kind: "workout",
      date: "2026-11-20",
      routineId: "00000000-0000-4000-8000-00000000017a",
      name: "Home",
      startedAt: "2026-11-20T07:00:00.000Z",
      finishedAt: "2026-11-20T07:30:00.000Z",
      exercises: [{ prescription: wallSit, sets: [set] }],
      notes: "",
      restUntil: null,
    } as const;
    const records = z.array(recordSchema).parse([
      { id: settingsId, revision: 10, updatedAt: "2026-11-20T00:00:00.000Z", data: settings },
      { id: "00000000-0000-4000-8000-00000000017b", revision: 1, updatedAt: "2026-11-20T00:00:00.000Z", data: workout },
    ]);
    storage.writeSnapshot(owner, records, 17);
    expect(storage.readSnapshot(owner)).toEqual(records);
    for (const version of [6, 7]) {
      const [savedSettings, savedWorkout] = JSON.parse(
        String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
      ) as RecordEntry[];
      expect(savedSettings?.data.kind === "settings" && savedSettings.data.routines[0]?.exercises).toEqual([
        { ...wallSit, load: "bodyweight" },
        { ...inclinePushUp, load: "bodyweight" },
      ]);
      expect(savedWorkout?.data.kind === "workout" && savedWorkout.data.exercises[0]?.prescription).toEqual({
        ...wallSit,
        load: "bodyweight",
      });
    }
  });

  test("copies for earlier builds replace a load type the catalogue overrides on an exercise contract 17 added", () => {
    const { db, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const wallSit = {
      id: "wall-sit",
      name: "Wall sit",
      sets: 1,
      min: 20,
      max: 45,
      mode: "seconds",
      side: false,
      rest: 90,
      load: "dumbbell",
    } as const;
    const settings = {
      ...contractSixteenSettings,
      routines: [{ id: "00000000-0000-4000-8000-00000000017a", name: "Home", exercises: [wallSit] }],
    };
    storage.writeSnapshot(
      owner,
      [{ id: settingsId, revision: 10, updatedAt: "2026-11-20T00:00:00.000Z", data: settingsSchema.parse(settings) }],
      17,
    );
    const [copy] = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v7 WHERE owner = ?").values(owner)[0]?.[0]),
    ) as RecordEntry[];
    expect(copy?.data.kind === "settings" && copy.data.routines[0]?.exercises).toEqual([
      { ...wallSit, load: "bodyweight" },
    ]);
  });

  test("load types that fit once a copy leaves out the newer fields are kept", () => {
    const { db, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const pushUp = {
      id: "push-up",
      name: "Push-up",
      sets: 1,
      min: 8,
      max: 15,
      mode: "reps",
      side: false,
      rest: 90,
    } as const;
    const inclinePushUp = { ...pushUp, id: "incline-push-up", name: "Incline push-up" };
    const routine = { id: "00000000-0000-4000-8000-00000000017a", name: "Home", exercises: [inclinePushUp] };
    const filler = { ...routine, exercises: Array.from({ length: 15 }, () => pushUp) };
    const extraSessions: Record<string, unknown[]> = {};
    const base = { ...contractSixteenSettings, daysPerWeek: 4, routines: [routine], extraSessions, limitations: "" };
    const size = (settings: object) =>
      JSON.stringify({ ...settings, planHistory: undefined, planChangedOn: undefined, droppedStrengthDays: undefined })
        .length;
    const limit = 4.5 * 1024 * 1024 - 1024;
    let day = 0;
    // Added sessions on enough days to bring the plan within 750 bytes of the limit.
    const fill = (sessionRoutine: typeof routine, room: number) => {
      const before = size(base);
      const add = () => {
        extraSessions[new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10)] = [
          { type: "strength", id: `00000000-0000-4000-9000-${String(day).padStart(12, "0")}`, routine: sessionRoutine },
        ];
        day += 1;
      };
      add();
      const each = size(base) - before + 1;
      for (let left = Math.floor((limit - room - size(base)) / each); left > 0; left -= 1) add();
    };
    fill(filler, 3_000);
    fill({ ...routine, exercises: [pushUp] }, 500);
    // Ten bytes under the limit: the load type alone would pass it, but
    // leaving out daysPerWeek makes room for it.
    const settings = settingsSchema.parse({ ...base, limitations: "x".repeat(limit - 10 - size(base)) });
    expect(size(settings)).toBe(limit - 10);
    expect(
      settingsFit({ ...settings, routines: [{ ...routine, exercises: [{ ...inclinePushUp, load: "bodyweight" }] }] }),
    ).toBe(false);
    storage.writeSnapshot(
      owner,
      [{ id: settingsId, revision: 10, updatedAt: "2026-11-20T00:00:00.000Z", data: settings }],
      17,
    );
    for (const version of [6, 7]) {
      const [copy] = z
        .array(recordSchema)
        .parse(
          JSON.parse(
            String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
          ),
        );
      expect(copy?.data.kind === "settings" && copy.data.routines[0]?.exercises).toEqual([
        { ...inclinePushUp, load: "bodyweight" },
      ]);
    }
  });

  test("a plan near the size limit keeps a copy earlier builds can open, without the added load types", () => {
    const { db, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const wallSit = {
      id: "wall-sit",
      name: "Wall sit",
      sets: 1,
      min: 20,
      max: 45,
      mode: "seconds",
      side: false,
      rest: 90,
    } as const;
    const routine = {
      id: "00000000-0000-4000-8000-00000000017a",
      name: "Home",
      exercises: Array.from({ length: 15 }, () => wallSit),
    };
    const session = (day: number, index: number) => ({
      type: "strength" as const,
      id: `00000000-0000-4000-8${String(day).padStart(3, "0")}-${String(index).padStart(12, "0")}`,
      routine,
    });
    // Added sessions on enough days to bring the plan just under the limit.
    const extraSessions: Record<string, unknown[]> = {};
    const base = { ...contractSixteenSettings, extraSessions };
    for (let day = 0; JSON.stringify(base).length < 4.5 * 1024 * 1024 - 30_000; day += 1)
      extraSessions[new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10)] = Array.from(
        { length: 7 },
        (_, i) => session(day, i),
      );
    const settings = settingsSchema.parse(base);
    storage.writeSnapshot(
      owner,
      [{ id: settingsId, revision: 10, updatedAt: "2026-11-20T00:00:00.000Z", data: settings }],
      17,
    );
    for (const version of [6, 7]) {
      const copy = z
        .array(recordSchema)
        .parse(
          JSON.parse(
            String(sqlite.query(`SELECT records FROM snapshots_v${version} WHERE owner = ?`).values(owner)[0]?.[0]),
          ),
        );
      const saved = copy[0]?.data.kind === "settings" ? copy[0].data : undefined;
      expect(Object.values(saved?.extraSessions ?? {})[0]?.[0]).toEqual(session(0, 0));
    }
  });

  test("reopening keeps the snapshot an earlier build saved since, as a copy it can read", () => {
    const { db, sqlite, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    // This build opens an account with no records yet.
    storage.writeSnapshot(owner, [], 16);
    expect(rows("snapshots_v6")).toEqual([{ owner, records: "[]" }]);
    // The build that declares 16 then saves a first plan in its own tables.
    sqlite
      .query("UPDATE snapshots_v6 SET records = ? WHERE owner = ?")
      .run(JSON.stringify(contractSixteenRecords), owner);
    sqlite.query("UPDATE contracts_v6 SET contract = 16 WHERE owner = ?").run(owner);
    sqlite.query("INSERT OR IGNORE INTO drafts VALUES (?, 'fitness:records:v6', '')").run(owner);

    // This build opens again offline, keeping its own snapshot.
    openTables(db);
    expect(storage.readSnapshot(owner)).toEqual([]);
    const copy = JSON.parse(
      String(sqlite.query("SELECT records FROM snapshots_v6 WHERE owner = ?").values(owner)[0]?.[0]),
    ) as RecordEntry[];
    expect(copy.map(({ id }) => id)).toEqual(contractSixteenRecords.map(({ id }) => id));
    expect(copy.every(({ data }) => requiredContract(data) <= 10)).toBe(true);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    expect(rows("snapshots_v5")).toHaveLength(1);
  });

  test("builds that declare 9 to 16 keep a snapshot without settings, before and after a load", () => {
    const { db, sqlite, rows } = device();
    // The build that declares 16 loaded an account before onboarding.
    sqlite.exec(`
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, '[]')").run(owner);
    sqlite.query("INSERT INTO contracts_v6 VALUES (?, 16)").run(owner);
    sqlite.query("INSERT INTO drafts VALUES (?, 'fitness:records:v6', '')").run(owner);

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual([]);
    expect(rows("snapshots_v6")).toEqual([{ owner, records: "[]" }]);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    // A load before onboarding keeps it too, so those builds open
    // onboarding offline. Builds before 9 get no copy.
    storage.writeSnapshot(owner, [], 16);
    expect(rows("snapshots_v6")).toEqual([{ owner, records: "[]" }]);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    for (const version of [3, 4, 5]) expect(rows(`snapshots_v${version}`)).toEqual([]);
  });

  test("a load keeps contract 16 records out of every older copy, and earlier records as they are", () => {
    const { db, sqlite, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const copy = () =>
      JSON.parse(
        String(sqlite.query("SELECT records FROM snapshots_v6 WHERE owner = ?").values(owner)[0]?.[0]),
      ) as RecordEntry[];
    storage.writeSnapshot(owner, records, 10);
    expect(copy()).toEqual(records);
    expect(rows("contracts_v6")).toEqual([{ owner, contract: 10 }]);
    storage.writeSnapshot(owner, contractSixteenRecords, 16);
    expect(storage.readSnapshot(owner)).toEqual(contractSixteenRecords);
    expect(copy().every(({ data }) => requiredContract(data) <= 10)).toBe(true);
    // Records without newer fields keep their revision, so their edits sync.
    expect(copy().map(({ revision }) => revision)).toEqual([
      Number.MAX_SAFE_INTEGER - 1,
      Number.MAX_SAFE_INTEGER - 1,
      1,
      1,
    ]);
    expect(z.array(recordSchema).parse(copy())).toEqual(copy());
    storage.acknowledge(owner, operation(1), contractSixteenRecords, 16);
    expect(copy().every(({ data }) => requiredContract(data) <= 10)).toBe(true);
    expect(rows("snapshots_v7")).toHaveLength(1);
  });

  test("each copy leaves out the fields of every contract after the one its builds read", () => {
    for (const maximum of [6, 7, 8, 10, 15, 16, 17, 18]) {
      for (const { data } of contractNineteenRecords) {
        const readable = readableBy(maximum, data);
        expect(requiredContract(readable)).toBeLessThanOrEqual(maximum);
        // A record without those fields stays the same object.
        expect(readableBy(maximum, readable)).toBe(readable);
      }
    }
    expect(readableBy(16, contractSixteenSettings)).toBe(contractSixteenSettings);
    expect(readableBy(17, contractSeventeenSettings)).toBe(contractSeventeenSettings);
    expect(readableBy(18, contractSeventeenSettings)).toBe(contractSeventeenSettings);
    expect(readableBy(19, contractNineteenSettings)).toBe(contractNineteenSettings);
    expect(readableBy(18, contractNineteenSettings)).toEqual({
      ...contractNineteenSettings,
      planHistory: contractNineteenSettings.planHistory?.map((week) => ({ ...week, routines: undefined })),
    });
  });

  test("the fields of every records contract this build declares are checked", () => {
    // A records contract that adds record fields needs this build's tables
    // to move to a new generation, with `snapshots_v9` as a copy that
    // leaves them out. Check the contract's fields, add them to a fixture
    // like the contract 19 one and to `withoutFieldsOf`, then raise
    // `fieldsCheckedThrough`.
    expect(fieldsCheckedThrough).toBe(appContract);
    const fieldContracts = contractNineteenRecords.map(({ data }) => requiredContract(data));
    expect(Math.max(...fieldContracts)).toBe(19);
  });

  test("a fresh install keeps records, queued changes and the stored contract in its own tables", () => {
    const { db, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readContract(owner)).toBeNull();
    storage.writeSnapshot(owner, records, 5);
    storage.addPending(owner, change(operation(2), 2));
    storage.addPending(owner, change(operation(1), 1));
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(5);
    expect(storage.readPending(owner).map((p) => p.request.operationId)).toEqual([operation(1), operation(2)]);
    storage.acknowledge(owner, operation(1), []);
    expect(storage.readSnapshot(owner)).toEqual([]);
    expect(storage.readPending(owner)).toHaveLength(1);
    storage.removePending(owner, operation(2));
    expect(storage.readPending(owner)).toEqual([]);
    // Nothing goes where builds before contract 5 look.
    const tables = rows("sqlite_master").map((row) => (row as { name: string }).name);
    expect(tables).not.toContain("snapshots");
    expect(tables).not.toContain("pending");
  });

  test("opening copies an older build's snapshot and moves its queue in", () => {
    const { sqlite, db, rows } = device();
    olderBuild(sqlite, [change(operation(1), 1), change(operation(2), 2)]);
    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readPending(owner).map((p) => p.request.operationId)).toEqual([operation(1), operation(2)]);
    // The older build keeps a snapshot it can open with, and nothing to send.
    expect(olderSnapshot(sqlite)).toEqual(records);
    expect(rows("pending")).toEqual([]);
    // Drafts and this iPhone's settings stay where every build reads them,
    // with the marker that this build keeps the account's records.
    expect(rows("drafts").map((row) => (row as { key: string }).key)).toEqual([recordsMarker, "typed"]);
    expect(tableDrafts(() => db).all(owner)).toEqual({ typed: "12" });
    expect(rows("device")).toEqual([{ key: "reminders", value: "on" }]);
  });

  test("an older build's snapshot never replaces this build's, and its queue still moves", () => {
    const { sqlite, db, rows } = device();
    olderBuild(sqlite, [change(operation(1), 1)]);
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, [], 5);
    storage.acknowledge(owner, operation(1), []);
    openTables(db);
    expect(storage.readSnapshot(owner)).toEqual([]);
    expect(storage.readPending(owner)).toEqual([]);

    // An older build installed over this one loads other records and
    // queues a change, then this build is installed again.
    const other = [{ ...records[0], revision: 4 }] as RecordEntry[];
    olderBuild(sqlite, [change(operation(3), 3)], other);
    openTables(db);
    // Its change reaches this build; its snapshot waits for the next load.
    expect(storage.readPending(owner).map((p) => p.request.operationId)).toEqual([operation(3)]);
    expect(storage.readSnapshot(owner)).toEqual([]);
    expect(olderSnapshot(sqlite)).toEqual(other);
    expect(rows("pending")).toEqual([]);
  });

  test("while Fitness stores a contract below 5, each snapshot is kept for older builds too", () => {
    // A fresh install, with no table of an older build's yet.
    const { sqlite, db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    expect(olderSnapshot(sqlite)).toBeNull();
    storage.writeSnapshot(owner, records, 4);
    // An older build's own query finds it.
    expect(olderSnapshot(sqlite)).toEqual(records);
    // Saves acknowledged under contract 4 keep it current too.
    const saved = [{ ...records[0], revision: 2 }] as RecordEntry[];
    storage.addPending(owner, change(operation(1), 1));
    storage.acknowledge(owner, operation(1), saved);
    expect(olderSnapshot(sqlite)).toEqual(saved);

    // From contract 5 on, the copy stops and the last one stays.
    const raised = [{ ...records[0], revision: 3 }] as RecordEntry[];
    storage.writeSnapshot(owner, raised, 5);
    expect(storage.readSnapshot(owner)).toEqual(raised);
    expect(olderSnapshot(sqlite)).toEqual(saved);
    storage.addPending(owner, change(operation(2), 2));
    storage.acknowledge(owner, operation(2), [{ ...records[0], revision: 4 }] as RecordEntry[]);
    expect(olderSnapshot(sqlite)).toEqual(saved);
    // Signing out deletes it.
    forgetAccountIn(db, owner);
    expect(olderSnapshot(sqlite)).toBeNull();
  });

  test("a saved change's copy for older builds follows the contract its reply names", () => {
    const { sqlite, db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    // Loaded while Fitness stores contract 4.
    storage.writeSnapshot(owner, records, 4);
    expect(olderSnapshot(sqlite)).toEqual(records);
    // Then raised: the reply carries records stored under contract 5.
    const raised = [{ ...records[0], revision: 7 }] as RecordEntry[];
    storage.addPending(owner, change(operation(1), 1));
    storage.acknowledge(owner, operation(1), raised, 5);
    expect(storage.readSnapshot(owner)).toEqual(raised);
    expect(storage.readContract(owner)).toBe(5);
    expect(olderSnapshot(sqlite)).toEqual(records);
    // A reply naming contract 4, or none, from a release before the field,
    // keeps the copy current.
    const other = device();
    openTables(other.db);
    const otherStorage = tableStorage(() => other.db);
    otherStorage.writeSnapshot(owner, records, 4);
    for (const contract of [4, undefined]) {
      const saved = [{ ...records[0], revision: contract ?? 9 }] as RecordEntry[];
      otherStorage.addPending(owner, change(operation(2), 2));
      otherStorage.acknowledge(owner, operation(2), saved, contract);
      expect(olderSnapshot(other.sqlite)).toEqual(saved);
    }
    expect(otherStorage.readContract(owner)).toBe(4);
  });

  test("an older build installed over this one opens with the copy, or shows its update message, never a spinner", async () => {
    // Builds before contract 5, with their own storage queries and engine,
    // against a Fitness that asks them to update.
    const older = (sqlite: SQLite) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS snapshots (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pending (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      `);
      const storage: OlderStorage = {
        readSnapshot: (o) => {
          const row = sqlite.query("SELECT records FROM snapshots WHERE owner = ?").get(o) as {
            records: string;
          } | null;
          return row ? (JSON.parse(row.records) as RecordEntry[]) : null;
        },
        writeSnapshot: () => undefined,
        readPending: () => [],
        addPending: () => undefined,
        removePending: () => undefined,
        acknowledge: () => undefined,
      };
      return new OlderEngine({
        owner,
        storage,
        transport: {
          load: async () => {
            throw new Error(
              "Update bent Fitness to the latest version to keep syncing. Changes on this iPhone stay queued until then.",
            );
          },
          save: async () => {
            throw new Error("Update bent Fitness to the latest version to keep syncing.");
          },
        },
      });
    };
    // What the older build shows, as its App decides it.
    const screen = (state: ReturnType<OlderEngine["getState"]>) => {
      if (!state.ready) return state.error || !state.online ? "update message" : "opening";
      if (!state.settings) return state.loaded || !state.online ? "onboarding" : "spinner";
      return "plan";
    };

    // Set up before the raise: the copy holds the settings, so it opens.
    const set = device();
    openTables(set.db);
    tableStorage(() => set.db).writeSnapshot(owner, records, 4);
    const opened = older(set.sqlite);
    await opened.start();
    expect(screen(opened.getState())).toBe("plan");

    // A snapshot without settings, as before onboarding, leaves no copy.
    const empty = device();
    openTables(empty.db);
    const storage = tableStorage(() => empty.db);
    storage.writeSnapshot(owner, records, 4);
    storage.writeSnapshot(owner, [], 4);
    expect(olderSnapshot(empty.sqlite)).toBeNull();
    const updating = older(empty.sqlite);
    await updating.start();
    expect(screen(updating.getState())).toBe("update message");
    // A copy of `[]` would have kept it on the spinner.
    empty.sqlite.query("INSERT INTO snapshots (owner, records) VALUES (?, '[]')").run(owner);
    const trapped = older(empty.sqlite);
    await trapped.start();
    expect(screen(trapped.getState())).toBe("spinner");
  });

  test("an account first used after the raise leaves older builds no snapshot", () => {
    const { sqlite, db } = device();
    openTables(db);
    tableStorage(() => db).writeSnapshot(owner, records, 5);
    expect(olderSnapshot(sqlite)).toBeNull();
  });

  test("an older build installed after a raise opens with the snapshot it can read", () => {
    const { sqlite, db } = device();
    olderBuild(sqlite, []);
    openTables(db);
    const storage = tableStorage(() => db);
    // This build loads records that use contract 5.
    const raised = [{ ...records[0], revision: 9 }] as RecordEntry[];
    storage.writeSnapshot(owner, raised, 5);
    // The older build reads its own table, as builds before contract 5 do,
    // and finds its snapshot, so it opens and reaches Settings.
    const row = sqlite.query("SELECT records FROM snapshots WHERE owner = ?").get(owner) as { records: string } | null;
    expect(row ? JSON.parse(row.records) : null).toEqual(records);
    expect(storage.readSnapshot(owner)).toEqual(raised);
  });

  test("moves the contract 5 queue and keeps its snapshot readable after a structured plan is saved", () => {
    const { sqlite, db } = device();
    sqlite.exec(`
      CREATE TABLE snapshots_v2 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v2 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    `);
    sqlite.query("INSERT INTO snapshots_v2 VALUES (?, ?)").run(owner, JSON.stringify(records));
    const queued = change(operation(1), 1);
    sqlite.query("INSERT INTO pending_v2 VALUES (?, ?, ?, ?)").run(operation(1), owner, 1, JSON.stringify(queued));
    sqlite.query("INSERT INTO contracts VALUES (?, 5)").run(owner);
    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(5);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(sqlite.query("SELECT * FROM pending_v2").all()).toEqual([]);

    const run = { name: "Intervals", steps: [{ name: "Warm up", metric: "time", target: 300 }] };
    const data = settingsSchema.parse({
      ...defaultSettings("2026-11-02", "Australia/Brisbane"),
      weeklyRuns: { Monday: run },
    });
    const raised = [{ id: settingsId, revision: 4, updatedAt: "2026-11-21T00:00:00Z", data }];
    storage.writeSnapshot(owner, raised, 6);
    expect(storage.readSnapshot(owner)).toEqual(raised);
    expect(sqlite.query("SELECT records FROM snapshots_v2 WHERE owner = ?").get(owner)).toEqual({
      records: JSON.stringify(records),
    });
    openTables(db);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(storage.readSnapshot(owner)).toEqual(raised);
  });

  test("signing out deletes the account's snapshot, queue, drafts and contract", () => {
    const { sqlite, db, rows } = device();
    olderBuild(sqlite, [change(operation(1), 1)]);
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, records, 5);
    storage.writeSnapshot(other, records, 4);
    storage.addPending(other, change(operation(2), 2));
    forgetAccountIn(db, owner);
    expect(storage.readSnapshot(owner)).toBeNull();
    // The older build's snapshot copy goes too.
    expect(olderSnapshot(sqlite)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readContract(owner)).toBeNull();
    expect(new Set(rows("drafts").map((row) => (row as { owner: string }).owner))).toEqual(new Set([other]));
    // Other accounts and this iPhone's settings stay.
    expect(storage.readSnapshot(other)).toEqual(records);
    expect(storage.readPending(other)).toHaveLength(1);
    expect(storage.readContract(other)).toBe(4);
    expect(rows("device")).toEqual([{ key: "reminders", value: "on" }]);
  });

  test("a fresh install's mirrors cannot bring back an account after an older build signs out", () => {
    const { db, rows, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, records, 4);
    expect(rows("snapshots_v2")).toHaveLength(1);
    // Sign out in the contract-4 build, which knows only its own snapshot and the shared drafts.
    sqlite.query("DELETE FROM snapshots WHERE owner = ?").run(owner);
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    openTables(db);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readContract(owner)).toBeNull();
    expect(rows("snapshots_v2")).toEqual([]);
    expect(rows("drafts")).toEqual([]);
  });

  test("an older build signing out deletes this build's records for the account", () => {
    const { sqlite, db, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, records, 5);
    storage.addPending(owner, change(operation(1), 1));
    storage.writeSnapshot(other, records, 4);
    tableDrafts(() => db).set(owner, "typed", "12");
    // An older build's sign-out, as builds before records contract 5 run it.
    olderBuild(sqlite, []);
    sqlite.transaction(() => {
      for (const table of ["snapshots", "pending", "drafts"])
        sqlite.query(`DELETE FROM ${table} WHERE owner = ?`).run(owner);
    })();
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readContract(owner)).toBeNull();
    // Other accounts keep theirs.
    expect(storage.readSnapshot(other)).toEqual(records);
    expect(storage.readContract(other)).toBe(4);
    expect(rows("drafts")).toEqual([
      { owner: other, key: "fitness:records:v2", value: expect.any(String) },
      { owner: other, key: "fitness:records:v3", value: expect.any(String) },
      { owner: other, key: "fitness:records:v4", value: expect.any(String) },
      { owner: other, key: "fitness:records:v5", value: expect.any(String) },
      { owner: other, key: "fitness:records:v6", value: expect.any(String) },
      { owner: other, key: "fitness:records:v7", value: expect.any(String) },
      { owner: other, key: "fitness:records:v8", value: expect.any(String) },
      { owner: other, key: recordsMarker, value: expect.any(String) },
    ]);
  });

  test("opening deletes records kept for an account whose marker is gone, and keeps newer drafts", () => {
    const { sqlite, db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    storage.writeSnapshot(owner, records, 5);
    storage.addPending(owner, change(operation(1), 1));
    // The marker went without its trigger, as in a database copied without it.
    sqlite.exec("DROP TRIGGER forget_records_v9");
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    tableDrafts(() => db).set(owner, "typed", "12");
    openTables(db);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readContract(owner)).toBeNull();
    expect(tableDrafts(() => db).all(owner)).toEqual({ typed: "12" });
    // The trigger is back for the next sign-out.
    storage.writeSnapshot(owner, records, 5);
    sqlite.query("DELETE FROM drafts WHERE owner = ?").run(owner);
    expect(storage.readSnapshot(owner)).toBeNull();
  });

  test("an older build's export of pending changes includes the changes this build queued", () => {
    const { sqlite, db } = device();
    olderBuild(sqlite, [change(operation(1), 1)]);
    openTables(db);
    const storage = tableStorage(() => db);
    storage.addPending(owner, change(operation(2), 2));
    storage.addPending(owner, change(operation(3), 3));
    storage.acknowledge(owner, operation(2), records);
    storage.addPending(owner, change(operation(4), 4));
    storage.removePending(owner, operation(4));
    // An older build's export, as builds before records contract 5 make it:
    // its own queue, which is empty here, and every draft.
    const typed = Object.fromEntries(
      sqlite
        .query("SELECT key, value FROM drafts WHERE owner = ? ORDER BY key")
        .all(owner)
        .map((row) => {
          const { key, value } = row as { key: string; value: string };
          return [key, value];
        }),
    );
    const exported = JSON.parse(JSON.stringify({ format: "fitness-pending-v1", pending: [], typed }, null, 2)) as {
      typed: Record<string, string>;
    };
    expect(Object.keys(exported.typed)).toEqual([
      "fitness:records:v2",
      "fitness:records:v3",
      "fitness:records:v4",
      "fitness:records:v5",
      "fitness:records:v6",
      "fitness:records:v7",
      "fitness:records:v8",
      recordsMarker,
      "typed",
    ]);
    const marker = JSON.parse(exported.typed[recordsMarker] ?? "") as { note: string; pending: Pending[] };
    expect(marker.note).toBe("Changes a newer bent Fitness build had not saved yet.");
    expect(marker.pending).toEqual([change(operation(1), 1), change(operation(3), 3)]);
    expect(marker.pending).toEqual(storage.readPending(owner));
    // This build never counts or exports the marker as a typed value.
    expect(tableDrafts(() => db).all(owner)).toEqual({ typed: "12" });
  });

  test("a change waiting for a load is kept in the queue and the marker, and the load removes it with its snapshot", () => {
    const { db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    storage.addPending(owner, change(operation(1), 1));
    storage.addPending(owner, change(operation(2), 2));
    const held = { ...change(operation(1), 1), acknowledgedAt: 50 };
    storage.updatePending(owner, held);
    expect(storage.readPending(owner)).toEqual([held, change(operation(2), 2)]);
    const marker = () =>
      (
        JSON.parse(
          (
            db.getFirstSync("SELECT value FROM drafts WHERE owner = ? AND key = ?", owner, recordsMarker) as {
              value: string;
            }
          ).value,
        ) as { pending: Pending[] }
      ).pending;
    expect(marker()).toEqual([held, change(operation(2), 2)]);
    storage.writeSnapshot(owner, records, 5, [operation(1)]);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readPending(owner)).toEqual([change(operation(2), 2)]);
    expect(marker()).toEqual([change(operation(2), 2)]);
  });

  test("this build's drafts leave out the marker and can't remove it", () => {
    const { db, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    storage.addPending(owner, change(operation(1), 1));
    drafts.set(owner, "typed", "12");
    expect(drafts.get(owner, "typed")).toBe("12");
    expect(drafts.all(owner)).toEqual({ typed: "12" });
    drafts.remove(owner, "typed");
    drafts.remove(owner, recordsMarker);
    expect(drafts.all(owner)).toEqual({});
    expect(rows("drafts").map((row) => (row as { key: string }).key)).toEqual([recordsMarker]);
    expect(storage.readPending(owner)).toHaveLength(1);
  });

  test("draft changes applied together are kept together or not at all", () => {
    const { db } = device();
    openTables(db);
    const drafts = tableDrafts(() => db);
    drafts.set(owner, "older", "8");
    drafts.apply(owner, { newer: "9", older: null });
    expect(drafts.all(owner)).toEqual({ newer: "9" });
    let writes = 0;
    const failing: Database = {
      ...db,
      runSync: (source, ...params) => {
        if (++writes === 2) throw new Error("disk I/O error");
        return db.runSync(source, ...params);
      },
    };
    expect(() => tableDrafts(() => failing).apply(owner, { kept: "9", newer: null })).toThrow("disk I/O error");
    expect(drafts.all(owner)).toEqual({ newer: "9" });
  });

  test("the database is kept only once its tables are set up, and set up again after a failure", () => {
    const opened: string[] = [];
    let fail = true;
    const database = preparedDatabase(
      () => {
        const name = `handle-${opened.length + 1}`;
        opened.push(name);
        return name;
      },
      () => {
        if (fail) throw new Error("disk I/O error");
      },
      (db) => opened.push(`closed ${db}`),
    );
    expect(() => database()).toThrow("disk I/O error");
    expect(opened).toEqual(["handle-1", "closed handle-1"]);
    fail = false;
    expect(database()).toBe("handle-3");
    expect(database()).toBe("handle-3");
    expect(opened).toEqual(["handle-1", "closed handle-1", "handle-3"]);
  });
});
