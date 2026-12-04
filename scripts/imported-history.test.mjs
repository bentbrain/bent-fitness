import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  importedReleaseStart,
  isImportedProductionDeployment,
  loadImport,
} from "./imported-history.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const SHA = /^[a-f0-9]{40}$/;
const record = (overrides = {}) => ({
  repository: "https://github.com/bentbrain/bent-mono",
  revision: "1".repeat(40),
  importedAs: "2".repeat(40),
  repositoryId: 456,
  releases: {
    website: "3".repeat(40),
    ios: "4".repeat(40),
    databaseMigrate: "5".repeat(40),
    databaseRaise: "6".repeat(40),
  },
  paths: ["apps/fitness"],
  ...overrides,
});

async function withDirectory(use) {
  const directory = await mkdtemp(join(tmpdir(), "imported-history-"));
  try {
    return await use(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
const writeImports = (directory, imports) =>
  writeFile(
    join(directory, "SOURCE_PROVENANCE.json"),
    JSON.stringify({ imports }),
  );

test("the repository records the bent-mono import and its imported commit is in history", () => {
  const imported = loadImport(root);
  assert.match(imported.revision, SHA);
  assert.match(imported.importedAs, SHA);
  for (const release of Object.values(imported.releases))
    assert.match(release, SHA);
  assert.equal(importedReleaseStart(root), imported.importedAs);
});

test("an incomplete or ambiguous import record is refused", () =>
  withDirectory(async (directory) => {
    await writeImports(directory, [record()]);
    assert.equal(loadImport(directory).importedAs, "2".repeat(40));
    for (const imports of [
      [],
      [record(), record()],
      [record({ repository: "https://github.com/bentbrain/other" })],
      [record({ importedAs: "main" })],
      [record({ revision: undefined })],
      [record({ repositoryId: "456" })],
      [record({ repositoryId: 0 })],
      [record({ releases: { website: "3".repeat(40) } })],
      [record({ releases: { ...record().releases, ios: "HEAD" } })],
      [
        record({
          releases: { ...record().releases, extra: "7".repeat(40) },
        }),
      ],
    ]) {
      await writeImports(directory, imports);
      assert.throws(() => loadImport(directory), /no valid record/);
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
    await writeImports(directory, [record({ importedAs: head })]);
    assert.equal(importedReleaseStart(directory), head);
    await writeImports(directory, [record()]);
    assert.throws(
      () => importedReleaseStart(directory),
      /missing from the checkout/,
    );
  }));

test("only the project's bent-mono production deployments are imported production", () => {
  const imported = loadImportFixture();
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
    gitSource: {
      type: "github",
      ref: "main",
      sha: imported.releases.website,
      repoId: 456,
    },
    meta: {
      githubCommitOrg: "bentbrain",
      githubCommitRepo: "bent-mono",
      githubCommitSha: imported.releases.website,
    },
    ...change,
  });
  const accepts = (item, id = "dpl_live") =>
    isImportedProductionDeployment(item, id, project, imported);
  assert.equal(accepts(deployment()), true);
  // An older bent-mono release, such as the target of an Instant Rollback.
  const older = "9".repeat(40);
  assert.equal(
    accepts(
      deployment({
        gitSource: { ...deployment().gitSource, sha: older },
        meta: { ...deployment().meta, githubCommitSha: older },
      }),
    ),
    true,
  );
  assert.equal(
    isImportedProductionDeployment(deployment(), "dpl_live", project, null),
    false,
  );
  assert.equal(accepts(deployment(), "dpl_other"), false);
  for (const change of [
    { target: "preview" },
    { name: "other" },
    { project: { id: "prj_other" } },
    { team: { id: "team_other" } },
    { gitSource: { ...deployment().gitSource, ref: "feature" } },
    { gitSource: { ...deployment().gitSource, repoId: 789 } },
    { gitSource: { ...deployment().gitSource, sha: "main" } },
    { meta: { ...deployment().meta, githubCommitRepo: "bent-fitness" } },
    { meta: { ...deployment().meta, githubCommitSha: "9".repeat(40) } },
  ])
    assert.equal(accepts(deployment(change)), false, JSON.stringify(change));
});

function loadImportFixture() {
  const { releases, importedAs, repositoryId, revision } = record();
  return { releases, importedAs, repositoryId, revision };
}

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
  const { importedAs } = loadImport(root);
  const empty = await previousRelease({ total_count: 0, workflow_runs: [] });
  assert.equal(empty.status, 0);
  assert.equal(empty.file, `${importedAs}\n`);
  assert.match(empty.stdout, /starting from the imported commit/);

  // An unreadable history never falls back.
  const unreadable = await previousRelease({ workflow_runs: "unreadable" });
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /Malformed workflow runs response/);

  // The imported commit can be named: it starts the widest range.
  const named = await previousRelease({ workflow_runs: "unreadable" }, [
    "--named-release",
    importedAs,
  ]);
  assert.equal(named.status, 0);
  assert.equal(named.file, `${importedAs}\n`);
  // Any other named release must be confirmed by this repository's history.
  const other = await previousRelease({ total_count: 0, workflow_runs: [] }, [
    "--named-release",
    "f".repeat(40),
  ]);
  assert.equal(other.status, 1);
  assert.match(other.stderr, /named previous release has no successful deploy/);
});

test("the database and iPhone release workflows can name the previous release", async () => {
  for (const [file, inputs] of [
    ["deploy-fitness-database.yml", 1],
    ["deploy-fitness-ios.yml", 2],
  ]) {
    const source = await readFile(
      join(root, ".github/workflows", file),
      "utf8",
    );
    assert.match(source, /\n {6}previous_release:\n/, file);
    assert.equal(
      source.match(/NAMED_RELEASE: \$\{\{ inputs\.previous_release \}\}/g)
        ?.length,
      inputs,
      file,
    );
    assert.match(source, /--named-release "\$NAMED_RELEASE"/, file);
  }
});
