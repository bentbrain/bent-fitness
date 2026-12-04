import { test } from "bun:test";
import { applySchema } from "./apply-schema";
import { database } from "../src/server/db";
import { saveRecord, accountUsage } from "../src/server/store";
process.env.DATABASE_URL = process.env.FITNESS_TEST_DATABASE_URL;
test("measure", async () => {
  const sql = database();
  await applySchema(sql);
  const owner = "user_2abcdefghijklmnopqrstuvwxyz1"; // Clerk-style ID length
  const size = async () => (await sql`SELECT pg_total_relation_size('fitness_operations') o, pg_total_relation_size('fitness_records') r`)[0];
  await sql`VACUUM fitness_operations`; await sql`VACUUM fitness_records`;
  const b = await size();
  const u0 = await accountUsage(owner);
  const n = 3000;
  for (let i = 0; i < n; i++) await saveRecord(owner, { operationId: crypto.randomUUID(), id: crypto.randomUUID(), revision: 0, data: { kind: "meal", date: "2026-01-05", name: "Chicken and rice", protein: 45, calories: 650 } });
  await sql`VACUUM fitness_operations`; await sql`VACUUM fitness_records`;
  const a = await size();
  const u1 = await accountUsage(owner);
  console.log({ perReceiptDisk: (Number(a.o) - Number(b.o)) / n, perMealDisk: (Number(a.r) - Number(b.r)) / n, countedPerMealSave: (u1 - u0) / n });
  console.log(await sql`SELECT indexrelid::regclass AS name, pg_relation_size(indexrelid) AS bytes FROM pg_index WHERE indrelid IN ('fitness_operations'::regclass, 'fitness_records'::regclass)`);
});
