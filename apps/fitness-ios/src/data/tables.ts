import { z } from "zod";
import {
  plannedRunContract,
  runRepeatsContract,
  runningContract,
  watchSpeechContract,
  weekdays,
} from "@bent/fitness-contracts/running";
import type { StructuredRun } from "@bent/fitness-contracts/running";
import {
  daysPerWeekContract,
  loadTypeOf,
  settingsFit,
  mealDetailsContract,
  multipleSessionsContract,
  planHistoryContract,
  recordSchema,
  routineHistoryContract,
  settingsId,
} from "@bent/fitness-contracts/domain";
import { storedEquipment } from "@bent/fitness-contracts/catalogue";
import type { EquipmentType } from "@bent/fitness-contracts/catalogue";
import type { Entity, Exercise, RecordEntry, Routine, Settings } from "@bent/fitness-contracts/domain";
import { exerciseContract } from "@bent/fitness-contracts";
import { runDetailsContract } from "@bent/fitness-contracts/run-details";
import { pendingSchema } from "./sync-engine";
import type { Pending, SyncStorage } from "./sync-engine";
import type { SignOutRecord } from "../account/session";
import type { CleanupRequest, CleanupRequests } from "../account/sign-out";

type Value = string | number | null;
const rowSchema = z.object({ item: z.string() });
const contractRow = z.object({ contract: z.number().int().positive() });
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

/** Replica tables that builds for earlier records contracts still open. */
const legacyTables = [
  "snapshots",
  "pending",
  "snapshots_v2",
  "pending_v2",
  "contracts",
  "snapshots_v3",
  "pending_v3",
  "contracts_v3",
  "snapshots_v4",
  "pending_v4",
  "contracts_v4",
  "snapshots_v5",
  "pending_v5",
  "contracts_v5",
  "snapshots_v6",
  "pending_v6",
  "contracts_v6",
  "snapshots_v7",
  "pending_v7",
  "contracts_v7",
  "snapshots_v8",
  "pending_v8",
  "contracts_v8",
] as const;
const previousMarker = "fitness:records:v2";
const contractSixMarker = "fitness:records:v3";
const contractSevenMarker = "fitness:records:v4";
const contractEightMarker = "fitness:records:v5";
/** The marker of builds that declare 9 to 16, which read `snapshots_v6`. */
const contractNineMarker = "fitness:records:v6";
/** The marker of later builds that declare 16, which read `snapshots_v7`. */
const contractSixteenMarker = "fitness:records:v7";
/** The marker of builds that declare 17 or 18, which read `snapshots_v8`. */
const contractSeventeenMarker = "fitness:records:v8";
/** Every earlier build's records marker. */
const olderMarkers = [
  previousMarker,
  contractSixMarker,
  contractSevenMarker,
  contractEightMarker,
  contractNineMarker,
  contractSixteenMarker,
  contractSeventeenMarker,
];
const olderMarkerList = olderMarkers.map(() => "?").join(", ");
/**
 * Every build deletes an account's drafts when it signs out, so while this
 * build keeps an account's records it keeps this draft too. When an older
 * build signs out, deleting the draft deletes this build's records,
 * queue and stored contract for the account in the same statement.
 * Older builds count it among the typed values waiting on this iPhone and
 * export it with them, so its value holds a copy of the account's queued
 * changes, kept current with every change to the queue: an older build's
 * export of pending changes includes the ones this build hadn't sent.
 */
export const recordsMarker = "fitness:records:v9";
const markerNote = "Changes a newer bent Fitness build had not saved yet.";

/** The marker's value for `owner`: a note and the account's queue. */
function markerValue(db: Database, owner: string) {
  const pending = db
    .getAllSync("SELECT item FROM pending_v9 WHERE owner = ? ORDER BY at, operation_id", owner)
    .map((row): unknown => JSON.parse(rowSchema.parse(row).item));
  return JSON.stringify({ note: markerNote, pending });
}

/**
 * Marks that this build keeps records for `owner`, with the account's
 * current queue. An update, never a delete, so the trigger doesn't fire.
 */
function mark(db: Database, owner: string) {
  db.runSync(
    "INSERT INTO drafts (owner, key, value) VALUES (?, ?, ?) ON CONFLICT(owner, key) DO UPDATE SET value = excluded.value",
    owner,
    recordsMarker,
    markerValue(db, owner),
  );
}

