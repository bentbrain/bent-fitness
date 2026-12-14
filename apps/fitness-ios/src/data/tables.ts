import { z } from "zod";
import { recordSchema } from "@bent/fitness-contracts/domain";
import { pendingSchema } from "./sync-engine";
import type { Pending, SyncStorage } from "./sync-engine";
import type { SignOutRecord } from "../account/session";
import type { CleanupRequest, CleanupRequests } from "../account/sign-out";

type Value = string | number | null;
const rowSchema = z.object({ item: z.string() });
const contractRow = z.object({ contract: z.number().int().positive() });
const nameRow = z.object({ name: z.string() });

/** The synchronous SQLite calls the app makes, as expo-sqlite provides them. */
export type Database = {
  execSync(source: string): void;
  runSync(source: string, ...params: Value[]): unknown;
  getFirstSync(source: string, ...params: Value[]): unknown;
  getAllSync(source: string, ...params: Value[]): unknown[];
  withTransactionSync(task: () => void): void;
};

/**
 * The database `open` returns, kept once `prepare` succeeds on it. When
 * `prepare` fails, the handle is closed and the next call opens and
 * prepares it again, so no caller uses tables that weren't set up.
 */
export function preparedDatabase<T>(open: () => T, prepare: (db: T) => void, close: (db: T) => void) {
  let ready: T | undefined;
  return () => {
    if (ready) return ready;
    const db = open();
    try {
      prepare(db);
    } catch (error) {
      try {
        close(db);
      } catch {
        // The failure that matters is the one rethrown below.
      }
      throw error;
    }
    ready = db;
    return db;
  };
}

/** Legacy per-contract tables from earlier builds, migrated one-way into the current tables. */
const legacyPending = [
  "pending_v8",
  "pending_v7",
  "pending_v6",
  "pending_v5",
  "pending_v4",
  "pending_v3",
  "pending_v2",
  "pending",
] as const;
const legacySnapshots = [
  "snapshots_v8",
  "snapshots_v7",
  "snapshots_v6",
  "snapshots_v5",
  "snapshots_v4",
  "snapshots_v3",
  "snapshots_v2",
  "snapshots",
] as const;
const legacyContracts = [
  "contracts_v8",
  "contracts_v7",
  "contracts_v6",
  "contracts_v5",
  "contracts_v4",
  "contracts_v3",
  "contracts",
] as const;
const legacyTables = [...legacyPending, ...legacySnapshots, ...legacyContracts] as const;
const legacyMarkers = [
  "fitness:records:v2",
  "fitness:records:v3",
  "fitness:records:v4",
  "fitness:records:v5",
  "fitness:records:v6",
  "fitness:records:v7",
  "fitness:records:v8",
  "fitness:records:v9",
] as const;
const v9Marker = "fitness:records:v9";
const markedLegacyGenerations = [
  [["snapshots_v6", "pending_v6", "contracts_v6"], "fitness:records:v6"],
  [["snapshots_v7", "pending_v7", "contracts_v7"], "fitness:records:v7"],
  [["snapshots_v8", "pending_v8", "contracts_v8"], "fitness:records:v8"],
] as const;
const legacyMarkerList = legacyMarkers.map(() => "?").join(", ");
const legacyTriggerName = /^forget_(records|mirror)_[a-z0-9_]+$/;

/**
 * Creates the app's SQLite tables and performs a one-way migration of any
 * snapshots, queued changes and contracts left by earlier builds, then drops
 * those legacy tables, triggers and draft markers.
 */
