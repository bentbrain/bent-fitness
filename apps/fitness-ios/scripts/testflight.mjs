// TestFlight automation for bent Fitness through the App Store Connect API. It
// uses only Node's standard library, so it also runs as a single copied file.
//
//   public-beta --app-id <id> --group <name> --release <verified build summary>
//               [--previous <file holding the previous release commit>] [--limit-minutes <minutes>]
//       Reads ASC_ISSUER_ID, ASC_KEY_ID and ASC_PRIVATE_KEY. Waits for App Store Connect to
//       finish processing the build, adds it to the external group, sets What to Test from
//       the commits since the previous release, turns on tester notifications and submits
//       the build for Beta App Review. Running it again for the same build changes nothing
//       that is already done.
//   feedback --app-id <id> --keys <keys.json> --out <dir>
//       Saves each screenshot and crash feedback entry it hasn't saved before under <dir>,
//       one folder per entry, and prints the new entries as JSON. keys.json holds
//       {"issuerId", "feedback": {"keyId", "path"}}, where path is the key's .p8 file.
//
// The API key signs a short-lived token and is sent only to api.appstoreconnect.apple.com.
// Screenshot downloads use the signed URLs App Store Connect returns, without the token.
import { execFileSync } from "node:child_process";
import { createPrivateKey, sign } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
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

/** The first-parent commit subjects from `previous` to HEAD in the checkout. */
function commitSubjects(previous) {
  if (!/^[0-9a-f]{40}$/.test(previous)) fail("The previous release file must hold a full commit SHA.");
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

/**
 * Sends a processed build to the external group: adds it to the group, sets What to Test,
 * turns on tester notifications and submits it for Beta App Review when it needs review.
 */
export async function sendToGroup(api, options) {
  const { appId, group: groupName, version, buildNumber, notes, log } = options;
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
    await api.request("POST", "/v1/betaAppReviewSubmissions", {
      data: { type: "betaAppReviewSubmissions", relationships: { build: { data: { type: "builds", id: build.id } } } },
    });
    log(`Submitted build ${version} (${buildNumber}) for Beta App Review. Testers get it when Apple approves it.`);
    return "submitted";
  }
  if (SUBMITTED.has(state)) {
    log(`Build ${version} (${buildNumber}) is already ${state.toLowerCase().replaceAll("_", " ")}.`);
    return state;
  }
  fail(
    `Build ${version} (${buildNumber}) can't go to external testers while it is ${state}. Check it in App Store Connect.`,
  );
}

const SAFE_ID = /^[A-Za-z0-9-]{1,100}$/;

const FEEDBACK_FIELDS = [
  "createdDate",
  "comment",
  "deviceModel",
  "deviceFamily",
  "osVersion",
  "appPlatform",
  "devicePlatform",
  "locale",
  "timeZone",
  "connectionType",
  "batteryPercentage",
  "appUptimeInMilliseconds",
  "pairedAppleWatch",
];

const imageExtension = (contentType) =>
  ({ "image/png": "png", "image/jpeg": "jpg", "image/heic": "heic" })[contentType?.split(";")[0]] ?? "img";

/** A feedback entry's details, without the tester's name or email. */
export function feedbackRecord(kind, item, builds) {
  const record = { id: item.id, kind };
  for (const field of FEEDBACK_FIELDS)
    if (item.attributes?.[field] !== undefined && item.attributes[field] !== null)
      record[field] = item.attributes[field];
  const build = builds.get(item.relationships?.build?.data?.id);
  if (build) record.build = build;
  return record;
}

function includedBuilds(page) {
  const builds = new Map();
  for (const item of page?.included ?? [])
    if (item?.type === "builds" && typeof item.attributes?.version === "string")
      builds.set(item.id, item.attributes.version);
  return builds;
}