/** Delete a downgrade copy along with the current account marker. */
function guardMirror(db: Database, table: "snapshots" | "snapshots_v2") {
  db.runSync(`
    CREATE TRIGGER IF NOT EXISTS forget_mirror_${table}_v9
    AFTER DELETE ON drafts WHEN OLD.key = '${recordsMarker}'
    BEGIN
      DELETE FROM ${table} WHERE owner = OLD.owner;
    END
  `);
}

/** Mirrors the last readable snapshot so an older build can open Settings. */
const hasSettings = (records: readonly unknown[]) =>
  records.some((r) => typeof r === "object" && r !== null && Reflect.get(r, "id") === settingsId);

/** Every structured run in `settings`: weekly, dated and additional. */
function settingsRuns(settings: Settings): StructuredRun[] {
  return [
    ...Object.values(settings.weeklyRuns ?? {}),
    ...Object.values(settings.dayPlans ?? {}).map((plan) => plan.run),
    ...Object.values(settings.extraSessions ?? {}).flatMap((sessions) =>
      sessions.map((session) => (session.type === "run" ? session.run : undefined)),
    ),
  ].filter((run) => run !== undefined);
}

function withoutRepeats(settings: Settings): Settings {
  if (!settingsRuns(settings).some((run) => run.repeats !== undefined)) return settings;
  const plain = (run: StructuredRun): StructuredRun => ({ ...run, repeats: undefined });
  const weeklyRuns: Settings["weeklyRuns"] = settings.weeklyRuns && {};
  for (const day of weekdays) {
    const run = settings.weeklyRuns?.[day];
    if (weeklyRuns && run) weeklyRuns[day] = plain(run);
  }
  return {
    ...settings,
    weeklyRuns,
    dayPlans:
      settings.dayPlans &&
      Object.fromEntries(
        Object.entries(settings.dayPlans).map(([date, plan]) => [
          date,
          plan.run ? { ...plan, run: plain(plan.run) } : plan,
        ]),
      ),
    extraSessions:
      settings.extraSessions &&
      Object.fromEntries(
        Object.entries(settings.extraSessions).map(([date, sessions]) => [
          date,
          sessions.map((session) =>
            session.type === "run" && session.run ? { ...session, run: plain(session.run) } : session,
          ),
        ]),
      ),
  };
}

/**
 * For each records contract from 7 that added record fields, `data`
 * without them, so builds that declare an earlier contract can read it.
 * Each returns `data` itself when it has none of them. Contract 10 added
 * none. Contracts 13 and 15 aren't listed, and contract 17 leaves its
 * exercises in: settings with no routines and the exercises 15 and 17
 * added can't be left out of a record. Contract 18 added none.
 */
const withoutFieldsOf: Record<number, (data: Entity) => Entity> = {
  [multipleSessionsContract]: (data) => {
    switch (data.kind) {
      case "settings":
        return data.extraSessions ? { ...data, extraSessions: undefined } : data;
      case "run":
        return data.planSessionId || data.unplanned
          ? { ...data, planSessionId: undefined, unplanned: undefined }
          : data;
      case "workout":
        return data.planSessionId ? { ...data, planSessionId: undefined } : data;
      case "workoutCorrection":
        return data.replacement?.planSessionId
          ? { ...data, replacement: { ...data.replacement, planSessionId: undefined } }
          : data;
      default:
        return data;
    }
  },
  [mealDetailsContract]: (data) => {
    if (data.kind === "meal" && data.nutrition) return { ...data, nutrition: undefined };
    if (data.kind === "regular" && (data.nutrition || data.servingGrams !== undefined))
      return { ...data, nutrition: undefined, servingGrams: undefined };
    return data;
  },
  [watchSpeechContract]: (data) =>
    data.kind === "settings" && data.watchSpeech !== undefined ? { ...data, watchSpeech: undefined } : data,
  [runDetailsContract]: (data) => (data.kind === "run" && data.details ? { ...data, details: undefined } : data),
  [runRepeatsContract]: (data) => (data.kind === "settings" ? withoutRepeats(data) : data),
  [plannedRunContract]: (data) => (data.kind === "run" && data.planned ? { ...data, planned: undefined } : data),
  [planHistoryContract]: (data) => {
    if (data.kind === "run") return data.recordedAt === undefined ? data : { ...data, recordedAt: undefined };
    if (data.kind !== "settings") return data;
    return data.planHistory || data.planChangedOn || data.droppedStrengthDays
      ? { ...data, planHistory: undefined, planChangedOn: undefined, droppedStrengthDays: undefined }
      : data;
  },
  [daysPerWeekContract]: (data) => {
    if (data.kind !== "settings") return data;
    // Earlier builds can't read a list that names the equipment 17 added.
    const earlier = (items: EquipmentType[]) => storedEquipment(items, daysPerWeekContract - 1);
    const newer = (items: EquipmentType[] = []) => items.length !== earlier(items).length;
    if (
      data.daysPerWeek === undefined &&
      !newer(data.availableEquipment) &&
      !data.customExercises?.some((exercise) => newer(exercise.equipment))
    )
      return data;
    return {
      ...data,
      daysPerWeek: undefined,
      availableEquipment: data.availableEquipment && earlier(data.availableEquipment),
      customExercises: data.customExercises?.map((exercise) =>
        newer(exercise.equipment) ? { ...exercise, equipment: earlier(exercise.equipment) } : exercise,
      ),
    };
  },
  [routineHistoryContract]: (data) => {
    if (data.kind !== "settings" || !data.planHistory?.some((week) => week.routines)) return data;
    // Earlier builds show each earlier week with the current routines, as
    // they did before Fitness kept them.
    return {
      ...data,
      planHistory: data.planHistory.map((week) => (week.routines ? { ...week, routines: undefined } : week)),
    };
  },
};

