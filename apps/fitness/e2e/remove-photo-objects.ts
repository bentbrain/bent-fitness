import { relation, relationName } from "../src/server/db";
import { photoObjects } from "../src/server/photo-objects";
import { testDatabase } from "./test-database";

/**
 * Removes from the development bucket every photo object the provider
 * checks' database names: saved photos and queued removals, whatever their
 * retry time. CI runs it once the checks have stopped, however they ended,
 * so no upload is still writing, and before it discards the database that
 * holds the keys.
 */
const objects = photoObjects();
if (!objects) {
  console.log(
    "No photo bucket is set, so there are no photo objects to remove.",
  );
  process.exit(0);
}
const pool = await testDatabase();
try {
  const keys = await pool.transaction(async (sql) => {
    const [ready] =
      await sql`SELECT to_regclass(${relationName(sql, "fitness_pending_photo_deletions")}) IS NOT NULL AS ready`;
    if (!ready?.ready) return [];
    const rows = await sql`
      SELECT object_key FROM ${relation(sql, "fitness_photos")} WHERE object_key IS NOT NULL
      UNION
      SELECT object_key FROM ${relation(sql, "fitness_pending_photo_deletions")} WHERE location = ${objects.location}`;
    return rows.map((row) => String(row.object_key));
  });
  for (const key of keys) await objects.remove(key);
  console.log(`Removed ${keys.length} photo objects.`);
} finally {
  await pool.end();
}
