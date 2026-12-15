/**
 * The Simulator flows' harness (`ios-simulator.harness.test.ts`), run as the
 * flows run it, on a port of its own against the test database. It starts
 * with the account `FITNESS_IOS_SIM_ACCOUNT` names, as a reset's query does,
 * and a reset without a query gives an empty account. Resets run
 * one at a time: a reset whose client stops waiting goes on in the harness,
 * and the next reset waits for it to finish, or fail, before it drops the
 * schema and clears the counts.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import postgres from "postgres";

const databaseUrl = process.env.FITNESS_TEST_DATABASE_URL ?? "";
if (process.env.CI && !databaseUrl)
  throw new Error("FITNESS_TEST_DATABASE_URL is required in CI.");

const sql = databaseUrl
  ? postgres(databaseUrl, { max: 2, onnotice: () => undefined })
  : null;
let harness: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
let origin = "";
let schema = "";
let created: string[] = [];
let output = "";

/** A port nothing listens on, for the harness. */
function freePort() {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const { port } = probe;
  probe.stop(true);
  return port;
}

async function harnessSchemas(db: postgres.Sql) {
  const rows = await db<{ name: string }[]>`
    SELECT nspname AS name FROM pg_namespace
    WHERE nspname LIKE 'fitness\\_ios\\_sim\\_%'`;
  return rows.map((row) => row.name);
}

/** Waits until `check` holds, for up to `ms`. */
async function until(check: () => Promise<boolean> | boolean, ms: number) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Still waiting after ${ms} ms.`);
    await Bun.sleep(50);
  }
}

const db = () => sql as postgres.Sql;
const state = async () =>
  (await (await fetch(`${origin}/__state`)).json()) as { imports: number };
const importRequest = async () =>
  (
    await fetch(`${origin}/api/health/import`, { method: "POST", body: "{}" })
  ).body?.cancel();
const tables = async () =>
  (
    await db()<{ name: string }[]>`
      SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = ${schema} ORDER BY table_name`
  ).map((row) => row.name);
const settingsRecords = async () => {
  const [row] = await db()<{ count: number }[]>`
    SELECT count(*)::int AS count FROM ${db()(schema)}.fitness_records`;
  return row?.count;
};
/** The days the account's settings plan a run on. */
const plannedRuns = async () => {
  const [row] = await db()<{ plans: Record<string, { type: string }> }[]>`
    SELECT coalesce(data -> 'dayPlans', '{}'::jsonb) AS plans
    FROM ${db()(schema)}.fitness_records`;
  return Object.entries(row?.plans ?? {})
    .filter(([, plan]) => plan.type === "run")
    .map(([date]) => date);
};
const dropQuery = () => `DROP SCHEMA IF EXISTS ${schema} CASCADE`;
/** Resets wait at the schema's drop while another session reads a table. */
const waitingDrops = async () => {
  const [row] = await db()<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity
    WHERE wait_event_type = 'Lock' AND query = ${dropQuery()}`;
  return row?.count ?? 0;
};
const resetsAnswered = (status: number) =>
  output.split(`harness POST /__reset ${status}`).length - 1;
/** A reset whose answer the test checks for later. */
function sendReset(init: RequestInit = {}) {
  let answered = false;
  const response = fetch(`${origin}/__reset`, { method: "POST", ...init });
  void response.then(
    () => (answered = true),
    () => (answered = true),
  );
  return { response, answered: () => answered };
}

/** Holds every reset at the schema's drop until `run` finishes. */
async function holdingDrops<T>(run: () => Promise<T>) {
  const reader = await db().reserve();
  try {
    await reader`BEGIN`;
    await reader.unsafe(
      `LOCK TABLE ${schema}.fitness_records IN ACCESS SHARE MODE`,
    );
    return await run();
  } finally {
    await reader`ROLLBACK`;
    reader.release();
  }
}