/**
 * Builds before 17 don't know the exercises contract 17 added, and read one
 * as an exercise outside the catalogue: by its own load type, or as a
 * dumbbell one without it. Their copies name each one's load type once
 * every field they can't read is gone.
 */
const unknownLoad = (exercise: Exercise) =>
  exerciseContract(exercise.id) >= daysPerWeekContract && (exercise.load ?? "dumbbell") !== loadTypeOf(exercise);
const withLoad = (exercise: Exercise): Exercise =>
  unknownLoad(exercise) ? { ...exercise, load: loadTypeOf(exercise) } : exercise;
function routineWithLoads<T extends Routine | null>(routine: T): T {
  return routine?.exercises.some(unknownLoad) ? { ...routine, exercises: routine.exercises.map(withLoad) } : routine;
}
type Workout = Extract<Entity, { kind: "workout" }>;
function workoutWithLoads(workout: Workout): Workout {
  return workout.exercises.some((item) => unknownLoad(item.prescription))
    ? {
        ...workout,
        exercises: workout.exercises.map((item) => ({ ...item, prescription: withLoad(item.prescription) })),
      }
    : workout;
}
function settingsWithLoads(settings: Settings): Settings {
  const routines = [
    ...settings.routines,
    ...Object.values(settings.dayPlans ?? {}).flatMap((plan) => (plan.routine ? [plan.routine] : [])),
    ...Object.values(settings.extraSessions ?? {}).flatMap((sessions) =>
      sessions.flatMap((session) => (session.type === "strength" ? [session.routine] : [])),
    ),
  ];
  if (!routines.some((routine) => routine.exercises.some(unknownLoad))) return settings;
  const named: Settings = {
    ...settings,
    routines: settings.routines.map(routineWithLoads),
    dayPlans:
      settings.dayPlans &&
      Object.fromEntries(
        Object.entries(settings.dayPlans).map(([date, plan]) => [
          date,
          { ...plan, routine: routineWithLoads(plan.routine) },
        ]),
      ),
    extraSessions:
      settings.extraSessions &&
      Object.fromEntries(
        Object.entries(settings.extraSessions).map(([date, sessions]) => [
          date,
          sessions.map((session) =>
            session.type === "strength" ? { ...session, routine: routineWithLoads(session.routine) } : session,
          ),
        ]),
      ),
  };
  // A plan the load types would take past the size limit keeps a copy
  // earlier builds can open, without them.
  return settingsFit(named) ? named : settings;
}
function withExerciseLoads(data: Entity): Entity {
  switch (data.kind) {
    case "settings":
      return settingsWithLoads(data);
    case "workout":
      return workoutWithLoads(data);
    case "workoutCorrection": {
      const replacement = data.replacement && workoutWithLoads(data.replacement);
      return replacement === data.replacement ? data : { ...data, replacement };
    }
    default:
      return data;
  }
}

