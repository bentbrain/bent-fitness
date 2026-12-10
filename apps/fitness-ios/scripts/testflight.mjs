// TestFlight automation for bent Fitness through the App Store Connect API, run by the
// Public beta job of the Deploy Fitness iOS workflow (.github/workflows/deploy-fitness-ios.yml).
//
//   public-beta --app-id <id> --group <name> [--limit-minutes <minutes>]
//       Reads RELEASE_SHA, RELEASE_RECORD (the build job's release record),
//       SUBMISSION_RECORD (the submit job's submission record), ASC_ISSUER_ID, ASC_KEY_ID
//       and ASC_PRIVATE_KEY. Waits for App Store Connect to finish processing the build,
//       adds it to the external group, sets What to Test from the commits since the
//       previous release, turns on tester notifications and submits the build for Beta App
//       Review. Running it again for the same build changes nothing that is already done.
//
// The API key signs a short-lived token and is sent only to api.appstoreconnect.apple.com.
import { execFileSync } from "node:child_process";
import { createPrivateKey, sign } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.appstoreconnect.apple.com";
const MINUTE = 60_000;
const TOKEN_LIFETIME_SECONDS = 15 * 60;
const WHATS_NEW_LIMIT = 4000;

export class TestFlightError extends Error {}

const fail = (message) => {
  throw new TestFlightError(message);
};

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An App Store Connect API token, valid for 15 minutes from `now`. */
export function apiToken({ issuerId, keyId, privateKey }, now = Date.now()) {
  if (!issuerId || !keyId || !privateKey) fail("Set the App Store Connect issuer ID, key ID and private key.");
  const issuedAt = Math.floor(now / 1000);
  const header = base64url({ alg: "ES256", kid: keyId, typ: "JWT" });
  const payload = base64url({
    iss: issuerId,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME_SECONDS,
    aud: "appstoreconnect-v1",
  });
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: createPrivateKey(privateKey),
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${signature.toString("base64url")}`;
}

/** App Store Connect's error codes and titles, which name the problem without echoing request data. */
function apiErrors(body) {
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  return errors
    .map((error) => [error?.code, error?.title].filter((part) => typeof part === "string").join(": "))
    .filter(Boolean)
    .join("; ");
}

export class ApiError extends TestFlightError {
  constructor(method, path, status, body) {
    const detail = apiErrors(body);
    super(`App Store Connect answered ${method} ${path.split("?")[0]} with ${status}${detail ? ` (${detail})` : ""}.`);
    this.status = status;
  }
}

/** A client for the App Store Connect API that refreshes its token before it expires. */
export function apiClient(credentials, { fetch = globalThis.fetch, now = Date.now } = {}) {
  let cached = null;
  const token = () => {
    const time = now();
    if (!cached || cached.expires - time < MINUTE)
      cached = { value: apiToken(credentials, time), expires: time + TOKEN_LIFETIME_SECONDS * 1000 };
    return cached.value;
  };
  async function request(method, path, body) {
    const url = path.startsWith(`${API}/`) ? path : `${API}${path}`;
    if (!path.startsWith("/") && !path.startsWith(`${API}/`))
      fail("App Store Connect returned a link to another host.");
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(MINUTE),
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!response.ok) throw new ApiError(method, path, response.status, json);
    return json;
  }
  async function* pages(path) {
    let next = path;
    while (next) {
      const page = await request("GET", next);
      yield page;
      next = page?.links?.next;
    }
  }
  return { request, pages };
}

/** The external beta group named `name`. */
export async function findGroup(api, appId, name) {
  const query = new URLSearchParams({ "filter[app]": appId, "filter[name]": name, limit: "200" });
  const groups = (await api.request("GET", `/v1/betaGroups?${query}`))?.data ?? [];
  const matches = groups.filter((group) => group?.attributes?.name === name);
  if (matches.length !== 1) fail(`Found ${matches.length} TestFlight groups named "${name}"; expected one.`);
  const [group] = matches;
  if (group.attributes.isInternalGroup) fail(`The TestFlight group "${name}" is internal; name an external group.`);
  return group;
}

// External build states after processing in which the build is waiting for, in or past Beta App Review.
const SUBMITTED = new Set([
  "WAITING_FOR_BETA_REVIEW",
  "IN_BETA_REVIEW",
  "BETA_APPROVED",
  "READY_FOR_BETA_TESTING",
  "IN_BETA_TESTING",
]);
const STILL_PROCESSING = new Set(["PROCESSING", "IN_EXPORT_COMPLIANCE_REVIEW"]);

/** The build once App Store Connect has processed it, with its beta detail. */
export async function processedBuild(api, { appId, version, buildNumber, limitMs, sleep, now, log }) {
  const query = new URLSearchParams({
    "filter[app]": appId,
    "filter[version]": buildNumber,
    "filter[preReleaseVersion.version]": version,
    include: "buildBetaDetail",
    limit: "2",
  });
  const deadline = now() + limitMs;
  let reported = "";
  for (;;) {
    const reply = await api.request("GET", `/v1/builds?${query}`);
    const builds = reply?.data ?? [];
    if (builds.length > 1) fail(`App Store Connect lists more than one build ${version} (${buildNumber}).`);
    const [build] = builds;
    const detail = build
      ? (reply.included ?? []).find(
          (item) => item?.type === "buildBetaDetails" && item.id === build.relationships?.buildBetaDetail?.data?.id,
        )
      : undefined;
    const processing = build?.attributes?.processingState;
    const external = detail?.attributes?.externalBuildState;
    if (processing === "FAILED" || processing === "INVALID")
      fail(`App Store Connect couldn't process build ${version} (${buildNumber}): ${processing}.`);
    if (processing === "VALID" && detail && !STILL_PROCESSING.has(external)) return { build, detail };
    const state = !build
      ? "waiting for App Store Connect to list it"
      : `${processing}, ${external ?? "no beta detail"}`;
    if (state !== reported) {
      log(`Build ${version} (${buildNumber}): ${state}.`);
      reported = state;
    }
    if (now() >= deadline)
      fail(`Build ${version} (${buildNumber}) wasn't ready for external testing within ${limitMs / MINUTE} minutes.`);
    await sleep(MINUTE);
  }
}

