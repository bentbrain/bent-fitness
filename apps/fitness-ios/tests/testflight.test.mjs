import { describe, expect, test } from "bun:test";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiClient, apiToken, saveFeedback, sendToGroup, TestFlightError, whatToTest } from "../scripts/testflight.mjs";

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
      "GET /v1/builds": () => states.shift(),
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

describe("saveFeedback", () => {
  test("saves new screenshot and crash feedback once, without tester details", async () => {
    const out = mkdtempSync(join(tmpdir(), "testflight-feedback-"));
    try {
      const { api } = fakeApi({
        "GET /v1/apps/6839425352/betaFeedbackScreenshotSubmissions": {
          data: [
            {
              id: "shot-1",
              attributes: {
                createdDate: "2026-12-10T01:00:00Z",
                comment: "The ring overlaps the label",
                email: "tester@example.com",
                deviceModel: "iPhone18,1",
                osVersion: "27.1",
                screenshots: [{ url: "https://feedback.example/shot.png", width: 1206, height: 2622 }],
              },
              relationships: { build: { data: { id: "build-1" } }, tester: { data: { id: "tester-1" } } },
            },
          ],
          included: [{ type: "builds", id: "build-1", attributes: { version: "57" } }],
        },
        "GET /v1/apps/6839425352/betaFeedbackCrashSubmissions": {
          data: [{ id: "crash-1", attributes: { createdDate: "2026-12-09T01:00:00Z", comment: "Crashed on save" } }],
        },
        "GET /v1/betaFeedbackCrashSubmissions/crash-1/crashLog": {
          data: { attributes: { logText: "Thread 0 crashed" } },
        },
      });
      const downloads = [];
      const download = async (url, init) => {
        downloads.push({ url, auth: init?.headers });
        return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } });
      };
      const saved = await saveFeedback(api, { appId: "6839425352", out, download });
      expect(saved.map((entry) => entry.id)).toEqual(["crash-1", "shot-1"]);
      expect(downloads).toEqual([{ url: "https://feedback.example/shot.png", auth: undefined }]);
      const shot = JSON.parse(readFileSync(join(out, "screenshot-shot-1", "feedback.json"), "utf8"));
      expect(shot).toEqual({
        id: "shot-1",
        kind: "screenshot",
        createdDate: "2026-12-10T01:00:00Z",
        comment: "The ring overlaps the label",
        deviceModel: "iPhone18,1",
        osVersion: "27.1",
        build: "57",
        files: ["screenshot-1.png"],
      });
      expect(readFileSync(join(out, "crash-crash-1", "crash.log"), "utf8")).toBe("Thread 0 crashed");
      expect(statSync(join(out, "screenshot-shot-1", "screenshot-1.png")).mode & 0o777).toBe(0o600);
      expect(readdirSync(out).sort()).toEqual(["crash-crash-1", "screenshot-shot-1"]);
      expect(await saveFeedback(api, { appId: "6839425352", out, download })).toEqual([]);
      expect(downloads).toHaveLength(1);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