/** `data` without the record fields that contracts after `maximum` added. */
export function readableBy(maximum: number, data: Entity): Entity {
  const readable = Object.entries(withoutFieldsOf)
    .filter(([contract]) => Number(contract) > maximum)
    .sort(([a], [b]) => Number(b) - Number(a))
    .reduce((projected, [, without]) => without(projected), data);
  return maximum < daysPerWeekContract ? withExerciseLoads(readable) : readable;
}

function projectRecord(record: RecordEntry, data: Entity): RecordEntry {
  // An offline edit to a downgrade copy must conflict if a newer build later
  // sends the older queue. The copy omits fields that live records still hold.
  return data === record.data ? record : { ...record, data, revision: Number.MAX_SAFE_INTEGER - 1 };
}

/**
 * The newest records contract checked for the fields it adds to records.
 * Builds from this one on read `snapshots_v9` and `pending_v9`. When a
 * later contract adds record fields, this build's tables move to a new
 * generation and `snapshots_v9` becomes a mirror, as `mirrors` describes.
 * Raise this number with the contract either way.
 */
export const fieldsCheckedThrough = 19;

/** The newest contract whose records `snapshots_v6` holds as they are. */
const contractNineMaximum = runDetailsContract - 1;
/**
 * The newest contract whose records `snapshots_v8` holds as they are.
 * Contract 18 adds `distanceMetres` to run details, which Fitness serves
 * one run at a time and builds don't keep, so builds that declare 17 and
 * 18 read the same records.
 */
const contractSeventeenMaximum = routineHistoryContract - 1;

/**
 * The snapshot copies kept for builds that read an earlier generation of
 * tables. Each holds the records without the fields that contracts after
 * `maximum` added, and names the stored contract as at most `maximum`.
 * Builds that declare 9 to 16 all read `snapshots_v6`, so its copy is one
 * the build that declares 9 reads. Later builds that declare 16 read
 * `snapshots_v7`, and builds that declare 17 or 18 read `snapshots_v8`.
 * When a records contract adds record fields, this
 * build's tables move to a new generation, `withoutFieldsOf` lists the
 * fields, and the generation before becomes a mirror here.
 */
const mirrors = [
  { version: 3, maximum: multipleSessionsContract - 1, marker: contractSixMarker },
  { version: 4, maximum: mealDetailsContract - 1, marker: contractSevenMarker },
  { version: 5, maximum: watchSpeechContract - 1, marker: contractEightMarker },
  { version: 6, maximum: contractNineMaximum, marker: contractNineMarker },
  { version: 7, maximum: planHistoryContract, marker: contractSixteenMarker },
  { version: 8, maximum: contractSeventeenMaximum, marker: contractSeventeenMarker },
] as const;

function mirror(
  db: Database,
  owner: string,
  records: RecordEntry[],
  text: string,
  contract?: number,
  replicas: readonly (typeof mirrors)[number][] = mirrors,
) {
  const [row] = db.getAllSync("SELECT contract FROM contracts_v9 WHERE owner = ?", owner);
  const stored = contract ?? (row ? contractRow.parse(row).contract : 1);
  for (const replica of replicas) {
    // Builds that declare 9 to 16 open onboarding from a snapshot without
    // settings, so their copy keeps one. Earlier builds get none.
    if (!hasSettings(records) && replica.version < 6) {
      db.runSync(`DELETE FROM snapshots_v${replica.version} WHERE owner = ?`, owner);
      db.runSync(`DELETE FROM contracts_v${replica.version} WHERE owner = ?`, owner);
      continue;
    }
    db.runSync(
      `INSERT INTO snapshots_v${replica.version} (owner, records) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET records = excluded.records`,
      owner,
      stored > replica.maximum
        ? JSON.stringify(records.map((record) => projectRecord(record, readableBy(replica.maximum, record.data))))
        : text,
    );
    db.runSync(
      `INSERT INTO contracts_v${replica.version} (owner, contract) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET contract = excluded.contract`,
      owner,
      Math.min(stored, replica.maximum),
    );
    db.runSync(
      "INSERT OR IGNORE INTO drafts (owner, key, value) VALUES (?, ?, ?)",
      owner,
      replica.marker,
      JSON.stringify({ note: markerNote, pending: [] }),
    );
  }
  if (stored >= runningContract) return;
  const tables: ("snapshots" | "snapshots_v2")[] = stored < 5 ? ["snapshots_v2", "snapshots"] : ["snapshots_v2"];
  for (const table of tables) {
    db.runSync(`CREATE TABLE IF NOT EXISTS ${table} (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL)`);
    guardMirror(db, table);
    if (!hasSettings(records)) {
      db.runSync(`DELETE FROM ${table} WHERE owner = ?`, owner);
    } else {
      db.runSync(
        `INSERT INTO ${table} (owner, records) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET records = excluded.records`,
        owner,
        text,
      );
    }
  }
  if (hasSettings(records))
    db.runSync(
      "INSERT OR IGNORE INTO drafts (owner, key, value) VALUES (?, ?, ?)",
      owner,
      previousMarker,
      JSON.stringify({ note: markerNote, pending: [] }),
    );
}