export function openTables(db: Database) {
  db.execSync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS health_cursors (owner TEXT PRIMARY KEY NOT NULL, scope TEXT NOT NULL, cursors TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v9 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending_v9 (
      operation_id TEXT PRIMARY KEY NOT NULL,
      owner TEXT NOT NULL,
      at INTEGER NOT NULL,
      item TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pending_v9_owner ON pending_v9 (owner, at);
    CREATE TABLE IF NOT EXISTS drafts (owner TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, key));
    CREATE TABLE IF NOT EXISTS deletion_handoffs (
      owner TEXT PRIMARY KEY NOT NULL,
      state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v9 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
  `);

  const legacyTriggers = db
    .getAllSync(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND (name LIKE 'forget_records_%' OR name LIKE 'forget_mirror_%')",
    )
    .map((row) => nameRow.parse(row).name)
    .filter((name) => legacyTriggerName.test(name));

  const present = new Set(
    db
      .getAllSync(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${legacyTables.map(() => "?").join(", ")})`,
        ...legacyTables,
      )
      .map((row) => nameRow.parse(row).name),
  );

  const hasLegacyMarkers =
    db.getFirstSync(`SELECT 1 FROM drafts WHERE key IN (${legacyMarkerList})`, ...legacyMarkers) !== null;

  if (legacyTriggers.length === 0 && present.size === 0 && !hasLegacyMarkers) return;

  db.withTransactionSync(() => {
    // Drop legacy draft-delete triggers before removing marker rows from drafts.
    for (const trigger of legacyTriggers) db.runSync(`DROP TRIGGER IF EXISTS ${trigger}`);

    if (legacyTriggers.length > 0 || present.size > 0) {
      // Preserve sign-out semantics from marker-based builds before migrating:
      // rows whose generation marker was removed at sign-out are discarded.
      const signedOutV9 = "SELECT owner FROM snapshots_v9 WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)";
      for (const table of legacyTables) {
        if (present.has(table)) db.runSync(`DELETE FROM ${table} WHERE owner IN (${signedOutV9})`, v9Marker);
      }
      for (const table of ["snapshots_v9", "pending_v9", "contracts_v9"] as const) {
        db.runSync(`DELETE FROM ${table} WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)`, v9Marker);
      }
      for (const [tables, marker] of markedLegacyGenerations) {
        for (const table of tables) {
          if (present.has(table))
            db.runSync(`DELETE FROM ${table} WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)`, marker);
        }
      }

      for (const table of legacyPending) {
        if (!present.has(table)) continue;
        db.runSync(
          `INSERT OR IGNORE INTO pending_v9 (operation_id, owner, at, item) SELECT operation_id, owner, at, item FROM ${table}`,
        );
      }
      for (const table of legacySnapshots) {
        if (!present.has(table)) continue;
        db.runSync(`INSERT OR IGNORE INTO snapshots_v9 (owner, records) SELECT owner, records FROM ${table}`);
      }
      for (const table of legacyContracts) {
        if (!present.has(table)) continue;
        db.runSync(`INSERT OR IGNORE INTO contracts_v9 (owner, contract) SELECT owner, contract FROM ${table}`);
      }
      for (const table of legacyTables) {
        if (present.has(table)) db.runSync(`DROP TABLE IF EXISTS ${table}`);
      }
    }

    db.runSync(`DELETE FROM drafts WHERE key IN (${legacyMarkerList})`, ...legacyMarkers);
  });
}

const recordsRow = z.object({ records: z.string() });

