import { expect, test } from "@playwright/test";
import { appContract } from "@bent/fitness-contracts";
import {
  signInHandoffCopy,
  signInHandoffPaths,
} from "@bent/fitness-contracts/sign-in-handoff";

// This server has synthetic Clerk keys and reaches no Clerk service. The
// session middleware marks each response it handles with x-clerk-auth-status
// and answers a browser page load with a sign-in handshake. Bearer routes
// skip it and answer with their own JSON.
const cookie = "__session=eyJhbGciOiJSUzI1NiJ9.e30.x; __client_uat=1700000000";
// Clerk hands browser page loads, not API calls, to its sign-in handshake.
const browser = {
  Cookie: cookie,
  "Sec-Fetch-Dest": "document",
  Accept: "text/html",
};

test("answers bearer routes with their own JSON, never a session handshake", async ({
  request,
}) => {
  const cases = [
    {
      method: "POST",
      path: "/api/health/import",
      data: { data: { metrics: [] } },
      status: 503,
      code: "auth_unavailable",
    },
    {
      method: "POST",
      path: "/api/health/devices",
      data: { installationId: crypto.randomUUID(), deviceName: "iPhone" },
      status: 503,
      code: "enrollment_unavailable",
    },
    {
      method: "DELETE",
      path: "/api/health/devices/current",
      status: 503,
      code: "auth_unavailable",
    },
  ];
  // The router serves a path with a trailing slash as the same route.
  for (const item of [...cases]) cases.push({ ...item, path: item.path + "/" });
  for (const { method, path, data, status, code } of cases)
    for (const headers of [
      { Authorization: "Bearer ak_synthetic", ...browser },
      { Authorization: "Bearer ak_synthetic" },
    ]) {
      const response = await request.fetch(path, {
        method,
        headers,
        data,
        maxRedirects: 0,
      });
      expect({ path, status: response.status() }).toEqual({ path, status });
      expect(response.headers()["location"]).toBeUndefined();
      expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
      expect(response.headers()["content-type"]).toContain("application/json");
      expect(await response.json()).toMatchObject({ code });
    }
  for (const path of [
    "/api/health/import",
    "/api/health/import/",
    "/api/health/devices",
    "/api/health/devices/",
    "/api/health/devices/current",
  ]) {
    const page = await request.get(path, { headers: browser, maxRedirects: 0 });
    // The router may redirect to the path without its trailing slash; Clerk
    // never answers with a handshake.
    const location = page.headers()["location"];
    if (location !== undefined) expect(location).toBe(path.slice(0, -1));
    expect(page.headers()["x-clerk-auth-status"]).toBeUndefined();
  }
  // The session middleware still handles pages.
  const home = await request.get("/", { headers: browser, maxRedirects: 0 });
  expect(home.headers()["x-clerk-auth-status"]).toBe("handshake");
});

