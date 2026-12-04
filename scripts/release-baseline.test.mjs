import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  baselineReleaseStart,
  isBaselineDeployment,
  loadBaseline,
} from "./release-baseline.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const SHA = /^[a-f0-9]{40}$/;
const baseline = (change = {}) => ({
  importedAs: "2".repeat(40),
  source: {
    repository: "https://github.com/bentbrain/bent-mono",
    revision: "1".repeat(40),
  },
  website: { deployment: "dpl_live", commit: "3".repeat(40) },
  ios: {
    testFlightBuild: 41,
    recordsContract: 9,
    commit: "4".repeat(40),
    run: "https://github.com/bentbrain/bent-mono/actions/runs/7",
  },
  database: {
    recordsContract: 9,
    migrate: "5".repeat(40),
    raise: "6".repeat(40),
  },
  ...change,
});

async function withDirectory(use) {
  const directory = await mkdtemp(join(tmpdir(), "release-baseline-"));
  try {
    return await use(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
const writeBaseline = (directory, value) =>
  writeFile(join(directory, "release-baseline.json"), JSON.stringify(value));

test("the repository records its release baseline and the imported commit is in history", () => {
  const recorded = loadBaseline(root);
  assert.match(recorded.importedAs, SHA);
  assert.match(recorded.website.commit, SHA);
  assert.match(recorded.website.deployment, /^dpl_/);
  assert.equal(baselineReleaseStart(root), recorded.importedAs);
});

test("an incomplete baseline is refused", () =>
  withDirectory(async (directory) => {
    await writeBaseline(directory, baseline());
    assert.equal(loadBaseline(directory).importedAs, "2".repeat(40));
    for (const value of [
      {},
      baseline({ importedAs: "main" }),
      baseline({
        source: { repository: "https://github.com/bentbrain/other" },
      }),
      baseline({ website: { deployment: "live", commit: "3".repeat(40) } }),
      baseline({ website: { deployment: "dpl_live" } }),
      baseline({ ios: { ...baseline().ios, testFlightBuild: "41" } }),
      baseline({
        ios: { ...baseline().ios, run: "https://example.com/runs/7" },
      }),
      baseline({ database: { ...baseline().database, migrate: "HEAD" } }),
    ]) {
      await writeBaseline(directory, value);
      assert.throws(() => loadBaseline(directory), /missing or invalid/);
    }
  }));

test("the imported commit starts a range only when the checkout has it", () =>
  withDirectory(async (directory) => {
    const git = (...args) =>
      execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
    git("init", "--quiet");
    git("config", "user.email", "test@example.invalid");
    git("config", "user.name", "Test");
    git("commit", "--quiet", "--allow-empty", "-m", "imported");
    const head = git("rev-parse", "HEAD");
    await writeBaseline(directory, baseline({ importedAs: head }));
    assert.equal(baselineReleaseStart(directory), head);
    await writeBaseline(directory, baseline());
    assert.throws(
      () => baselineReleaseStart(directory),
      /missing from the checkout/,
    );
  }));

test("only the baseline's website deployment is the baseline production", () => {
  const recorded = baseline();
  const project = {
    id: "prj_fitness",
    accountId: "team_bent",
    name: "fitness",
  };
  const deployment = (change = {}) => ({
    id: "dpl_live",
    project: { id: "prj_fitness" },
    team: { id: "team_bent" },
    name: "fitness",
    target: "production",
    gitSource: { type: "github", ref: "main", sha: recorded.website.commit },
    meta: {
      githubCommitOrg: "bentbrain",
      githubCommitRepo: "bent-mono",
      githubCommitSha: recorded.website.commit,
    },
    ...change,
  });
  const accepts = (item, id = "dpl_live") =>
    isBaselineDeployment(item, id, project, recorded);
  assert.equal(accepts(deployment()), true);
  assert.equal(
    isBaselineDeployment(deployment(), "dpl_live", project, null),
    false,
  );
  // Another bent-mono deployment, such as an older one an Instant Rollback
  // restored, isn't the baseline.
  assert.equal(accepts(deployment({ id: "dpl_older" }), "dpl_older"), false);
  assert.equal(accepts(deployment(), "dpl_other"), false);
  for (const change of [
    { target: "preview" },
    { name: "other" },
    { project: { id: "prj_other" } },
    { team: { id: "team_other" } },
    { gitSource: { ...deployment().gitSource, ref: "feature" } },
    { gitSource: { ...deployment().gitSource, sha: "9".repeat(40) } },
    { meta: { ...deployment().meta, githubCommitRepo: "bent-fitness" } },
    { meta: { ...deployment().meta, githubCommitSha: "9".repeat(40) } },
  ])
    assert.equal(accepts(deployment(change)), false, JSON.stringify(change));
});

// The previous-release command, with GitHub answering every request with
// `reply`.
async function previousRelease(reply, extra = []) {
  return withDirectory(async (directory) => {
    const out = join(directory, "previous.txt");
    const mock = `data:text/javascript,globalThis.fetch=async()=>new Response(${encodeURIComponent(JSON.stringify(JSON.stringify(reply)))},{status:200})`;
    const env = { PATH: process.env.PATH, GH_TOKEN: "test-token" };
    try {
      const { stdout } = await run(
        process.execPath,
        [
          "--import",
          mock,
          "scripts/release-scope.mjs",
          "--previous-release-from",
          "deploy-fitness-ios.yml",
          "--deploy-step",
          "Submit the build to TestFlight",
          "--out",
          out,
          ...extra,
        ],
        { cwd: root, env },
      );
      return { status: 0, stdout, file: await readFile(out, "utf8") };
    } catch (error) {
      return { status: error.code, stderr: error.stderr };
    }
  });
}

test("with no release in this repository's history, the previous release is the imported commit", async () => {
  const { importedAs } = loadBaseline(root);
  const empty = await previousRelease({ total_count: 0, workflow_runs: [] });
  assert.equal(empty.status, 0);
  assert.equal(empty.file, `${importedAs}\n`);
  assert.match(empty.stdout, /starting from the imported commit/);

  // An unreadable reply refuses, and so does a history shorter than GitHub's
  // count of it.
  const unreadable = await previousRelease({ workflow_runs: "unreadable" });
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /Malformed workflow runs response/);
  for (const reply of [
    { total_count: 2, workflow_runs: [] },
    { workflow_runs: [] },
  ]) {
    const refused = await previousRelease(reply);
    assert.equal(refused.status, 1, JSON.stringify(reply));
    assert.match(refused.stderr, /previous release could not be found/);
  }

  // A named release must be confirmed by this repository's history.
  const named = await previousRelease({ total_count: 0, workflow_runs: [] }, [
    "--named-release",
    "f".repeat(40),
  ]);
  assert.equal(named.status, 1);
  assert.match(named.stderr, /named previous release has no successful deploy/);
});
