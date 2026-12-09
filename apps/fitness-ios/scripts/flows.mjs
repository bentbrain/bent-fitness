// The Simulator flows: a development build signs in through synthetic Clerk
// OAuth, connects, allows or denies Health access and syncs the seeded
// samples to the real Fitness handlers on Postgres. Needs
// FITNESS_TEST_DATABASE_URL and Xcode with an iOS Simulator runtime.
//
//   FITNESS_TEST_DATABASE_URL=postgres://... node scripts/flows.mjs [flow]
//   node scripts/flows.mjs --build-only
//   FITNESS_TEST_DATABASE_URL=postgres://... node scripts/flows.mjs --prebuilt [flow]
//
// --build-only builds the development app and the seeder against the
// harness, without a database. --prebuilt runs the flows on a build already
// in NATIVE_BUILD_DIR, such as one another CI job made: the app under
// app/Build/Products and the seeder's test products under seeder/Build/Products.
//
// Each flow runs on a new Simulator with a fresh install, so Health access
// starts unanswered. The Simulator, the harness and its schema are removed
// at the end. FITNESS_FLOW_BUDGET_SECONDS gives the flows a time budget, for
// a CI job's limit: each attempt, from resetting the harness to the end of
// its test, must finish with time kept for its cleanup; the reset, booting
// and installing each have their own limit, so a slow harness or Simulator
// ends its attempt early; and a retry starts only when enough of the budget
// is left for a whole attempt.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { post, resetHarness } from "./flow-harness.mjs";

const app = resolve(fileURLToPath(new URL("..", import.meta.url)));
const fitness = resolve(app, "../fitness");
const seeder = join(app, "tools/health-seed");
/** The Simulator model the flows run on, on the newest iOS runtime. */
const SIMULATOR_DEVICE = "iPhone 17";
// Build output stays in this user's caches unless NATIVE_BUILD_DIR names another place.
const buildDir = resolve(process.env.NATIVE_BUILD_DIR || join(homedir(), "Library/Caches/fitness-ios-build"));
const port = Number(process.env.FITNESS_IOS_SIM_PORT || 39125);
const origin = `http://127.0.0.1:${port}`;
const args = process.argv.slice(2);
const mode = args[0] === "--build-only" ? "build" : args[0] === "--prebuilt" ? "prebuilt" : "full";
const only = mode === "full" ? args[0] : args[1];
if (mode !== "build" && !process.env.FITNESS_TEST_DATABASE_URL) {
  console.error("Set FITNESS_TEST_DATABASE_URL to a Postgres database for the harness.");
  process.exit(2);
}
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const build = {
  APP_VARIANT: "development",
  FITNESS_ORIGIN: origin,
  FITNESS_OAUTH_ISSUER: origin,
  FITNESS_OAUTH_CLIENT_ID: "client_synthetic_ios",
  NATIVE_BUILD_DIR: buildDir,
};

function run(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", cwd: app, killSignal: "SIGKILL", ...options });
  if (result.error?.code === "ETIMEDOUT") throw new Error(`${command} passed the attempt's deadline`);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

const budgetSeconds = Number(process.env.FITNESS_FLOW_BUDGET_SECONDS || 0);
if (!Number.isFinite(budgetSeconds) || budgetSeconds < 0)
  throw new Error("FITNESS_FLOW_BUDGET_SECONDS must be a number of seconds, or unset.");
const budgetEnd = budgetSeconds > 0 ? Date.now() + budgetSeconds * 1000 : null;
// Kept from each attempt for its log and the Simulator's removal: 30 seconds
// for the log read, and a minute each for the shutdown and two deletions,
// which can take that long on CI's iOS 27.2 Simulators.
const cleanupMs = 210_000;
// Kept at the end of the budget for the harness to stop, dropping its schema.
// A harness still running then is killed.
const stopMs = 30_000;
// An attempt starts only with this much time left before its cleanup. On
// CI's iOS 27.2 Simulators, passing attempts take about 11 to 12 minutes,
// from creating the Simulator to the end of the flow, and an attempt runs on
// to its deadline. A first attempt that waits out Health Seed's 7 minutes
// still leaves 15 for the retry.
const attemptMs = 900_000;
// With a budget, a Simulator that boots or installs slowly ends its attempt early.
const bootMs = 300_000;
const installMs = 180_000;

// The harness has a minute to start answering, each request included.
async function waitForHarness() {
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    try {
      if ((await fetch(`${origin}/__state`, { signal: AbortSignal.timeout(Math.max(1, end - Date.now())) })).ok) return;
    } catch {
      // Not listening yet, or too slow to answer.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The harness did not start within a minute.");
}

/**
 * Creates a Simulator for one attempt. `left` gives the time left before the
 * attempt's deadline, read again for each command. The attempt boots it.
 */
function newSimulator(left) {
  const bounded = () => ({ encoding: "utf8", timeout: left(), killSignal: "SIGKILL" });
  // The last iPhone a runtime lists changes with each Xcode and can be a new
  // form factor, and a runtime can be made for one model only, as one of
  // the iOS 27.2 runtimes is. The flows use one standard model on the newest
  // runtime that supports it.
  const runtime = JSON.parse(execFileSync("xcrun", ["simctl", "list", "runtimes", "available", "-j"], bounded()))
    .runtimes.filter((r) => r.platform === "iOS" && r.supportedDeviceTypes.some((t) => t.name === SIMULATOR_DEVICE))
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))[0];
  if (!runtime) throw new Error(`No installed iOS Simulator runtime supports the ${SIMULATOR_DEVICE}.`);
  const type = runtime.supportedDeviceTypes.find((t) => t.name === SIMULATOR_DEVICE);
  return execFileSync(
    "xcrun",
    ["simctl", "create", "Fitness flows", type.identifier, runtime.identifier],
    bounded(),
  ).trim();
}

