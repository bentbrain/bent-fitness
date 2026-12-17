// The Simulator flows: a development build signs in through synthetic Clerk
// OAuth, connects, allows or denies Health access and syncs the seeded
// samples to the real Fitness handlers on Postgres. Needs
// FITNESS_TEST_DATABASE_URL and Xcode with an iOS Simulator runtime.
//
//   FITNESS_TEST_DATABASE_URL=postgres://... node scripts/flows.mjs [flow]
//   node scripts/flows.mjs --build-only
//   node scripts/flows.mjs --prebuild-only && node scripts/flows.mjs --compile-only
//   FITNESS_TEST_DATABASE_URL=postgres://... node scripts/flows.mjs --prebuilt [flow]
//   node scripts/flows.mjs --boot-only
//
// --build-only builds the development app and the seeder against the
// harness, without a database. --prebuild-only generates the development
// project, and --compile-only then builds the app and the seeder from it, so
// CI can restore build caches keyed on the generated project between them.
// --prebuilt runs the flows on a build already
// in NATIVE_BUILD_DIR, such as one another CI job made: the app under
// app/Build/Products and the seeder's test products under seeder/Build/Products.
// --boot-only, on CI, starts booting the image's own Simulator and returns,
// so a job can set up while it boots; the flows then wait for that boot.
//
// The flows share one Simulator: on CI, the image's own iPhone 17 when it
// has one, otherwise a new one that the run removes at the end. It boots
// once, and Health Seed writes the synthetic samples once, before the first
// Apple Health flow. Each flow starts from a fresh account: the harness starts
// with the first flow's, before the Simulator boots, and resets before every
// later attempt. Before each flow Fitness is quit and removed, the
// Simulator's Keychain is reset and Fitness is installed again, so it starts
// signed out with Health access unanswered while Health keeps the samples.
// The harness and its schema are removed at the end.
// FITNESS_FLOW_BUDGET_SECONDS gives the flows a time budget, for a CI job's
// limit: booting has its own limit, each attempt, from resetting the harness
// to the end of its test, has its own limit and ends with time kept for the
// cleanup, and an attempt starts only when enough of the budget is left for
// a whole one.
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
const harnessID = crypto.randomUUID();
const args = process.argv.slice(2);
const modes = {
  "--build-only": "build",
  "--prebuild-only": "prebuild",
  "--compile-only": "compile",
  "--prebuilt": "prebuilt",
  "--boot-only": "boot",
};
const mode = modes[args[0]] ?? "full";
const building = ["build", "prebuild", "compile"].includes(mode);
const only = mode === "full" ? args[0] : args[1];
if (!building && mode !== "boot" && !process.env.FITNESS_TEST_DATABASE_URL) {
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
// Kept at the end of the budget for the Simulator: 30 seconds for a failed
// attempt's log, and a minute each for its shutdown and two deletions, which
// can take that long on CI's iOS 27.2 Simulators.
const cleanupMs = 210_000;
// Kept at the end of the budget for the harness to stop, dropping its schema.
// A harness still running then is killed.
const stopMs = 30_000;
// Each attempt's limit, from resetting the harness to the end of its test.
// An attempt starts only when the budget has this much left before the
// cleanup.
const attemptMs = 480_000;
// The seeding attempt's limit. Health on a newly booted iOS 27.2 Simulator
// can be slow to answer a first request for access, so Health Seed waits up
// to 9 minutes for it, after Search.
const seedMs = 720_000;
// With a budget, a Simulator that boots or installs slowly ends early.
const bootMs = 240_000;
const installMs = 180_000;
// The development app, which each flow installs afresh.
const appId = "build.bent.fitness.dev";

// The harness has a minute to start answering, each request included.
async function waitForHarness() {
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    if (harness.exitCode !== null) throw new Error("The test harness exited before it was ready.");
    try {
      const response = await fetch(`${origin}/__instance`, {
        signal: AbortSignal.timeout(Math.max(1, end - Date.now())),
      });
      if (response.ok && (await response.text()) === harnessID) return;
    } catch {
      // Not listening yet, or too slow to answer.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The harness did not start within a minute.");
}

/** The time left before `end`, for a command's timeout; none without an end. */
const until = (end) => (end === null ? undefined : Math.max(1000, end - Date.now()));

/**
 * Finds the Simulator for the run. On CI, the image's own iPhone 17 on the
 * newest runtime that supports it is used when there is one; otherwise the
 * run creates one and removes it at the end, or with `create: false` returns
 * null. `created` tells which. `booted` tells whether it is booted or booting,
 * as it is after --boot-only.
 */
function simulatorForRun(end, { create = true } = {}) {
  const list = (what) =>
    JSON.parse(
      execFileSync("xcrun", ["simctl", "list", what, "available", "-j"], {
        encoding: "utf8",
        timeout: until(end),
        killSignal: "SIGKILL",
      }),
    );
  // The last iPhone a runtime lists changes with each Xcode and can be a new
  // form factor, and a runtime can be made for one model only, as one of
  // the iOS 27.2 runtimes is. The flows use one standard model on the newest
  // runtime that supports it.
  const runtime = list("runtimes")
    .runtimes.filter((r) => r.platform === "iOS" && r.supportedDeviceTypes.some((t) => t.name === SIMULATOR_DEVICE))
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))[0];
  if (!runtime) throw new Error(`No installed iOS Simulator runtime supports the ${SIMULATOR_DEVICE}.`);
  const type = runtime.supportedDeviceTypes.find((t) => t.name === SIMULATOR_DEVICE);
  if (process.env.CI) {
    const existing = (list("devices").devices[runtime.identifier] ?? []).find(
      (device) => device.deviceTypeIdentifier === type.identifier,
    );
    if (existing)
      return { udid: existing.udid, created: false, booted: ["Booted", "Booting"].includes(existing.state) };
  }
  if (!create) return null;
  const udid = execFileSync("xcrun", ["simctl", "create", "Fitness flows", type.identifier, runtime.identifier], {
    encoding: "utf8",
    timeout: until(end),
    killSignal: "SIGKILL",
  }).trim();
  return { udid, created: true, booted: false };
}