/** Each account's snapshot, queue and stored contract in `db`. */
export function tableStorage(db: () => Database): SyncStorage {
  const writeRecords = (owner: string, records: unknown) => {
    db().runSync(
      "INSERT INTO snapshots_v9 (owner, records) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET records = excluded.records",
      owner,
      JSON.stringify(records),
    );
  };
  return {
    readSnapshot(owner) {
      const row = db().getFirstSync("SELECT records FROM snapshots_v9 WHERE owner = ?", owner);
      return row ? z.array(recordSchema).parse(JSON.parse(recordsRow.parse(row).records)) : null;
    },
    writeSnapshot(owner, records, contract, settled = []) {
      db().withTransactionSync(() => {
        for (const operationId of settled)
          db().runSync("DELETE FROM pending_v9 WHERE owner = ? AND operation_id = ?", owner, operationId);
        writeRecords(owner, records);
        db().runSync(
          "INSERT INTO contracts_v9 (owner, contract) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET contract = excluded.contract",
          owner,
          contract,
        );
      });
    },
    readPending(owner) {
      return db()
        .getAllSync("SELECT item FROM pending_v9 WHERE owner = ? ORDER BY at, operation_id", owner)
        .map((row): Pending => pendingSchema.parse(JSON.parse(rowSchema.parse(row).item)));
    },
    addPending(owner, item) {
      db().runSync(
        "INSERT INTO pending_v9 (operation_id, owner, at, item) VALUES (?, ?, ?, ?)",
        item.request.operationId,
        owner,
        item.at,
        JSON.stringify(item),
      );
    },
    readContract(owner) {
      const row = db().getFirstSync("SELECT contract FROM contracts_v9 WHERE owner = ?", owner);
      return row ? contractRow.parse(row).contract : null;
    },
    removePending(owner, operationId) {
      db().runSync("DELETE FROM pending_v9 WHERE owner = ? AND operation_id = ?", owner, operationId);
    },
    updatePending(owner, item) {
      db().runSync(
        "UPDATE pending_v9 SET item = ? WHERE owner = ? AND operation_id = ?",
        JSON.stringify(item),
        owner,
        item.request.operationId,
      );
    },
    acknowledge(owner, operationId, records, contract) {
      db().withTransactionSync(() => {
        db().runSync("DELETE FROM pending_v9 WHERE owner = ? AND operation_id = ?", owner, operationId);
        writeRecords(owner, records);
        if (contract !== undefined) {
          db().runSync(
            "INSERT INTO contracts_v9 (owner, contract) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET contract = excluded.contract",
            owner,
            contract,
          );
        }
      });
    },
  };
}

const draftRow = z.object({ key: z.string(), value: z.string() });
const valueRow = z.object({ value: z.string() });

const signOutKey = "sign-out-unfinished";

/**
 * Set while a sign-out's refresh token may still be in the Keychain. It's a
 * device value, so deleting an account's rows at sign-out keeps it.
 */
export function tableSignOutRecord(db: () => Database): SignOutRecord {
  return {
    pending: () => db().getFirstSync("SELECT value FROM device WHERE key = ?", signOutKey) !== null,
    set: () =>
      void db().runSync("INSERT INTO device (key, value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING", signOutKey),
    clear: () => void db().runSync("DELETE FROM device WHERE key = ?", signOutKey),
  };
}

const cleanupPrefix = "account-cleanup:";
const cleanupRow = z.object({ key: z.string(), value: z.unknown(), clean: z.union([z.number(), z.boolean()]) });
const changedRows = z.object({ changes: z.number() });
const cleanupValue = z.object({
  id: z.uuid(),
  signOut: z.boolean(),
  rows: z.boolean(),
});
type CleanupValue = z.infer<typeof cleanupValue>;
/** A request's stored value: JSON with its fields in this order, as SQLite's JSON functions keep it. */
const encode = ({ id, signOut, rows }: CleanupValue) => JSON.stringify({ id, signOut, rows });

/**
 * The accounts whose data signing out still has to delete from this iPhone,
 * kept as device values, so deleting an account's rows keeps them. Each
 * value is JSON with the request's fields. Each change sets one field and
 * names the request's ID, so a retry that finishes late never changes a
 * newer request for the account or undoes another change.
 */
