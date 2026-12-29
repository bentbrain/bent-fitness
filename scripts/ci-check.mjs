import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { browserMatrix, includesPath, workspaceScope } from "./ci-scope.mjs";

const [task, app, part, total] = process.argv.slice(2);
const allowed = [
  "lint",
  "typecheck",
  "test",
  "knip",
  "build",
  "test:integration",
  "browser",
];
if (!allowed.includes(task)) throw new Error("Select a known workspace check.");

const selectedBrowser = task === "browser" && app ? `apps/${app}` : null;
if (
  selectedBrowser &&
  !browserMatrix({ packages: [{ path: selectedBrowser }] }).some(
    (entry) => String(entry.part) === part && String(entry.total) === total,
  )
) {
  throw new Error("Select a planned browser suite and shard.");
}
const scope = selectedBrowser
  ? null
  : workspaceScope(process.env, undefined, { browser: task === "browser" });
const affected = (directory) =>
  scope ? includesPath(scope, directory) : directory === selectedBrowser;
console.log(
  scope
    ? `CI: ${scope.reason}: ${scope.packages.map((item) => item.name).join(", ") || "no affected workspaces"}`
    : `CI: ${selectedBrowser} (${part}/${total})`,
);

// Disposable CI fixtures only. This runner never reads a production environment.
const env = {
  ...process.env,
  CI: "true",
  SKIP_ENV_VALIDATION: "1",
  FITNESS_TEST_DATABASE_URL: process.env.FITNESS_TEST_DATABASE_URL ?? "",
};

function run(command, args, cwd = process.cwd(), overrides = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...env, ...overrides },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function application(directory, script, overrides, args = []) {
  if (affected(directory))
    run("bun", ["run", script, ...args], resolve(directory), overrides);
}

if (task === "browser") {
  const shard =
    selectedBrowser && total !== "1" ? [`--shard=${part}/${total}`] : [];
  application(
    "apps/fitness",
    "test:browser",
    {
      VITE_CLERK_PUBLISHABLE_KEY: "",
      CLERK_SECRET_KEY: "",
      DATABASE_URL: "",
      FITNESS_ALLOWED_EMAILS: "",
    },
    shard,
  );
} else {
  // One repository-wide Prettier check covers every workspace.
  if (task === "lint") run("bun", ["run", "format:check"]);
  if (task === "test")
    run("node", [
      "--test",
      "scripts/public-source.test.mjs",
      "scripts/workspace.test.mjs",
      "scripts/ci-scope.test.mjs",
      "scripts/format.test.mjs",
      "scripts/release-scope.test.mjs",
      "scripts/release-vercel.test.mjs",
      "scripts/release-vercel-ci.test.mjs",
      "scripts/vercel-ignore-build.test.mjs",
    ]);
  // Knip reads every workspace together, so it sees a shared package's exports
  // that no app uses.
  if (task === "knip") run("bun", ["run", "knip"]);
  const packages = task === "knip" ? [] : scope.packages;
  if (packages.length)
    run(resolve("node_modules/.bin/turbo"), [
      "run",
      task,
      ...(task === "typecheck" ? ["check-types", "types:check"] : []),
      "--concurrency=2",
      ...packages.map((item) => `--filter=${item.name}`),
    ]);
}