/**
 * Removes a Simulator, trying the deletion twice. Returns whether it is gone,
 * and names a Simulator that stays at once, in case the run stops before its
 * summary.
 */
function removeSimulator(udid) {
  const bounded = { stdio: "inherit", timeout: 60_000, killSignal: "SIGKILL" };
  spawnSync("xcrun", ["simctl", "shutdown", udid], bounded);
  for (let i = 0; i < 2; i++) if (spawnSync("xcrun", ["simctl", "delete", udid], bounded).status === 0) return true;
  console.error(`The Simulator ${udid} could not be removed.`);
  return false;
}
/** Simulators the run could not remove; the run fails and names them. */
const leftovers = [];

// Build the development variant against the harness, and the seeder.
const env = { ...process.env, ...build };
if (mode !== "prebuilt") {
  run("node", ["scripts/native.mjs", "prebuild"], { env });
  run("node", ["scripts/native.mjs", "build"], { env });
  run("node", ["scripts/native.mjs", "seeder"], { env });
}
if (mode === "build") {
  console.log("Built the development app and the seeder for the Simulator flows.");
  process.exit(0);
}
// A prebuilt app has no generated project beside it, so its path is fixed.
const appPath =
  mode === "prebuilt"
    ? join(buildDir, "app/Build/Products/Release-iphonesimulator/bentFitnessDev.app")
    : execFileSync("node", ["scripts/native.mjs", "app-path"], { cwd: app, encoding: "utf8", env })
        .trim()
        .split("\n")
        .at(-1);
// A prebuilt seeder runs from its test run file, which names its products
// relative to itself.
const testRun =
  mode === "prebuilt"
    ? readdirSync(join(buildDir, "seeder/Build/Products"))
        .filter((name) => name.endsWith(".xctestrun"))
        .map((name) => join(buildDir, "seeder/Build/Products", name))
    : [];
if (mode === "prebuilt" && (!existsSync(appPath) || testRun.length !== 1))
  throw new Error(`The prebuilt app or the seeder's single test run file is missing under ${buildDir}.`);

