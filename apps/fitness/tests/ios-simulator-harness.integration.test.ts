/**
 * The Simulator flows' harness (`ios-simulator.harness.test.ts`), run as the
 * flows run it, on a port of its own against the test database. A reset whose
 * client stops waiting goes on in the harness, so the next reset waits for
 * it to finish before it drops the schema and clears the counts.
 */
import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";

const databaseUrl = process.env.FITNESS_TEST_DATABASE_URL ?? "";
if (process.env.CI && !databaseUrl)
  throw new Error("FITNESS_TEST_DATABASE_URL is required in CI.");

const sql = databaseUrl
  ? postgres(databaseUrl, { max: 2, onnotice: () => undefined })
  : null;
let harness: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
afterAll(async () => {
  if (harness?.exitCode === null) {
    harness.kill();
    await harness.exited;
  }
  await sql?.end();
});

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

test.skipIf(!sql)(
  "runs a reset after one whose client stopped waiting has finished",
  async () => {
    const db = sql as postgres.Sql;
    const port = freePort();
    const origin = `http://127.0.0.1:${port}`;
    const before = new Set(await harnessSchemas(db));
    harness = Bun.spawn(
      [process.execPath, "test", "tests/ios-simulator.harness.test.ts"],
      {
        cwd: new URL("..", import.meta.url).pathname,
        env: { ...process.env, FITNESS_IOS_SIM_PORT: String(port) },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    let output = "";
    for (const stream of [harness.stdout, harness.stderr])
      void (async () => {
        for await (const chunk of stream.pipeThrough(new TextDecoderStream()))
          output += chunk;
      })();
    const answers = async (path: string) =>
      (await fetch(`${origin}${path}`).catch(() => null))?.ok ?? false;
    await until(() => answers("/__state"), 60_000);
    const state = async () =>
      (await (await fetch(`${origin}/__state`)).json()) as {
        imports: number;
      };
    const importRequest = () =>
      fetch(`${origin}/api/health/import`, { method: "POST", body: "{}" });

    const [schema, ...others] = (await harnessSchemas(db)).filter(
      (name) => !before.has(name),
    );
    expect(others).toEqual([]);
    if (!schema) throw new Error("The harness created no schema.");
    const tables = async () =>
      (
        await db<{ name: string }[]>`
          SELECT table_name AS name FROM information_schema.tables
          WHERE table_schema = ${schema} ORDER BY table_name`
      ).map((row) => row.name);
    const created = await tables();
    expect(created).toContain("fitness_records");
    // Each reset waits at the schema's drop while another session reads a table.
    const waitingDrops = async () => {
      const [row] = await db<{ count: number }[]>`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE wait_event_type = 'Lock'
          AND query = ${`DROP SCHEMA IF EXISTS ${schema} CASCADE`}`;
      return row?.count ?? 0;
    };

    await (await importRequest()).body?.cancel();
    expect((await state()).imports).toBe(1);

    const reader = await db.reserve();
    try {
      await reader`BEGIN`;
      await reader.unsafe(
        `LOCK TABLE ${schema}.fitness_records IN ACCESS SHARE MODE`,
      );
      // The first reset's client gives up after a second while the reset
      // waits at the drop, as the flows' client does after its minute.
      const late = fetch(`${origin}/__reset`, {
        method: "POST",
        signal: AbortSignal.timeout(1_000),
      });
      await until(async () => (await waitingDrops()) === 1, 10_000);
      const abandoned = await late.then(
        () => null,
        (error: unknown) => error,
      );
      expect(abandoned).toBeInstanceOf(DOMException);
      expect((abandoned as DOMException).name).toBe("TimeoutError");

      let answered = false;
      const next = fetch(`${origin}/__reset`, { method: "POST" }).then(
        (response) => {
          answered = true;
          return response;
        },
      );
      // A failed check below stops the harness; that reset's error isn't the failure.
      next.catch(() => undefined);
      await Bun.sleep(1_000);
      // The next reset hasn't started its drop: only the first one waits.
      expect(await waitingDrops()).toBe(1);
      expect(answered).toBe(false);

      await reader`COMMIT`;
      const response = await next;
      expect(response.status).toBe(204);
    } finally {
      reader.release();
    }

    // Both resets finished, the late one first, and the schema the next
    // reset made is whole, with the account's settings.
    await until(
      () => output.split("harness POST /__reset 204").length === 3,
      5_000,
    );
    expect(await tables()).toEqual(created);
    const [settings] = await db<{ count: number }[]>`
      SELECT count(*)::int AS count FROM ${db(schema)}.fitness_records`;
    expect(settings?.count).toBe(1);
    // The counts start from zero, and a request after the reset stays counted.
    expect((await state()).imports).toBe(0);
    await (await importRequest()).body?.cancel();
    await Bun.sleep(500);
    expect((await state()).imports).toBe(1);

    await (await fetch(`${origin}/__stop`, { method: "POST" })).body?.cancel();
    expect(await harness.exited).toBe(0);
    expect(await harnessSchemas(db)).not.toContain(schema);
  },
  { timeout: 120_000 },
);