const RELEASE_NOTE = /^(feat|fix|perf)(\((fitness|fitness-ios)\))?!?: (.+?)(?: \(#\d+\))?$/;

/** What to Test for testers: the app's features and fixes from the release range's commit subjects. */
export function whatToTest(subjects) {
  const notes = [];
  for (const subject of subjects) {
    const match = RELEASE_NOTE.exec(subject.trim());
    if (!match) continue;
    const text = match[4].trim();
    if (!text) continue;
    const line = `- ${text[0].toUpperCase()}${text.slice(1)}`;
    if (!notes.includes(line)) notes.push(line);
  }
  if (notes.length === 0) return "This build has no user-facing changes since the last beta.";
  const header = "Changes since the last beta:";
  const kept = [];
  let length = header.length;
  for (const line of notes) {
    if (length + 1 + line.length > WHATS_NEW_LIMIT - 40) {
      kept.push(`- And ${notes.length - kept.length} more changes.`);
      break;
    }
    kept.push(line);
    length += 1 + line.length;
  }
  return [header, ...kept].join("\n");
}

/** The first-parent commit subjects from `previous`, a checked commit SHA, to HEAD in the checkout. */
function commitSubjects(previous) {
  return execFileSync("git", ["log", "--first-parent", "--format=%s", `${previous}..HEAD`], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
}

async function setWhatToTest(api, appId, buildId, text) {
  const app = await api.request("GET", `/v1/apps/${appId}?fields[apps]=primaryLocale`);
  const locale = app?.data?.attributes?.primaryLocale;
  if (!locale) fail("App Store Connect didn't return the app's primary locale.");
  const existing = (await api.request("GET", `/v1/builds/${buildId}/betaBuildLocalizations?limit=50`))?.data ?? [];
  const current = existing.find((item) => item?.attributes?.locale === locale);
  if (current?.attributes?.whatsNew === text) return;
  if (current)
    await api.request("PATCH", `/v1/betaBuildLocalizations/${current.id}`, {
      data: { type: "betaBuildLocalizations", id: current.id, attributes: { whatsNew: text } },
    });
  else
    await api.request("POST", "/v1/betaBuildLocalizations", {
      data: {
        type: "betaBuildLocalizations",
        attributes: { locale, whatsNew: text },
        relationships: { build: { data: { type: "builds", id: buildId } } },
      },
    });
}

const IN_REVIEW = new Set(["WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW"]);
const REVIEW_POLL_MS = 5 * MINUTE;

/** The build numbers of other builds of `version` that are waiting for or in Beta App Review. */
async function buildsInReview(api, { appId, version, buildId }) {
  const query = new URLSearchParams({
    "filter[app]": appId,
    "filter[preReleaseVersion.version]": version,
    include: "buildBetaDetail",
    limit: "200",
  });
  const reply = await api.request("GET", `/v1/builds?${query}`);
  const details = new Map(
    (reply?.included ?? [])
      .filter((item) => item?.type === "buildBetaDetails")
      .map((item) => [item.id, item.attributes?.externalBuildState]),
  );
  return (reply?.data ?? [])
    .filter(
      (build) => build.id !== buildId && IN_REVIEW.has(details.get(build.relationships?.buildBetaDetail?.data?.id)),
    )
    .map((build) => build.attributes?.version);
}

/**
 * Submits the build for Beta App Review. Apple reviews one build of a version at a time, so
 * while another build of the version is waiting for or in review, it checks again every five
 * minutes until `deadline`.
 */
async function submitForReview(api, { appId, version, buildNumber, build, detail, deadline, sleep, now, log }) {
  let reported = "";
  for (;;) {
    const blocking = await buildsInReview(api, { appId, version, buildId: build.id });
    if (blocking.length === 0) {
      const state = (await api.request("GET", `/v1/buildBetaDetails/${detail.id}`))?.data?.attributes
        ?.externalBuildState;
      if (SUBMITTED.has(state)) return state;
      try {
        await api.request("POST", "/v1/betaAppReviewSubmissions", {
          data: {
            type: "betaAppReviewSubmissions",
            relationships: { build: { data: { type: "builds", id: build.id } } },
          },
        });
        return "submitted";
      } catch (error) {
        // Another build of the version can enter review between the check and the submission.
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        if ((await buildsInReview(api, { appId, version, buildId: build.id })).length === 0) throw error;
        continue;
      }
    }
    const names = blocking.join(", ");
    if (names !== reported) {
      log(
        `Waiting for build ${names} of ${version} to leave Beta App Review; Apple reviews one build of a version at a time.`,
      );
      reported = names;
    }
    if (now() >= deadline)
      fail(
        `Build ${version} (${buildNumber}) isn't submitted for Beta App Review: build ${names} of ${version} is still in review. Rerun the Public beta job once it leaves review.`,
      );
    await sleep(REVIEW_POLL_MS);
  }
}

/**
 * Sends a processed build to the external group: adds it to the group, sets What to Test,
 * turns on tester notifications and submits it for Beta App Review when it needs review.
 */
export async function sendToGroup(api, options) {
  const { appId, group: groupName, version, buildNumber, notes, log } = options;
  const deadline = options.now() + options.limitMs;
  const group = await findGroup(api, appId, groupName);
  const { build, detail } = await processedBuild(api, options);
  await api.request("POST", `/v1/betaGroups/${group.id}/relationships/builds`, {
    data: [{ type: "builds", id: build.id }],
  });
  log(`Build ${version} (${buildNumber}) is in the "${groupName}" group.`);
  if (notes !== undefined) {
    await setWhatToTest(api, appId, build.id, notes);
    log("Set What to Test.");
  }
  if (!detail.attributes.autoNotifyEnabled)
    await api.request("PATCH", `/v1/buildBetaDetails/${detail.id}`, {
      data: { type: "buildBetaDetails", id: detail.id, attributes: { autoNotifyEnabled: true } },
    });
  const state = detail.attributes.externalBuildState;
  if (state === "READY_FOR_BETA_SUBMISSION") {
    const result = await submitForReview(api, { ...options, build, detail, deadline });
    if (result === "submitted")
      log(`Submitted build ${version} (${buildNumber}) for Beta App Review. Testers get it when Apple approves it.`);
    else log(`Build ${version} (${buildNumber}) is already ${result.toLowerCase().replaceAll("_", " ")}.`);
    return result;
  }
  if (SUBMITTED.has(state)) {
    log(`Build ${version} (${buildNumber}) is already ${state.toLowerCase().replaceAll("_", " ")}.`);
    return state;
  }
  fail(
    `Build ${version} (${buildNumber}) can't go to external testers while it is ${state}. Check it in App Store Connect.`,
  );
}

function options(argv, names) {
  const found = {};
  for (let index = 0; index < argv.length; index += 2) {
    const [name, value] = [argv[index], argv[index + 1]];
    if (!names.includes(name) || value === undefined || name in found)
      fail(`Pass only ${names.join(", ")}, once each.`);
    found[name] = value;
  }
  return found;
}

function required(found, name) {
  const value = found[name];
  if (!value) fail(`Pass ${name}.`);
  return value;
}

const APP_ID = /^\d{1,20}$/;
const BUNDLE_VERSION = /^\d+(\.\d+){0,2}$/;

const SHA = /^[0-9a-f]{40}$/;

/** The build to send, from the build job's release record and the submit job's submission record. */
export function releaseFromRecords(environment) {
  const sha = environment.RELEASE_SHA ?? "";
  let release;
  let submission;
  try {
    release = JSON.parse(environment.RELEASE_RECORD ?? "");
    submission = JSON.parse(environment.SUBMISSION_RECORD ?? "");
  } catch {
    fail("Pass the build job's release record and the submit job's submission record.");
  }
  const { version, buildNumber, previousRelease } = release ?? {};
  if (
    !SHA.test(sha) ||
    release?.sha !== sha ||
    !BUNDLE_VERSION.test(version ?? "") ||
    !BUNDLE_VERSION.test(buildNumber ?? "") ||
    !SHA.test(previousRelease ?? "") ||
    previousRelease === sha
  )
    fail("The build job's release record doesn't describe a build of this run's commit.");
  if (submission?.buildNumber !== buildNumber) fail("The submit job submitted another build than the build job's.");
  return { version, buildNumber, previousRelease };
}

export const commands = {
  async "public-beta"(argv) {
    const found = options(argv, ["--app-id", "--group", "--limit-minutes"]);
    const appId = required(found, "--app-id");
    const limit = found["--limit-minutes"] ?? "60";
    if (!APP_ID.test(appId)) fail("Pass --app-id as the numeric App Store Connect app ID.");
    if (!/^[1-9]\d{0,2}$/.test(limit)) fail("Pass --limit-minutes as a whole number of minutes, at most 999.");
    const { version, buildNumber, previousRelease } = releaseFromRecords(process.env);
    const api = apiClient({
      issuerId: process.env.ASC_ISSUER_ID,
      keyId: process.env.ASC_KEY_ID,
      privateKey: process.env.ASC_PRIVATE_KEY,
    });
    await sendToGroup(api, {
      appId,
      group: required(found, "--group"),
      version,
      buildNumber,
      notes: whatToTest(commitSubjects(previousRelease)),
      limitMs: Number(limit) * MINUTE,
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: Date.now,
      log: (line) => console.log(line),
    });
  },
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...argv] = process.argv.slice(2);
  try {
    const command = commands[name] ?? fail(`Run one of: ${Object.keys(commands).join(", ")}.`);
    await command(argv);
  } catch (error) {
    // Only this script's own messages are shown, so no token or key reaches the log.
    if (error instanceof TestFlightError) console.error(error.message);
    else {
      const code = /^E[A-Z]+$/.test(error?.code ?? "") ? ` (${error.code})` : "";
      console.error(`testflight ${commands[name] ? name : "command"} failed unexpectedly${code}.`);
    }
    process.exitCode = 1;
  }
}