/**
 * Creates the tables, then takes in what an older build left, in one
 * transaction. Queued changes move: an older build never sends a change
 * this build sent, and each keeps its place. An older build's snapshot
 * starts this build's cache only when this build has none for the account;
 * this build's own snapshot always wins, and the next load refreshes it.
 * The older build's snapshot stays for it, as a copy it can read. Running
 * it again takes only what an older build added since. Records kept for an
 * account whose marker is gone, because an older build signed it out, are
 * deleted.
 */
export function openTables(db: Database) {
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS snapshots_v3 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v3 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v4 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v4 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v5 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v5 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v6 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v6 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v7 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v7 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots_v8 (owner TEXT PRIMARY KEY NOT NULL, records TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS contracts_v8 (owner TEXT PRIMARY KEY NOT NULL, contract INTEGER NOT NULL);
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
    CREATE TRIGGER IF NOT EXISTS forget_records_v9 AFTER DELETE ON drafts WHEN OLD.key = '${recordsMarker}'
    BEGIN
      DELETE FROM snapshots_v9 WHERE owner = OLD.owner;
      DELETE FROM pending_v9 WHERE owner = OLD.owner;
      DELETE FROM contracts_v9 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v3 WHERE owner = OLD.owner;
      DELETE FROM contracts_v3 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v4 WHERE owner = OLD.owner;
      DELETE FROM contracts_v4 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v5 WHERE owner = OLD.owner;
      DELETE FROM contracts_v5 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v6 WHERE owner = OLD.owner;
      DELETE FROM contracts_v6 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v7 WHERE owner = OLD.owner;
      DELETE FROM contracts_v7 WHERE owner = OLD.owner;
      DELETE FROM snapshots_v8 WHERE owner = OLD.owner;
      DELETE FROM contracts_v8 WHERE owner = OLD.owner;
    END;
  `);
  const present = new Set(
    db
      .getAllSync(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${legacyTables.map(() => "?").join(", ")})`,
        ...legacyTables,
      )
      .map((row) => z.object({ name: z.string() }).parse(row).name),
  );
  db.withTransactionSync(() => {
    // Detect a removed marker even if a copied database lost the trigger.
    // Clear the mirrored snapshots before migrating older replicas.
    const signedOut = "SELECT owner FROM snapshots_v9 WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)";
    for (const table of [
      "snapshots_v8",
      "snapshots_v7",
      "snapshots_v6",
      "snapshots_v5",
      "snapshots_v4",
      "snapshots_v3",
      "snapshots_v2",
      "snapshots",
    ] as const) {
      if (!present.has(table)) continue;
      if (table === "snapshots" || table === "snapshots_v2") guardMirror(db, table);
      db.runSync(`DELETE FROM ${table} WHERE owner IN (${signedOut})`, recordsMarker);
    }
    for (const table of [
      "contracts_v8",
      "contracts_v7",
      "contracts_v6",
      "contracts_v5",
      "contracts_v4",
      "contracts_v3",
    ])
      db.runSync(`DELETE FROM ${table} WHERE owner IN (${signedOut})`, recordsMarker);
    db.runSync(
      `DELETE FROM drafts WHERE key IN (${olderMarkerList}) AND owner IN (${signedOut})`,
      ...olderMarkers,
      recordsMarker,
    );
    for (const table of ["snapshots_v9", "pending_v9", "contracts_v9"])
      db.runSync(`DELETE FROM ${table} WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)`, recordsMarker);
    // Builds that declare 9 to 18 keep their marker with their rows, as
    // they did when `snapshots_v6`, `snapshots_v7` and `snapshots_v8` were
    // their own, so rows without it were signed out.
    for (const [tables, marker] of [
      [["snapshots_v6", "pending_v6", "contracts_v6"], contractNineMarker],
      [["snapshots_v7", "pending_v7", "contracts_v7"], contractSixteenMarker],
      [["snapshots_v8", "pending_v8", "contracts_v8"], contractSeventeenMarker],
    ] as const)
      for (const table of tables)
        if (present.has(table))
          db.runSync(`DELETE FROM ${table} WHERE owner NOT IN (SELECT owner FROM drafts WHERE key = ?)`, marker);
    for (const table of [
      "pending_v8",
      "pending_v7",
      "pending_v6",
      "pending_v5",
      "pending_v4",
      "pending_v3",
      "pending_v2",
      "pending",
    ] as const) {
      if (!present.has(table)) continue;
      markMoved(db, table);
      db.runSync(
        `INSERT OR IGNORE INTO pending_v9 (operation_id, owner, at, item) SELECT operation_id, owner, at, item FROM ${table}`,
      );
      db.runSync(`DELETE FROM ${table}`);
    }
    for (const table of [
      "snapshots_v8",
      "snapshots_v7",
      "snapshots_v6",
      "snapshots_v5",
      "snapshots_v4",
      "snapshots_v3",
      "snapshots_v2",
      "snapshots",
    ] as const) {
      if (!present.has(table)) continue;
      markMoved(db, table);
      db.runSync(`INSERT OR IGNORE INTO snapshots_v9 (owner, records) SELECT owner, records FROM ${table}`);
    }
    for (const table of [
      "contracts_v8",
      "contracts_v7",
      "contracts_v6",
      "contracts_v5",
      "contracts_v4",
      "contracts_v3",
      "contracts",
    ] as const) {
      if (!present.has(table)) continue;
      db.runSync(
        `INSERT OR IGNORE INTO contracts_v9 (owner, contract) SELECT owner, contract FROM ${table} WHERE owner IN (SELECT owner FROM drafts WHERE key = ?)`,
        recordsMarker,
      );
    }
    // Earlier builds export the current marker's copy after their queues move.
    db.runSync(
      `UPDATE drafts SET value = ? WHERE key IN (${olderMarkerList})`,
      JSON.stringify({ note: markerNote, pending: [] }),
      ...olderMarkers,
    );
    // The markers copy the queues as they are after the move.
    for (const row of db.getAllSync("SELECT owner FROM drafts WHERE key = ?", recordsMarker))
      mark(db, z.object({ owner: z.string() }).parse(row).owner);
    remirror(db);
  });
}

