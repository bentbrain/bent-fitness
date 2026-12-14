import { Database as SQLite } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { defaultSettings, settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import { forgetAccountIn, openTables, preparedDatabase, tableDrafts, tableStorage } from "../src/data/tables";
import type { Database } from "../src/data/tables";
import type { Pending } from "../src/data/sync-engine";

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
  const tableNames = () =>
    (sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
      (r) => r.name,
    );
  const triggerNames = () =>
    (
      sqlite.query("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all() as { name: string }[]
    ).map((r) => r.name);
  return { sqlite, db, rows, tableNames, triggerNames };
}

describe("device storage", () => {
  test("a fresh install keeps records, queued changes and the stored contract in one table set", () => {
    const { db, tableNames, triggerNames } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const queued = change(operation(1), 10);
    storage.writeSnapshot(owner, records, 19);
    storage.addPending(owner, queued);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(storage.readContract(owner)).toBe(19);
    expect(tableNames()).toEqual([
      "contracts_v9",
      "deletion_handoffs",
      "device",
      "drafts",
      "health_cursors",
      "pending_v9",
      "snapshots_v9",
    ]);
    expect(triggerNames()).toEqual([]);
  });

  test("writeSnapshot settles acknowledged changes and updates snapshot and contract together", () => {
    const { db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const first = change(operation(1), 10);
    const second = change(operation(2), 20);
    storage.addPending(owner, first);
    storage.addPending(owner, second);
    storage.writeSnapshot(owner, records, 19, [first.request.operationId]);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(19);
    expect(storage.readPending(owner)).toEqual([second]);
  });

  test("acknowledge removes the operation and updates snapshot and contract", () => {
    const { db } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const queued = change(operation(1), 10);
    storage.addPending(owner, queued);
    storage.acknowledge(owner, queued.request.operationId, records, 19);
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readContract(owner)).toBe(19);
  });

  test("opening migrates an older build's snapshot, queue and contract one-way and drops legacy tables", () => {
    const { db, sqlite, tableNames } = device();
    const queued = change(operation(1), 10);
    sqlite.exec(`
      CREATE TABLE snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v8 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v8 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO pending_v8 VALUES (?, ?, ?, ?)").run(operation(1), owner, 10, JSON.stringify(queued));
    sqlite.query("INSERT INTO contracts_v8 VALUES (?, ?)").run(owner, 18);
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "fitness:records:v8", '{"pending":[]}');
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "typed", "12");

    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(storage.readContract(owner)).toBe(18);
    expect(drafts.all(owner)).toEqual({ typed: "12" });
    expect(tableNames()).not.toContain("snapshots_v8");
    expect(tableNames()).not.toContain("pending_v8");
    expect(tableNames()).not.toContain("contracts_v8");
  });

  test("opening drops legacy triggers before cleaning up marker drafts so existing v9 data stays intact", () => {
    const { db, sqlite, tableNames, triggerNames } = device();
    const queued = change(operation(1), 10);
    sqlite.exec(`
      CREATE TABLE snapshots_v9 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v9 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v9 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
      CREATE TRIGGER forget_records_v9 AFTER DELETE ON drafts WHEN OLD.key = 'fitness:records:v9'
      BEGIN
        DELETE FROM snapshots_v9 WHERE owner = OLD.owner;
        DELETE FROM pending_v9 WHERE owner = OLD.owner;
        DELETE FROM contracts_v9 WHERE owner = OLD.owner;
      END;
    `);
    sqlite.query("INSERT INTO snapshots_v9 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO pending_v9 VALUES (?, ?, ?, ?)").run(operation(1), owner, 10, JSON.stringify(queued));
    sqlite.query("INSERT INTO contracts_v9 VALUES (?, ?)").run(owner, 19);
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(owner, "[]");
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "fitness:records:v9", '{"pending":[]}');
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "typed", "42");

    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(storage.readPending(owner)).toEqual([queued]);
    expect(storage.readContract(owner)).toBe(19);
    expect(drafts.all(owner)).toEqual({ typed: "42" });
    expect(triggerNames()).toEqual([]);
    expect(tableNames()).not.toContain("snapshots_v8");
  });

  test("an older build's snapshot never replaces existing v9 data, and newer legacy generations win over older ones", () => {
    const { db, sqlite } = device();
    const newer: RecordEntry[] = [{ ...records[0]!, revision: 5 }];
    const older: RecordEntry[] = [{ ...records[0]!, revision: 2 }];
    sqlite.exec(`
      CREATE TABLE snapshots_v9 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    sqlite.query("INSERT INTO snapshots_v9 VALUES (?, ?)").run(owner, JSON.stringify(newer));
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(owner, JSON.stringify(older));
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "fitness:records:v9", '{"pending":[]}');
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(other, JSON.stringify(newer));
    sqlite.query("INSERT INTO snapshots_v6 VALUES (?, ?)").run(other, JSON.stringify(older));
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(other, "fitness:records:v8", '{"pending":[]}');
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(other, "fitness:records:v6", '{"pending":[]}');

    openTables(db);
    const storage = tableStorage(() => db);
    expect(storage.readSnapshot(owner)).toEqual(newer);
    expect(storage.readSnapshot(other)).toEqual(newer);
  });

  test("migration discards v9 and v8 rows whose sign-out marker was removed without its trigger", () => {
    const { db, sqlite } = device();
    const queued = change(operation(1), 10);
    sqlite.exec(`
      CREATE TABLE snapshots_v9 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v9 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v9 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
      CREATE TABLE pending_v8 (operation_id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, at INTEGER NOT NULL, item TEXT NOT NULL);
      CREATE TABLE contracts_v8 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
      CREATE TABLE drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    `);
    // owner signed out of an older v9 build (no fitness:records:v9 marker left);
    // its mirror and queue in v8 must not restore it, while newer drafts stay.
    sqlite.query("INSERT INTO snapshots_v9 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite.query("INSERT INTO pending_v9 VALUES (?, ?, ?, ?)").run(operation(1), owner, 10, JSON.stringify(queued));
    sqlite.query("INSERT INTO contracts_v9 VALUES (?, ?)").run(owner, 19);
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(owner, JSON.stringify(records));
    sqlite
      .query("INSERT INTO pending_v8 VALUES (?, ?, ?, ?)")
      .run(operation(3), owner, 15, JSON.stringify(change(operation(3), 15)));
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "fitness:records:v8", '{"pending":[]}');
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "typed", "12");
    // other signed out of a v8 build (no fitness:records:v8 marker left).
    sqlite.query("INSERT INTO snapshots_v8 VALUES (?, ?)").run(other, JSON.stringify(records));
    sqlite
      .query("INSERT INTO pending_v8 VALUES (?, ?, ?, ?)")
      .run(operation(2), other, 20, JSON.stringify(change(operation(2), 20)));
    sqlite.query("INSERT INTO contracts_v8 VALUES (?, ?)").run(other, 18);

    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readContract(owner)).toBeNull();
    expect(drafts.all(owner)).toEqual({ typed: "12" });
    expect(storage.readSnapshot(other)).toBeNull();
    expect(storage.readPending(other)).toEqual([]);
    expect(storage.readContract(other)).toBeNull();
  });

  test("opening removes stray legacy marker drafts even when no legacy tables or triggers remain", () => {
    const { db, sqlite } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    storage.writeSnapshot(owner, records, 19);
    drafts.set(owner, "typed", "7");
    sqlite.query("INSERT INTO drafts VALUES (?, ?, ?)").run(owner, "fitness:records:v8", '{"pending":[]}');

    openTables(db);
    expect(storage.readSnapshot(owner)).toEqual(records);
    expect(drafts.all(owner)).toEqual({ typed: "7" });
  });

  test("signing out deletes the account's snapshot, queue, drafts and contract while keeping other accounts", () => {
    const { db, rows } = device();
    openTables(db);
    const storage = tableStorage(() => db);
    const drafts = tableDrafts(() => db);
    storage.writeSnapshot(owner, records, 19);
    storage.addPending(owner, change(operation(1), 10));
    drafts.set(owner, "typed", "12");
    storage.writeSnapshot(other, records, 19);
    drafts.set(other, "typed", "99");

    db.runSync("INSERT INTO health_cursors VALUES (?,?,?)", owner, "test", "{}");
    forgetAccountIn(db, owner);
    expect(rows("health_cursors")).toEqual([]);
    expect(storage.readSnapshot(owner)).toBeNull();
    expect(storage.readPending(owner)).toEqual([]);
    expect(storage.readContract(owner)).toBeNull();
    expect(drafts.all(owner)).toEqual({});
    expect(storage.readSnapshot(other)).toEqual(records);
    expect(drafts.all(other)).toEqual({ typed: "99" });
    expect(rows("snapshots_v9")).toHaveLength(1);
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
