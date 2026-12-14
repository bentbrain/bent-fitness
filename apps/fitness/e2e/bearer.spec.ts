import { expect, test } from "./fixtures";
import { expectRigMotion } from "./bounce";
import { hydrateOnNavigation } from "./hydration";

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
    error: "Send a byo.fitness API key as the bearer token.",
    code: "unauthorized",
  });
});

test("serves public pages without a session handshake, even with an expired session", async ({
  request,
}) => {
  for (const [path, title] of [
    ["/privacy", "byo.fitness privacy"],
    ["/privacy/", "byo.fitness privacy"],
    ["/support", "byo.fitness support"],
    ["/docs", "byo.fitness guides"],
    ["/docs/mcp", "Use byo.fitness with an assistant"],
  ])
    for (const headers of [
      browser,
      { "Sec-Fetch-Dest": "document", Accept: "text/html" },
    ]) {
      const response = await request.get(path, { headers, maxRedirects: 0 });
      // The router may redirect to the path without its trailing slash; Clerk
      // never answers with a handshake.
      const location = response.headers()["location"];
      if (location !== undefined) {
        expect(location).toBe(path.replace(/\/$/, ""));
        continue;
      }
      expect(response.status()).toBe(200);
      expect(response.headers()["x-clerk-auth-status"]).toBeUndefined();
      expect(await response.text()).toContain(title);
    }
});

test("Bounce runs and jumps on the homepage and stops for reduced motion", async ({
  context,
  page,
  request,
}) => {
  hydrateOnNavigation(context);
  await page.route("/", async (route) =>
    route.fulfill({ response: await request.get("/") }),
  );
  await page.route("https://example.invalid/**", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const panel = page.locator('[data-slot="hero-telemetry"]');
  await expect(panel.locator('[data-bone="shoe.L"]')).toBeVisible();
  // Sample the actual SVG timeline. A drawing moving up and down as a
  // single piece would never switch the leading foot or opposing hand.
  const poses = await panel.locator("svg").evaluate((svg: SVGSVGElement) => {
    svg.pauseAnimations();
    function position(name: string) {
      const part = svg.querySelector(`[data-bone="${name}"] > path`);
      if (!part) throw new Error(`Missing runner part ${name}`);
      const { x, width } = part.getBoundingClientRect();
      return x + width / 2;
    }
    function sample(time: number) {
      svg.setCurrentTime(time);
      return {
        feet: position("shoe.L") - position("shoe.R"),
        arms: position("fore.L") - position("fore.R"),
      };
    }
    return { start: sample(0), opposite: sample(1 / 3), end: sample(2 / 3) };
  });
  expect(poses.start.feet).toBeLessThan(0);
  expect(poses.start.arms).toBeGreaterThan(0);
  expect(poses.opposite.feet).toBeGreaterThan(0);
  expect(poses.opposite.arms).toBeLessThan(0);
  expect(poses.end.feet).toBeCloseTo(poses.start.feet, 0);
  expect(poses.end.arms).toBeCloseTo(poses.start.arms, 0);

  const jump = page.locator('[data-pose="celebrate"]');
  await jump.scrollIntoViewIfNeeded();
  await expectRigMotion(page);
  await expect
    .poll(() => jump.evaluate((svg: SVGSVGElement) => svg.getCurrentTime()))
    .toBeGreaterThan(0);
  const celebration = await jump.evaluate((svg: SVGSVGElement) => {
    svg.pauseAnimations();
    function sample(t: number) {
      svg.setCurrentTime(t);
      function bounds(name: string) {
        const part = svg.querySelector(`[data-bone="${name}"] > path`);
        if (!part) throw new Error(`Missing celebration joint ${name}`);
        return part.getBoundingClientRect();
      }
      const head = bounds("head");
      return {
        foot: bounds("shoe.L").bottom,
        reach: bounds("fore.L").top - head.top,
        height: bounds("shoe.R").bottom - head.top,
      };
    }
    return {
      ready: sample(0),
      crouch: sample(8 / 30),
      leap: sample(17 / 30),
      landed: sample(38 / 30),
    };
  });
  expect(celebration.crouch.foot).toBeCloseTo(celebration.ready.foot, 0);
  expect(celebration.crouch.height).toBeLessThan(celebration.ready.height);
  expect(celebration.leap.foot).toBeLessThan(celebration.ready.foot);
  expect(celebration.leap.reach).toBeLessThan(celebration.crouch.reach);
  expect(celebration.landed.foot).toBeCloseTo(celebration.ready.foot, 0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(panel.locator("animate, animateTransform")).toHaveCount(0);
  await expect(jump.locator("animate, animateTransform")).toHaveCount(0);
  await expect(jump.locator("path").first()).toBeVisible();
  await expect(panel.locator("svg > g > path").first()).toBeVisible();
});

test("visitors can preview features and reach the iPhone beta while signup is by invitation", async ({
  context,
  page,
  request,
}) => {
  hydrateOnNavigation(context);
  // Use the signed-out server response without the synthetic Clerk
  // instance's browser handshake.
  await page.route("/", async (route) =>
    route.fulfill({ response: await request.get("/") }),
  );
  await page.route("https://example.invalid/**", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your fitness, in one place.",
  );
  await expect(
    page.getByText("Access is by invitation.").first(),
  ).toBeVisible();
  await expect(page.getByText("Create account")).toHaveCount(0);
  await page.getByRole("button", { name: "Explore byo.fitness" }).click();
  await expect(page.getByRole("menuitem", { name: "Guides" })).toHaveAttribute(
    "href",
    "/docs",
  );
  await expect(
    page.locator("footer").getByText("byo.fitness guides"),
  ).toHaveAttribute("href", "/docs");
  for (const [name, href] of [
    ["Privacy policy", "/privacy"],
    ["Support", "/support"],
  ])
    await expect(
      page.locator("footer").getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", href);
  await page.getByRole("menuitem", { name: "Features" }).click();
  await expect(page.locator("#features")).toBeInViewport();
  for (const name of ["Week", "Workouts", "Food", "Progress"]) {
    const trigger = page.getByRole("button", { name: `Preview ${name}` });
    await trigger.click();
    const preview = page.getByRole("dialog", { name });
    await expect(preview.getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
  await page
    .getByRole("link", { name: "See run results for Tempo intervals" })
    .click();
  await expect(page.locator("#run")).toBeInViewport();
  await page
    .getByRole("link", { name: "Join the iPhone beta" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/beta$/);
  await expect(
    page.getByRole("heading", { name: "Join the iPhone beta" }),
  ).toBeVisible();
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
    error: "byo.fitness can't read its records contract. Try again shortly.",
  });
});