/**
 * Shuts the Simulator down, and removes one the run created, trying the
 * deletion twice. Returns whether a created Simulator is gone, and names
 * one that stays at once, in case the run stops before its summary.
 */
function releaseSimulator({ udid, created }) {
  const bounded = { stdio: "inherit", timeout: 60_000, killSignal: "SIGKILL" };
  spawnSync("xcrun", ["simctl", "shutdown", udid], bounded);
  if (!created) return true;
  for (let i = 0; i < 2; i++) if (spawnSync("xcrun", ["simctl", "delete", udid], bounded).status === 0) return true;
  console.error(`The Simulator ${udid} could not be removed.`);
  return false;
}

// The image's Simulator takes minutes to come up on its first boot, so CI
// starts it before setting up. The flows wait for it with bootstatus within
// their boot limit. A boot that fails to start here is left to the flows.
if (mode === "boot") {
  try {
    const simulator = process.env.CI ? simulatorForRun(Date.now() + 60_000, { create: false }) : null;
    if (!simulator) {
      console.log("No Simulator of the image's to boot ahead; the flows boot their own.");
    } else if (!simulator.booted) {
      console.log(`$ xcrun simctl boot ${simulator.udid}`);
      const boot = spawnSync("xcrun", ["simctl", "boot", simulator.udid], {
        stdio: "inherit",
        timeout: 60_000,
        killSignal: "SIGKILL",
      });
      if (boot.status !== 0) console.error("The Simulator didn't start booting; the flows boot it.");
    }
  } catch (error) {
    console.error(`The Simulator didn't start booting (${error.message}); the flows boot it.`);
  }
  process.exit(0);
}