const mirroredRow = z.object({ owner: z.string(), records: z.string(), contract: z.number().int().positive() });

/**
 * Builds that declare 9 to 16 keep their own records in `snapshots_v6`,
 * with the contract Fitness stored, so a snapshot there that names a
 * contract after the copy's `maximum` can hold fields the earlier of
 * those builds can't read, and the copies for builds before them may too.
 * Each such account's copies for those builds and earlier ones are made
 * again from that snapshot, the newest one those builds saved, with the
 * contract they saved it under. Later builds that declare 16 to 18 read
 * every record those builds saved, so their copies stay as they are, and
 * an account without one gets one from that snapshot. Builds that declare
 * 17 or 18 keep their own records in `snapshots_v8` with a contract up to
 * 18, which adds no record fields after 17, so that copy needs nothing
 * made again.
 */
function remirror(db: Database) {
  const rows = db.getAllSync(
    "SELECT s.owner, s.records, c.contract FROM snapshots_v6 s JOIN contracts_v6 c ON c.owner = s.owner WHERE c.contract > ?",
    contractNineMaximum,
  );
  for (const row of rows) {
    const { owner, records, contract } = mirroredRow.parse(row);
    let parsed: unknown;
    try {
      parsed = JSON.parse(records);
    } catch {
      continue;
    }
    // Records a build that declares 9 to 16 saved are ones this build reads.
    const result = z.array(recordSchema).safeParse(parsed);
    if (!result.success) continue;
    const kept = (version: number) =>
      db.getFirstSync(`SELECT 1 FROM snapshots_v${version} WHERE owner = ?`, owner) !== null;
    mirror(
      db,
      owner,
      result.data,
      records,
      contract,
      mirrors.filter((replica) => replica.maximum <= contractNineMaximum || !kept(replica.version)),
    );
  }
}

/** Marks the accounts whose rows an older build left in `table`. */
function markMoved(db: Database, table: (typeof legacyTables)[number]) {
  db.runSync(
    `INSERT OR IGNORE INTO drafts (owner, key, value) SELECT DISTINCT owner, ?, '' FROM ${table}`,
    recordsMarker,
  );
}