export function tableCleanupRequests(db: () => Database): CleanupRequests {
  const key = (owner: string) => `${cleanupPrefix}${owner}`;
  /** Matches the account's row while it holds the request's ID. */
  const current = "key = ? AND CASE WHEN json_valid(value) THEN json_extract(value, '$.id') END = ?";
  /** Sets one field of the request while its ID is the one stored for the account. */
  const set = (request: CleanupRequest, field: keyof CleanupValue, value: string) =>
    void db().runSync(
      `UPDATE device SET value = json_set(value, '$.${field}', json(?)) WHERE ${current}`,
      value,
      key(request.owner),
      request.id,
    );
  const prefixed = "substr(key, 1, ?) = ?";
  return {
    list: () => {
      // A key with a NUL reads back cut short on iOS, naming another account,
      // so such a row can't be acted on; it's removed by its stored bytes.
      // Most launches have none, so nothing is written.
      const nul = `${prefixed} AND instr(CAST(key AS BLOB), x'00') > 0`;
      if (db().getFirstSync(`SELECT 1 FROM device WHERE ${nul}`, cleanupPrefix.length, cleanupPrefix))
        db().runSync(`DELETE FROM device WHERE ${nul}`, cleanupPrefix.length, cleanupPrefix);
      return db()
        .getAllSync(
          // `clean` is checked in SQL, on the stored bytes: text with no NUL,
          // which reads back exactly as stored.
          `SELECT key, value, typeof(value) = 'text' AND instr(CAST(value AS BLOB), x'00') = 0 AS clean
           FROM device WHERE ${prefixed} ORDER BY key`,
          cleanupPrefix.length,
          cleanupPrefix,
        )
        .map((row) => {
          const { key, value, clean } = cleanupRow.parse(row);
          const owner = key.slice(cleanupPrefix.length);
          if (clean && typeof value === "string") {
            let parsed: unknown = null;
            try {
              parsed = JSON.parse(value);
            } catch {
              parsed = null;
            }
            const result = cleanupValue.safeParse(parsed);
            // Only the exact form this build writes is read, so SQL and
            // JavaScript see the same ID; one with a repeated field isn't.
            if (result.success && encode(result.data) === value) return { owner, ...result.data };
          }
          // A value this build can't read, of any type, asks to sign out and
          // delete the account's rows, the safer reading, under a new ID. The
          // row is rewritten by its key, since a value read back may not
          // match the stored one (iOS stops reading text at a NUL), and the
          // rewrite must change that one row before the request is listed.
          const repaired = { id: crypto.randomUUID(), signOut: true, rows: true };
          const { changes } = changedRows.parse(
            db().runSync("UPDATE device SET value = ? WHERE key = ?", encode(repaired), key),
          );
          if (changes !== 1) throw new Error("A cleanup request couldn't be repaired.");
          return { owner, ...repaired };
        });
    },
    add: (owner) => {
      const request = { owner, id: crypto.randomUUID(), signOut: true, rows: true };
      db().runSync(
        "INSERT INTO device (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        key(owner),
        encode(request),
      );
      return request;
    },
    signedOut: (request) => set(request, "signOut", "false"),
    rowsDeleted: (request) => set(request, "rows", "false"),
    remove: (request) => void db().runSync(`DELETE FROM device WHERE ${current}`, key(request.owner), request.id),
  };
}

/** Small values kept on this iPhone for one account, such as typed workout fields. */
export function tableDrafts(db: () => Database) {
  const drafts = {
    get(owner: string, key: string): string | null {
      const row = db().getFirstSync("SELECT value FROM drafts WHERE owner = ? AND key = ?", owner, key);
      return row ? valueRow.parse(row).value : null;
    },
    set(owner: string, key: string, value: string) {
      db().runSync(
        "INSERT INTO drafts (owner, key, value) VALUES (?, ?, ?) ON CONFLICT(owner, key) DO UPDATE SET value = excluded.value",
        owner,
        key,
        value,
      );
    },
    remove(owner: string, key: string) {
      db().runSync("DELETE FROM drafts WHERE owner = ? AND key = ?", owner, key);
    },
    /** Keeps each value, or removes the key where the value is null, all together or not at all. */
    apply(owner: string, changes: Record<string, string | null>) {
      db().withTransactionSync(() => {
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) drafts.remove(owner, key);
          else drafts.set(owner, key, value);
        }
      });
    },
    /** Every draft the account keeps on this iPhone, by key. */
    all(owner: string): Record<string, string> {
      const rows = db().getAllSync("SELECT key, value FROM drafts WHERE owner = ? ORDER BY key", owner);
      return Object.fromEntries(
        rows.map((row) => {
          const parsed = draftRow.parse(row);
          return [parsed.key, parsed.value];
        }),
      );
    },
  };
  return drafts;
}

const accountTables = ["health_cursors", "snapshots_v9", "pending_v9", "drafts", "contracts_v9"] as const;

/**
 * Deletes everything `db` keeps for the account. `also` runs in the same
 * transaction, so its changes are kept only with the deletion.
 */
export function forgetAccountIn(db: Database, owner: string, also?: () => void) {
  db.withTransactionSync(() => {
    for (const table of accountTables) db.runSync(`DELETE FROM ${table} WHERE owner = ?`, owner);
    also?.();
  });
}
