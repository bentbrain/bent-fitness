import { describe, expect, test } from "bun:test";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import {
  apiClient,
  apiToken,
  releaseFromRecords,
  sendToGroup,
  TestFlightError,
  whatToTest,
} from "../scripts/testflight.mjs";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const credentials = { issuerId: "issuer-1", keyId: "KEY123", privateKey: pem };
const API = "https://api.appstoreconnect.apple.com";

/** A fake App Store Connect that answers from `routes` and records every request. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    const path = url.slice(API.length);
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    calls.push({ method: init.method, path, body, auth: init.headers.Authorization });
    const key = `${init.method} ${path.split("?")[0]}`;
    if (!(key in routes))
      return new Response(JSON.stringify({ errors: [{ code: "NOT_FOUND", title: key }] }), { status: 404 });
    const route = routes[key];
    const reply = typeof route === "function" ? route({ path, body, calls }) : route;
    if (reply === null) return new Response(null, { status: 204 });
    if (reply instanceof Response) return reply;
    return Response.json(reply);
  };
  return { calls, api: apiClient(credentials, { fetch, now: () => 1_000_000 }) };
}

describe("apiToken", () => {
  test("signs an ES256 token for App Store Connect that lasts 15 minutes", () => {
    const token = apiToken(credentials, 1_700_000_000_000);
    const [header, payload, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "KEY123",
      typ: "JWT",
    });
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({
      iss: "issuer-1",
      iat: 1_700_000_000,
      exp: 1_700_000_900,
      aud: "appstoreconnect-v1",
    });
    const valid = verify(
      "sha256",
      Buffer.from(`${header}.${payload}`),
      { key: createPublicKey(pem), dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    );
    expect(valid).toBe(true);
  });

  test("needs every credential", () => {
    expect(() => apiToken({ ...credentials, keyId: "" })).toThrow(TestFlightError);
  });
});

describe("apiClient", () => {
  test("sends the token only to App Store Connect and follows its own next links", async () => {
    const { api, calls } = fakeApi({
      "GET /v1/things": ({ path }) =>
        path.includes("cursor") ? { data: [2] } : { data: [1], links: { next: `${API}/v1/things?cursor=2` } },
    });
    const pages = [];
    for await (const page of api.pages("/v1/things")) pages.push(page.data);
    expect(pages).toEqual([[1], [2]]);
    expect(calls.every((call) => call.auth.startsWith("Bearer "))).toBe(true);
    await expect(api.request("GET", "https://example.com/v1/things")).rejects.toThrow("another host");
  });

  test("reports App Store Connect's error codes, not its request data", async () => {
    const { api } = fakeApi({});
    await expect(api.request("GET", "/v1/missing?filter[x]=secret")).rejects.toThrow(
      "App Store Connect answered GET /v1/missing with 404 (NOT_FOUND: GET /v1/missing).",
    );
  });
});

describe("whatToTest", () => {
  test("lists the app's features and fixes without prefixes or pull request numbers", () => {
    expect(
      whatToTest([
        "feat(fitness): keep every custom exercise as the account's own version (#285)",
        "fix(fitness-ios): show the run's pace on Apple Watch (#290)",
        "ci(fitness): run the signed-in browser checks (#193)",
        "docs: align AGENTS.md (#342)",
        "fix: keep the week in view",
      ]),
    ).toBe(
      [
        "Changes since the last beta:",
        "- Keep every custom exercise as the account's own version",
        "- Show the run's pace on Apple Watch",
        "- Keep the week in view",
      ].join("\n"),
    );
  });

  test("says so when no change reaches testers", () => {
    expect(whatToTest(["ci: speed up checks"])).toBe("This build has no user-facing changes since the last beta.");
  });

  test("fits App Store Connect's 4,000-character limit", () => {
    const subjects = Array.from({ length: 200 }, (_, index) => `fix(fitness): fix number ${index} ${"x".repeat(40)}`);
    const notes = whatToTest(subjects);
    expect(notes.length).toBeLessThanOrEqual(4000);
    expect(notes).toMatch(/- And \d+ more changes\.$/);
  });
});

describe("sendToGroup", () => {
  const group = { id: "group-1", attributes: { name: "Public beta", isInternalGroup: false } };
  const build = (processingState, externalBuildState, autoNotifyEnabled = false) => ({
    data: [
      {
        id: "build-1",
        attributes: { processingState },
        relationships: { buildBetaDetail: { data: { id: "detail-1" } } },
      },
    ],
    included: [{ type: "buildBetaDetails", id: "detail-1", attributes: { externalBuildState, autoNotifyEnabled } }],
  });
  // Lists other builds of the version: build 56 in `externalBuildState`, plus this build.
  const versionBuilds = (externalBuildState) => ({
    data: [
      {
        id: "build-0",
        attributes: { version: "56" },
        relationships: { buildBetaDetail: { data: { id: "detail-0" } } },
      },
      {
        id: "build-1",
        attributes: { version: "57" },
        relationships: { buildBetaDetail: { data: { id: "detail-1" } } },
      },
    ],
    included: [
      { type: "buildBetaDetails", id: "detail-0", attributes: { externalBuildState } },
      { type: "buildBetaDetails", id: "detail-1", attributes: { externalBuildState: "IN_BETA_REVIEW" } },
    ],
  });
  // The build lookup names the build number; the review check lists the whole version.
  const builds =
    (lookup, version) =>
    ({ path }) =>
      path.includes("filter%5Bversion%5D") ? lookup() : version();
  const ready = { data: { attributes: { externalBuildState: "READY_FOR_BETA_SUBMISSION" } } };
  const options = (extra) => ({
    appId: "6839425352",
    group: "Public beta",
    version: "1.2.0",
    buildNumber: "57",
    limitMs: 30 * 60_000,
    sleep: async () => {},
    now: Date.now,
    log: () => {},
    ...extra,
  });

  test("waits for processing, then adds the build, sets What to Test and submits it for review", async () => {
    const states = [{ data: [] }, build("PROCESSING", "PROCESSING"), build("VALID", "READY_FOR_BETA_SUBMISSION")];
    const { api, calls } = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": builds(
        () => states.shift(),
        () => versionBuilds("BETA_APPROVED"),
      ),
      "GET /v1/buildBetaDetails/detail-1": ready,
      "POST /v1/betaGroups/group-1/relationships/builds": null,
      "GET /v1/apps/6839425352": { data: { attributes: { primaryLocale: "en-AU" } } },
      "GET /v1/builds/build-1/betaBuildLocalizations": { data: [] },
      "POST /v1/betaBuildLocalizations": { data: { id: "loc-1" } },
      "PATCH /v1/buildBetaDetails/detail-1": { data: {} },
      "POST /v1/betaAppReviewSubmissions": { data: { id: "review-1" } },
    });
    const lines = [];
    const result = await sendToGroup(
      api,
      options({ notes: "Changes since the last beta:\n- A", log: (line) => lines.push(line) }),
    );
    expect(result).toBe("submitted");
    const query = new URLSearchParams(calls.find((call) => call.path.startsWith("/v1/builds?")).path.split("?")[1]);
    expect(Object.fromEntries(query)).toMatchObject({
      "filter[app]": "6839425352",
      "filter[version]": "57",
      "filter[preReleaseVersion.version]": "1.2.0",
    });
    const writes = calls.filter((call) => call.method !== "GET");
    expect(writes.map((call) => `${call.method} ${call.path}`)).toEqual([
      "POST /v1/betaGroups/group-1/relationships/builds",
      "POST /v1/betaBuildLocalizations",
      "PATCH /v1/buildBetaDetails/detail-1",
      "POST /v1/betaAppReviewSubmissions",
    ]);
    expect(writes[0].body).toEqual({ data: [{ type: "builds", id: "build-1" }] });
    expect(writes[1].body.data.attributes).toEqual({ locale: "en-AU", whatsNew: "Changes since the last beta:\n- A" });
    expect(writes[2].body.data.attributes).toEqual({ autoNotifyEnabled: true });
    expect(writes[3].body.data.relationships.build.data.id).toBe("build-1");
    expect(lines[0]).toBe("Build 1.2.0 (57): waiting for App Store Connect to list it.");
  });

  test("waits for another build of the version to leave Beta App Review, then submits", async () => {
    const reviews = ["WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW", "BETA_APPROVED"];
    const { api, calls } = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": builds(
        () => build("VALID", "READY_FOR_BETA_SUBMISSION", true),
        () => versionBuilds(reviews.shift()),
      ),
      "GET /v1/buildBetaDetails/detail-1": ready,
      "POST /v1/betaGroups/group-1/relationships/builds": null,
      "POST /v1/betaAppReviewSubmissions": { data: { id: "review-1" } },
    });
    const lines = [];
    const waits = [];
    const result = await sendToGroup(
      api,
      options({ log: (line) => lines.push(line), sleep: async (ms) => void waits.push(ms) }),
    );
    expect(result).toBe("submitted");
    expect(waits).toEqual([5 * 60_000, 5 * 60_000]);
    expect(lines).toContain(
      "Waiting for build 56 of 1.2.0 to leave Beta App Review; Apple reviews one build of a version at a time.",
    );
    expect(calls.filter((call) => call.path === "/v1/betaAppReviewSubmissions")).toHaveLength(1);
  });

  test("stops at the limit while another build of the version is still in review", async () => {
    let time = 0;
    const { api, calls } = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": builds(
        () => build("VALID", "READY_FOR_BETA_SUBMISSION", true),
        () => versionBuilds("WAITING_FOR_BETA_REVIEW"),
      ),
      "POST /v1/betaGroups/group-1/relationships/builds": null,
    });
    await expect(
      sendToGroup(api, options({ now: () => time, sleep: async (ms) => void (time += ms), limitMs: 12 * 60_000 })),
    ).rejects.toThrow("build 56 of 1.2.0 is still in review. Rerun the Public beta job once it leaves review.");
    expect(calls.some((call) => call.path === "/v1/betaAppReviewSubmissions")).toBe(false);
  });

  test("leaves a build that is already submitted or approved as it is", async () => {
    const { api, calls } = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": build("VALID", "IN_BETA_TESTING", true),
      "POST /v1/betaGroups/group-1/relationships/builds": null,
    });
    expect(await sendToGroup(api, options())).toBe("IN_BETA_TESTING");
    expect(calls.filter((call) => call.method !== "GET")).toHaveLength(1);
  });

  test("refuses an internal group, a missing group and a rejected build", async () => {
    const internal = fakeApi({
      "GET /v1/betaGroups": { data: [{ ...group, attributes: { ...group.attributes, isInternalGroup: true } }] },
    });
    await expect(sendToGroup(internal.api, options())).rejects.toThrow("internal");
    const missing = fakeApi({ "GET /v1/betaGroups": { data: [] } });
    await expect(sendToGroup(missing.api, options())).rejects.toThrow('Found 0 TestFlight groups named "Public beta"');
    const rejected = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": build("VALID", "BETA_REJECTED"),
      "POST /v1/betaGroups/group-1/relationships/builds": null,
      "PATCH /v1/buildBetaDetails/detail-1": { data: {} },
    });
    await expect(sendToGroup(rejected.api, options())).rejects.toThrow("while it is BETA_REJECTED");
  });

  test("stops when processing fails or takes too long", async () => {
    const failed = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": build("INVALID", "PROCESSING"),
    });
    await expect(sendToGroup(failed.api, options())).rejects.toThrow("couldn't process");
    let time = 0;
    const slow = fakeApi({
      "GET /v1/betaGroups": { data: [group] },
      "GET /v1/builds": build("PROCESSING", "PROCESSING"),
    });
    await expect(
      sendToGroup(slow.api, options({ now: () => time, sleep: async (ms) => void (time += ms), limitMs: 3 * 60_000 })),
    ).rejects.toThrow("within 3 minutes");
  });
});

describe("releaseFromRecords", () => {
  const sha = "a".repeat(40);
  const previousRelease = "b".repeat(40);
  const release = {
    sha,
    archiveSha256: "c".repeat(64),
    version: "1.0.0",
    buildNumber: "56",
    qualityRunId: "1",
    qualityAttempt: "1",
    previousRelease,
  };
  const environment = (overrides = {}) => ({
    RELEASE_SHA: sha,
    RELEASE_RECORD: JSON.stringify(release),
    SUBMISSION_RECORD: JSON.stringify({ submissionId: "id", buildNumber: "56", archiveSha256: "c".repeat(64) }),
    ...overrides,
  });

  test("reads the build's version, build number and previous release", () => {
    expect(releaseFromRecords(environment())).toEqual({ version: "1.0.0", buildNumber: "56", previousRelease });
  });

  test("refuses records of another commit, another build or no records", () => {
    expect(() => releaseFromRecords(environment({ RELEASE_SHA: "d".repeat(40) }))).toThrow("this run's commit");
    expect(() => releaseFromRecords(environment({ SUBMISSION_RECORD: JSON.stringify({ buildNumber: "55" }) }))).toThrow(
      "another build",
    );
    expect(() =>
      releaseFromRecords(environment({ RELEASE_RECORD: JSON.stringify({ ...release, previousRelease: sha }) })),
    ).toThrow("this run's commit");
    expect(() => releaseFromRecords(environment({ RELEASE_RECORD: "" }))).toThrow("release record");
  });
});