const recordsRow = z.object({ records: z.string() });

/** Each account's snapshot, queue and stored contract in `db`. */
export function tableStorage(db: () => Database): SyncStorage {
  const writeRecords = (owner: string, records: unknown) => {
    mark(db(), owner);
    const text = JSON.stringify(records);
    db().runSync(
      "INSERT INTO snapshots_v9 (owner, records) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET records = excluded.records",
      owner,
      text,
    );
    return text;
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
        const text = writeRecords(owner, records);
        db().runSync(
          "INSERT INTO contracts_v9 (owner, contract) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET contract = excluded.contract",
          owner,
          contract,
        );
        mirror(db(), owner, records, text);
      });
    },
    readPending(owner) {
      return db()
        .getAllSync("SELECT item FROM pending_v9 WHERE owner = ? ORDER BY at, operation_id", owner)
        .map((row): Pending => pendingSchema.parse(JSON.parse(rowSchema.parse(row).item)));
    },
    addPending(owner, item) {
      db().withTransactionSync(() => {
        db().runSync(
          "INSERT INTO pending_v9 (operation_id, owner, at, item) VALUES (?, ?, ?, ?)",
          item.request.operationId,
          owner,
          item.at,
          JSON.stringify(item),
        );
        mark(db(), owner);
      });
    },
    readContract(owner) {
      const row = db().getFirstSync("SELECT contract FROM contracts_v9 WHERE owner = ?", owner);
      return row ? contractRow.parse(row).contract : null;
    },
    removePending(owner, operationId) {
      db().withTransactionSync(() => {
        db().runSync("DELETE FROM pending_v9 WHERE owner = ? AND operation_id = ?", owner, operationId);
        mark(db(), owner);
      });
    },
    updatePending(owner, item) {
      db().withTransactionSync(() => {
        db().runSync(
          "UPDATE pending_v9 SET item = ? WHERE owner = ? AND operation_id = ?",
          JSON.stringify(item),
          owner,
          item.request.operationId,
        );
        mark(db(), owner);
      });
    },
    acknowledge(owner, operationId, records, contract) {
      db().withTransactionSync(() => {
        db().runSync("DELETE FROM pending_v9 WHERE owner = ? AND operation_id = ?", owner, operationId);
        const text = writeRecords(owner, records);
        if (contract === undefined) {
          // A reply without the contract comes from a release before it,
          // which stores only records older builds read; the records held
          // here follow the contract the last load named.
          mirror(db(), owner, records, text);
          return;
        }
        db().runSync(
          "INSERT INTO contracts_v9 (owner, contract) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET contract = excluded.contract",
          owner,
          contract,
        );
        // The reply's own contract decides, since a save can return records
        // stored after the last load.
        mirror(db(), owner, records, text, contract);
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
      db().runSync(
        `DELETE FROM drafts WHERE owner = ? AND key = ? AND key NOT IN (?, ${olderMarkerList})`,
        owner,
        key,
        recordsMarker,
        ...olderMarkers,
      );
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
    /** Every draft the account keeps on this iPhone, by key, without the records marker. */
    all(owner: string): Record<string, string> {
      const rows = db().getAllSync(
        `SELECT key, value FROM drafts WHERE owner = ? AND key NOT IN (?, ${olderMarkerList}) ORDER BY key`,
        owner,
        recordsMarker,
        ...olderMarkers,
      );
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

const accountTables = ["snapshots_v9", "pending_v9", "drafts", "contracts_v9"];
/** This build's account tables and the older build's that `db` has. */
function tablesWithAccounts(db: Database) {
  const legacy = db
    .getAllSync(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${legacyTables.map(() => "?").join(", ")})`,
      ...legacyTables,
    )
    .map((row) => z.object({ name: z.string() }).parse(row).name);
  return [...accountTables, ...legacy];
}

/**
 * Deletes everything `db` keeps for the account, an older build's copy
 * included. `also` runs in the same transaction, so its changes are kept
 * only with the deletion.
 */
export function forgetAccountIn(db: Database, owner: string, also?: () => void) {
  const tables = tablesWithAccounts(db);
  db.withTransactionSync(() => {
    for (const table of tables) db.runSync(`DELETE FROM ${table} WHERE owner = ?`, owner);
    also?.();
  });
}