/** Saves feedback entries not already under `out` and returns them, oldest first. */
export async function saveFeedback(api, { appId, out, download = globalThis.fetch }) {
  await mkdir(out, { recursive: true, mode: 0o700 });
  const saved = [];
  for (const kind of ["screenshot", "crash"]) {
    const collection = kind === "screenshot" ? "betaFeedbackScreenshotSubmissions" : "betaFeedbackCrashSubmissions";
    for await (const page of api.pages(`/v1/apps/${appId}/${collection}?limit=200&include=build`)) {
      const builds = includedBuilds(page);
      for (const item of page?.data ?? []) {
        if (!SAFE_ID.test(item?.id ?? "")) fail("App Store Connect returned a feedback entry with an unexpected ID.");
        const dir = join(out, `${kind}-${item.id}`);
        if (existsSync(join(dir, "feedback.json"))) continue;
        const partial = `${dir}.partial`;
        await rm(partial, { recursive: true, force: true });
        await mkdir(partial, { mode: 0o700 });
        const record = feedbackRecord(kind, item, builds);
        const files = [];
        if (kind === "screenshot") {
          const screenshots = Array.isArray(item.attributes?.screenshots) ? item.attributes.screenshots : [];
          for (const [index, screenshot] of screenshots.entries()) {
            const url = String(screenshot?.url ?? "")
              .replace("{w}", String(screenshot?.width ?? 0))
              .replace("{h}", String(screenshot?.height ?? 0))
              .replace("{f}", "png");
            if (!url.startsWith("https://")) continue;
            const response = await download(url, { signal: AbortSignal.timeout(MINUTE) });
            if (!response.ok) fail(`Couldn't download a screenshot for feedback ${item.id} (${response.status}).`);
            const file = `screenshot-${index + 1}.${imageExtension(response.headers.get("content-type"))}`;
            await writeFile(join(partial, file), Buffer.from(await response.arrayBuffer()), { mode: 0o600 });
            files.push(file);
          }
        } else {
          const log = await api.request("GET", `/v1/betaFeedbackCrashSubmissions/${item.id}/crashLog`);
          const text = log?.data?.attributes?.logText;
          if (typeof text === "string" && text) {
            await writeFile(join(partial, "crash.log"), text, { mode: 0o600 });
            files.push("crash.log");
          }
        }
        record.files = files;
        await writeFile(join(partial, "feedback.json"), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
        await rm(dir, { recursive: true, force: true });
        await rename(partial, dir);
        saved.push({ ...record, dir });
      }
    }
  }
  return saved.sort((a, b) => String(a.createdDate).localeCompare(String(b.createdDate)));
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

export const commands = {
  async "public-beta"(argv) {
    const found = options(argv, ["--app-id", "--group", "--release", "--previous", "--limit-minutes"]);
    const appId = required(found, "--app-id");
    const { version, buildNumber } = JSON.parse(await readFile(required(found, "--release"), "utf8")) ?? {};
    const limit = found["--limit-minutes"] ?? "60";
    if (!APP_ID.test(appId)) fail("Pass --app-id as the numeric App Store Connect app ID.");
    if (!BUNDLE_VERSION.test(version) || !BUNDLE_VERSION.test(buildNumber))
      fail("The release summary needs the build's version and build number.");
    if (!/^[1-9]\d{0,2}$/.test(limit)) fail("Pass --limit-minutes as a whole number of minutes, at most 999.");
    const notes = found["--previous"]
      ? whatToTest(commitSubjects((await readFile(found["--previous"], "utf8")).trim()))
      : undefined;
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
      notes,
      limitMs: Number(limit) * MINUTE,
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: Date.now,
      log: (line) => console.log(line),
    });
  },
  async feedback(argv) {
    const found = options(argv, ["--app-id", "--keys", "--out"]);
    const appId = required(found, "--app-id");
    if (!APP_ID.test(appId)) fail("Pass --app-id as the numeric App Store Connect app ID.");
    const keys = JSON.parse(await readFile(required(found, "--keys"), "utf8"));
    const keyPath = keys?.feedback?.path;
    if (typeof keyPath !== "string") fail("The keys file needs feedback.path.");
    const api = apiClient({
      issuerId: keys.issuerId,
      keyId: keys.feedback.keyId,
      privateKey: await readFile(keyPath, "utf8"),
    });
    const saved = await saveFeedback(api, { appId, out: resolve(required(found, "--out")) });
    process.stdout.write(`${JSON.stringify(saved, null, 2)}\n`);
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