test("keeps the import's legacy 401 for a missing bearer", async ({
  request,
}) => {
  const response = await request.post("/api/health/import", {
    headers: browser,
    data: { data: { metrics: [] } },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
  expect(response.headers()["www-authenticate"]).toBe(
    'Bearer error="invalid_token"',
  );
  expect(await response.json()).toEqual({
    error: "Send a Fitness API key as the bearer token.",
    code: "unauthorized",
  });
});

test("serves public pages without a session handshake, even with an expired session", async ({
  request,
}) => {
  for (const path of ["/privacy", "/privacy/"])
    for (const headers of [
      browser,
      { "Sec-Fetch-Dest": "document", Accept: "text/html" },
    ]) {
      const response = await request.get(path, { headers, maxRedirects: 0 });
      // The router may redirect to the path without its trailing slash; Clerk
      // never answers with a handshake.
      const location = response.headers()["location"];
      if (location !== undefined) {
        expect(location).toBe("/privacy");
        continue;
      }
      expect(response.status()).toBe(200);
      expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
      expect(await response.text()).toContain("bent Fitness privacy");
    }
});

test("keeps a TestFlight invitation private and serves setup availability without sign-in", async ({
  request,
}) => {
  const invite = await request.get("/api/beta/join", { maxRedirects: 0 });
  expect(invite.status()).toBe(403);
  expect(invite.headers().location).toBeUndefined();
  expect(invite.headers()["cache-control"]).toContain("no-store");
  const setup = await request.get("/api/setup", {
    headers: browser,
    maxRedirects: 0,
  });
  expect(setup.ok()).toBe(true);
  expect(await setup.json()).toEqual({
    publicSignup: false,
    assistantSetup: false,
    assistantEndpoint: null,
  });
  expect(setup.headers()["x-clerk-auth-status"]).toBeUndefined();
});

test("reports the records contract without a session handshake", async ({
  request,
}) => {
  const response = await request.get("/api/contract", {
    headers: browser,
    maxRedirects: 0,
  });
  expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
  expect(response.headers()["cache-control"]).toContain("no-store");
  // This server's database is a closed port, so it can't read the stored
  // contract and says so in JSON.
  expect(response.status()).toBe(503);
  expect(await response.json()).toEqual({
    error: "Fitness can't read its records contract. Try again shortly.",
  });
});

test.describe("signing in from the iPhone app", () => {
  const path = "/api/app/sign-in-ticket";
  const contract = { "X-Fitness-Contract": String(appContract) };

  test("issues tickets only for the app's own bearer token, never a browser session", async ({
    request,
  }) => {
    for (const headers of [
      { ...contract, ...browser },
      { ...contract, Cookie: cookie },
      contract,
    ]) {
      const response = await request.post(path, {
        headers,
        data: { target: "/account" },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(401);
      expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
      expect(response.headers()["access-control-allow-origin"]).toBeUndefined();
      expect(await response.json()).toMatchObject({ code: "unauthorized" });
    }
    // This server reaches no Clerk service, so a bearer can't be checked.
    const bearer = await request.post(path, {
      headers: { ...contract, Authorization: "Bearer oat_synthetic" },
      data: { target: "/account" },
    });
    expect(bearer.status()).toBe(503);
    expect(await bearer.json()).toMatchObject({ code: "auth_unavailable" });
  });

  test("answers a cross-site preflight without allowing it", async ({
    request,
  }) => {
    const response = await request.fetch(path, {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization, content-type",
      },
    });
    expect(response.headers()["access-control-allow-origin"]).toBeUndefined();
    expect(response.headers()["access-control-allow-headers"]).toBeUndefined();
  });

  test("sends no Referer from the pages the app opens", async ({ request }) => {
    for (const page of signInHandoffPaths) {
      const response = await request.get(`${page}?owner=user_synthetic`, {
        maxRedirects: 0,
      });
      expect({ page, policy: response.headers()["referrer-policy"] }).toEqual({
        page,
        policy: "no-referrer",
      });
    }
  });

  test("takes a ticket out of the address before any script or request reads it", async ({
    page,
  }) => {
    // Clerk's session check sends this server's page loads to a sign-in
    // service it can't reach, so this runs on a page without a session.
    const ticket = "synthetic-ticket-0123456789abcdef";
    const sent: string[] = [];
    page.on("request", (request) =>
      sent.push(`${request.url()} ${JSON.stringify(request.headers())}`),
    );
    // The feedback toolbar's script is the first script from elsewhere to
    // run. Here it records the address it sees.
    await page.route(/\/embed\.js$/, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "window.__toolbarSaw = location.href;",
      }),
    );
    await page.goto(`/privacy#fitness_ticket=${ticket}&section=data`);
    // The rest of the fragment comes back once the page starts.
    await expect
      .poll(() => page.evaluate(() => location.hash))
      .toBe("#section=data");
    const toolbarSaw = await page.evaluate(() =>
      String(Reflect.get(window, "__toolbarSaw")),
    );
    expect(toolbarSaw).toContain("/privacy");
    expect(toolbarSaw).not.toContain(ticket);
    expect(await page.evaluate(() => "__fitnessSignInHandoff" in window)).toBe(
      false,
    );
    expect(sent.join("\n")).not.toContain(ticket);
    await expect(page.getByText(signInHandoffCopy.unavailable)).toHaveCount(0);
  });
});