// Build the development variant against the harness, and the seeder.
const env = { ...process.env, ...build };
if (mode !== "prebuilt" && mode !== "compile") run("node", ["scripts/native.mjs", "prebuild"], { env });
if (mode === "prebuild") {
  console.log("Generated the development project for the Simulator flows.");
  process.exit(0);
}
if (mode !== "prebuilt") {
  run("node", ["scripts/native.mjs", "build"], { env });
  run("node", ["scripts/native.mjs", "seeder"], { env });
}
if (building) {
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

const standalone = ["testSearchRunActionsKeepTheOpenRunForm", "testWeekEditorShowsSelectableSessions"];
const health = [
  "testDeniedHealthAccessSendsNothing",
  "testPartialHealthAccessHoldsRunsWithoutDistance",
  "testAllowedHealthAccessSyncsTheSeededHistory",
  "testNutritionBothWays",
];
// The account each flow starts with, in the harness reset's query form; an
// empty account for the rest. Search needs a run planned for today.
const accounts = { testSearchRunActionsKeepTheOpenRunForm: "today=run" };
// Search and Week can run while Health starts up on the new Simulator.
// Seed Health once before the first flow that needs it.
const chosen = only ? [only] : [...standalone, ...health];
const needsHealth = chosen.filter((name) => !standalone.includes(name));
const flow = (name) => ({ name, app: true, account: accounts[name] ?? "" });
const steps = [
  ...chosen.filter((name) => standalone.includes(name)).map(flow),
  ...(needsHealth.length ? [{ name: "seed", test: "SeedTests/testSeedsSyntheticSamples", limit: seedMs }] : []),
  ...needsHealth.map(flow),
];
// The harness starts with the first flow's account, before the Simulator
// boots, so that flow's first attempt needs no reset. On CI a reset while the
// Simulator finishes booting can take more than its minute. Health Seed
// doesn't use the harness, so the account stays fresh through seeding.
let fresh = steps.find((step) => step.app);

// The harness serves every flow, so it runs for up to an hour: its test
// timeout, and the Fitness test deadline, which is 15 minutes by default.
const harnessLimitMs = "3600000";
const harness = spawn("bun", ["test", "tests/ios-simulator.harness.test.ts", "--timeout", harnessLimitMs], {
  cwd: fitness,
  stdio: "inherit",
  env: {
    ...process.env,
    FITNESS_IOS_SIM_PORT: String(port),
    FITNESS_IOS_SIM_INSTANCE: harnessID,
    FITNESS_IOS_SIM_TIMEZONE: timezone,
    FITNESS_IOS_SIM_ACCOUNT: fresh?.account ?? "",
    FITNESS_TEST_DEADLINE_MS: harnessLimitMs,
  },
});
const harnessExited = new Promise((resolve) => harness.once("exit", resolve));
let failed = false;
let simulator;
let ownsHarness = false;
try {
  await waitForHarness();
  ownsHarness = true;
  mkdirSync(buildDir, { recursive: true });
  // The time left before the cleanup.
  const deadline = budgetEnd === null ? null : budgetEnd - stopMs - cleanupMs;
  // The Simulator boots once for every flow.
  const bootEnd = deadline === null ? null : Math.min(deadline, Date.now() + bootMs);
  simulator = simulatorForRun(bootEnd);
  const { udid } = simulator;
  if (!simulator.booted) run("xcrun", ["simctl", "boot", udid], { timeout: until(bootEnd) });
  run("xcrun", ["simctl", "bootstatus", udid, "-b"], { timeout: until(bootEnd) });

  let installed = false;
  const attempt = async (step, number) => {
    const limit = step.limit ?? attemptMs;
    if (deadline !== null && deadline - Date.now() < limit) {
      console.error(`${step.name}, attempt ${number}: not enough of the time budget is left for an attempt.`);
      return false;
    }
    const end = deadline === null ? null : Date.now() + limit;
    try {
      if (step.app) {
        // Each attempt starts from a fresh account and zero request counts.
        // The harness started with the first flow's; every other attempt
        // resets it, and a reset that fails or doesn't answer in time fails
        // the attempt.
        if (step !== fresh) await resetHarness(origin, end, step.account);
        fresh = undefined;
        // Removing Fitness clears its Health access, and resetting the
        // Keychain its sign-in and device key, which outlast the app.
        const installEnd = end === null ? null : Math.min(end, Date.now() + installMs);
        if (installed) {
          // Uninstalling Fitness while an earlier flow left it running can
          // hang for minutes, so it is quit first; it may not be running.
          spawnSync("xcrun", ["simctl", "terminate", udid, appId], {
            stdio: "inherit",
            timeout: until(installEnd),
            killSignal: "SIGKILL",
          });
          run("xcrun", ["simctl", "uninstall", udid, appId], { timeout: until(installEnd) });
        }
        installed = false;
        run("xcrun", ["simctl", "keychain", udid, "reset"], { timeout: until(installEnd) });
        run("xcrun", ["simctl", "install", udid, appPath], { timeout: until(installEnd) });
        installed = true;
      }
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
          join(buildDir, `flows-${step.name}-${number}-${Date.now()}.xcresult`),
          `-only-testing:SimulatorFlows/${step.test ?? `SyncFlowTests/${step.name}`}`,
          // The verbose diagnostics XCTest collects after a failure keep
          // xcodebuild running for minutes, time a retry needs; the result
          // bundle and the app's log are kept.
          "-collect-test-diagnostics",
          "never",
          "test-without-building",
        ],
        {
          cwd: seeder,
          // The flow's test reads the account it starts with, so it doesn't reset the harness again.
          env: {
            ...process.env,
            TEST_RUNNER_FITNESS_SIM_ORIGIN: origin,
            TEST_RUNNER_FITNESS_SIM_ACCOUNT: step.account ?? "",
          },
          timeout: until(end),
        },
      );
      return true;
    } catch (error) {
      console.error(`${step.name}, attempt ${number}: ${error.message}`);
      // Keep the apps' own logs for the failed attempt; Fitness records codes
      // only. Collecting them is bounded, so it leaves time for the retry.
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
          'process BEGINSWITH "bentFitness" OR process == "HealthSeed"',
        ],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, killSignal: "SIGKILL" },
      );
      writeFileSync(join(buildDir, `flows-${step.name}-${number}-app.log`), log.stdout ?? "");
      return false;
    }
  };
  // A step that fails runs once more on the same Simulator, after Fitness is
  // installed again. Both attempts are logged.
  for (const step of steps) {
    if (await attempt(step, 1)) continue;
    console.error(`${step.name} failed; running it again.`);
    if (!(await attempt(step, 2))) failed = true;
  }
} catch (error) {
  console.error(error.message);
  failed = true;
} finally {
  if (!ownsHarness) harness.kill();
  let timer;
  const stopped = await Promise.race([
    (ownsHarness && harness.exitCode === null ? post(`${origin}/__stop`) : Promise.resolve()).then(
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
  if (simulator && !releaseSimulator(simulator)) failed = true;
}
if (failed) process.exit(1);
console.log("Simulator flows passed.");