// The harness serves every flow, so it runs for up to an hour: its test
// timeout, and the Fitness test deadline, which is 15 minutes by default.
const harnessLimitMs = "3600000";
const harness = spawn("bun", ["test", "tests/ios-simulator.harness.test.ts", "--timeout", harnessLimitMs], {
  cwd: fitness,
  stdio: "inherit",
  env: {
    ...process.env,
    FITNESS_IOS_SIM_PORT: String(port),
    FITNESS_IOS_SIM_TIMEZONE: timezone,
    FITNESS_TEST_DEADLINE_MS: harnessLimitMs,
  },
});
const harnessExited = new Promise((resolve) => harness.once("exit", resolve));
let failed = false;
try {
  await waitForHarness();
  mkdirSync(buildDir, { recursive: true });
  const flows = (only ? [only] : null) ?? [
    "testDeniedHealthAccessSendsNothing",
    "testAllowedHealthAccessSyncsTheSeededHistory",
    "testPartialHealthAccessHoldsRunsWithoutDistance",
    "testSearchRunActionsKeepTheOpenRunForm",
  ];
  // A flow that fails runs once more on a new Simulator: a newly booted
  // Simulator can time out launching an app. Both attempts are logged.
  const attempt = async (flow, number) => {
    // The attempt ends early enough to leave its cleanup and the harness's
    // stop in the budget.
    const deadline = budgetEnd === null ? null : budgetEnd - stopMs - cleanupMs;
    if (deadline !== null && deadline - Date.now() < attemptMs) {
      console.error(`${flow}, attempt ${number}: not enough of the time budget is left for an attempt.`);
      return false;
    }
    const left = () => (deadline === null ? undefined : Math.max(1000, deadline - Date.now()));
    let udid;
    try {
      // Each attempt starts from an empty account and zero request counts. A
      // reset that fails or doesn't answer in time fails the attempt.
      await resetHarness(origin, deadline);
      udid = newSimulator(left);
      // With a budget, booting and installing each have a limit of their own.
      const capped = (ms) => {
        const end = deadline === null ? null : Math.min(deadline, Date.now() + ms);
        return () => (end === null ? undefined : Math.max(1000, end - Date.now()));
      };
      const booting = capped(bootMs);
      run("xcrun", ["simctl", "boot", udid], { timeout: booting() });
      run("xcrun", ["simctl", "bootstatus", udid, "-b"], { timeout: booting() });
      run("xcrun", ["simctl", "install", udid, appPath], { timeout: capped(installMs)() });
      const source =
        mode === "prebuilt"
          ? ["-xctestrun", testRun[0]]
          : ["-project", "HealthSeed.xcodeproj", "-scheme", "HealthSeed", "-configuration", "Release"];
      run(
        "xcodebuild",
        [
          ...source,
          "-destination",
          `id=${udid}`,
          ...(mode === "prebuilt" ? [] : ["-derivedDataPath", join(buildDir, "seeder")]),
          "-resultBundlePath",
          join(buildDir, `flows-${flow}-${number}-${Date.now()}.xcresult`),
          `-only-testing:SimulatorFlows/SyncFlowTests/${flow}`,
          // The verbose diagnostics XCTest collects after a failure keep
          // xcodebuild running for minutes, time a retry needs; the result
          // bundle and the app's log are kept.
          "-collect-test-diagnostics",
          "never",
          "test-without-building",
        ],
        { cwd: seeder, env: { ...process.env, TEST_RUNNER_FITNESS_SIM_ORIGIN: origin }, timeout: left() },
      );
      return true;
    } catch (error) {
      console.error(`${flow}, attempt ${number}: ${error.message}`);
      if (!udid) return false;
      // Keep the app's own log for the failed flow; it records codes only.
      // Collecting it is bounded, so it leaves time for the retry.
      const log = spawnSync(
        "xcrun",
        [
          "simctl",
          "spawn",
          udid,
          "log",
          "show",
          "--last",
          "10m",
          "--style",
          "compact",
          "--predicate",
          'process BEGINSWITH "bentFitness"',
        ],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, killSignal: "SIGKILL" },
      );
      writeFileSync(join(buildDir, `flows-${flow}-${number}-app.log`), log.stdout ?? "");
      return false;
    } finally {
      if (udid && !removeSimulator(udid)) leftovers.push(udid);
    }
  };
  for (const flow of flows) {
    if (await attempt(flow, 1)) continue;
    console.error(`${flow} failed; running it again on a new Simulator.`);
    if (!(await attempt(flow, 2))) failed = true;
  }
} finally {
  let timer;
  const stopped = await Promise.race([
    post(`${origin}/__stop`).then(
      () => harnessExited.then(() => true),
      () => {
        harness.kill();
        return harnessExited.then(() => true);
      },
    ),
    new Promise((resolve) => (timer = setTimeout(resolve, stopMs, false))),
  ]);
  clearTimeout(timer);
  if (!stopped && harness.exitCode === null && harness.signalCode === null) {
    console.error(`The harness did not stop within ${stopMs / 1000} seconds, so it was killed.`);
    harness.kill("SIGKILL");
    await harnessExited;
    failed = true;
  }
}
if (leftovers.length) {
  console.error(`These Simulators could not be removed: ${leftovers.join(", ")}`);
  failed = true;
}
if (failed) process.exit(1);
console.log("Simulator flows passed.");