beforeAll(async () => {
  if (!sql) return;
  const port = freePort();
  origin = `http://127.0.0.1:${port}`;
  const before = new Set(await harnessSchemas(sql));
  harness = Bun.spawn(
    [process.execPath, "test", "tests/ios-simulator.harness.test.ts"],
    {
      cwd: new URL("..", import.meta.url).pathname,
      env: {
        ...process.env,
        FITNESS_IOS_SIM_PORT: String(port),
        FITNESS_IOS_SIM_ACCOUNT: "today=run",
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  for (const stream of [harness.stdout, harness.stderr])
    void (async () => {
      for await (const chunk of stream.pipeThrough(new TextDecoderStream()))
        output += chunk;
    })();
  await until(
    async () =>
      (await fetch(`${origin}/__state`).catch(() => null))?.ok ?? false,
    60_000,
  );
  const started = (await harnessSchemas(sql)).filter((n) => !before.has(n));
  expect(started).toHaveLength(1);
  schema = started[0] ?? "";
  created = await tables();
  expect(created).toContain("fitness_records");
}, 90_000);

// The hook waits up to 5 seconds for the stop request and 10 for the harness
// to exit before killing it, so it needs longer than the default 5 seconds.
afterAll(async () => {
  // A harness a failed test left running stops, dropping its schema, or is killed.
  if (harness?.exitCode === null) {
    await fetch(`${origin}/__stop`, {
      method: "POST",
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
    const stopped = await Promise.race([
      harness.exited.then(() => true),
      Bun.sleep(10_000).then(() => false),
    ]);
    if (!stopped) {
      harness.kill();
      await harness.exited;
    }
  }
  await sql?.end();
}, 30_000);

test.skipIf(!sql)(
  "starts with the account FITNESS_IOS_SIM_ACCOUNT names, as a reset's query does",
  async () => {
    // The harness runs in UTC when the flows give it no timezone.
    const today = new Date().toISOString().slice(0, 10);
    expect(await settingsRecords()).toBe(1);
    expect(await plannedRuns()).toEqual([today]);

    const empty = await fetch(`${origin}/__reset`, { method: "POST" });
    expect(empty.status).toBe(204);
    expect(await settingsRecords()).toBe(1);
    expect(await plannedRuns()).toEqual([]);

    const run = await fetch(`${origin}/__reset?today=run`, { method: "POST" });
    expect(run.status).toBe(204);
    expect(await plannedRuns()).toEqual([today]);
  },
  { timeout: 30_000 },
);

test.skipIf(!sql)(
  "runs a reset after one whose client stopped waiting has finished",
  async () => {
    await importRequest();
    expect((await state()).imports).toBe(1);
    const before = resetsAnswered(204);

    const answer = await holdingDrops(async () => {
      // The first reset's client gives up after a second while the reset
      // waits at the drop, as the flows' client does after its minute.
      const late = sendReset({ signal: AbortSignal.timeout(1_000) });
      await until(async () => (await waitingDrops()) === 1, 10_000);
      const abandoned = await late.response.then(
        () => null,
        (error: unknown) => error,
      );
      expect(abandoned).toBeInstanceOf(DOMException);
      expect((abandoned as DOMException).name).toBe("TimeoutError");

      const next = sendReset();
      await Bun.sleep(1_000);
      // The next reset hasn't started its drop: only the first one waits.
      expect(await waitingDrops()).toBe(1);
      expect(next.answered()).toBe(false);
      return next;
    }).then((next) => next.response);
    expect(answer.status).toBe(204);
    // The late reset finished in the harness too.
    await until(() => resetsAnswered(204) === before + 2, 5_000);

    // The schema the next reset made is whole, with the account's settings.
    expect(await tables()).toEqual(created);
    expect(await settingsRecords()).toBe(1);
    // The counts start from zero, and a request after the reset stays counted.
    expect((await state()).imports).toBe(0);
    await importRequest();
    await Bun.sleep(500);
    expect((await state()).imports).toBe(1);
  },
  { timeout: 60_000 },
);

test.skipIf(!sql)(
  "runs the next reset after one that fails, and keeps serving",
  async () => {
    await importRequest();
    const next = await holdingDrops(async () => {
      const failing = sendReset();
      await until(async () => (await waitingDrops()) === 1, 10_000);
      const next = sendReset();
      await Bun.sleep(500);
      expect(await waitingDrops()).toBe(1);
      // The first reset's drop is cancelled, so that reset fails.
      await db()`
        SELECT pg_cancel_backend(pid) FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query = ${dropQuery()}`;
      const failed = await failing.response;
      expect(failed.status).toBe(500);
      expect(((await failed.json()) as { error: string }).error).toStartWith(
        "The reset failed: ",
      );
      // The next reset now waits at the drop.
      await until(async () => (await waitingDrops()) === 1, 10_000);
      expect(next.answered()).toBe(false);
      return next;
    });
    expect((await next.response).status).toBe(204);
    expect(await tables()).toEqual(created);
    expect(await settingsRecords()).toBe(1);
    expect((await state()).imports).toBe(0);
  },
  { timeout: 60_000 },
);

test.skipIf(!sql)("stops and drops its schema", async () => {
  await (await fetch(`${origin}/__stop`, { method: "POST" })).body?.cancel();
  expect(await harness?.exited).toBe(0);
  expect(await harnessSchemas(db())).not.toContain(schema);
});
