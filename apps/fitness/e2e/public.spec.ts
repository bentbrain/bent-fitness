import { expect, test } from "./fixtures";
import { expectRigMotion } from "./bounce";
import { catalogue } from "@bent/fitness-contracts/catalogue";
import {
  guideIllustrated,
  guideImagePath,
  guidePicturesUrl,
  guideThumbPath,
} from "@bent/fitness-contracts/guides";
import { serveGuidePictures } from "./guide-pictures";
import { chooseSet } from "./workout-sets";
import { hydrateOnNavigation } from "./hydration";

test.beforeEach(({ context }) => serveGuidePictures(context));

test("fails closed without provider configuration and serves installation assets", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Account services need setup." }),
  ).toBeVisible();
  expect(
    (
      await request.get("/api/photos/00000000-0000-4000-8000-000000000001")
    ).status(),
  ).toBe(403);
  const healthImport = await request.post("/api/health/import", {
    data: { data: { metrics: [] } },
  });
  expect(healthImport.status()).toBe(401);
  expect(healthImport.headers()["cache-control"]).toContain("no-store");
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({
    name: "byo.fitness",
    short_name: "byo.fitness",
    background_color: "#f4f9fa",
    theme_color: "#10151a",
    display: "standalone",
    icons: expect.arrayContaining([
      expect.objectContaining({ src: "/icon-192.png", sizes: "192x192" }),
      expect.objectContaining({ src: "/icon-512.png", sizes: "512x512" }),
    ]),
  });
  const mascot = page.locator("[data-ket=default]:visible");
  await expect(mascot).toBeVisible();
  await expect
    .poll(() =>
      mascot.evaluate(
        (image) => image instanceof HTMLImageElement && image.naturalWidth,
      ),
    )
    .toBe(128);
  const pixels = () =>
    mascot.evaluate((image) => {
      if (!(image instanceof HTMLImageElement)) return null;
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const pixel = (x: number, y: number) => {
        const i = 4 * (y * canvas.width + x);
        return [...data.slice(i, i + 4)];
      };
      return {
        corner: pixel(0, 0),
        aboveHead: pixel(64, 14),
        head: pixel(64, 36),
        eye: pixel(78, 35),
        leg: pixel(34, 78),
      };
    });
  expect(await pixels()).toEqual({
    corner: [0, 0, 0, 0],
    aboveHead: [0, 0, 0, 0],
    head: [16, 21, 26, 255],
    eye: [80, 231, 245, 255],
    leg: [16, 21, 26, 255],
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(pixels).toEqual({
    corner: [0, 0, 0, 0],
    aboveHead: [0, 0, 0, 0],
    head: [80, 231, 245, 255],
    eye: [16, 21, 26, 255],
    leg: [80, 231, 245, 255],
  });
  const runner = page.locator("svg[data-ket-live=default]");
  await expect(runner).toBeHidden();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(runner).toBeVisible();
  await expect(mascot).toBeHidden();
  const limb = runner.locator("path").first();
  await expect(runner.locator("rect")).toHaveCount(0);
  await expect(limb).toHaveCSS("fill", "rgb(80, 231, 245)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(limb).toHaveCSS("fill", "rgb(16, 21, 26)");
  const original = await limb.getAttribute("transform");
  await runner.click();
  await expectRigMotion(page);
  await expect.poll(() => limb.getAttribute("transform")).not.toBe(original);
  await expect.poll(() => limb.getAttribute("transform")).toBe(original);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(runner).toBeHidden();
  await expect(mascot).toBeVisible();
  for (const src of [
    "/byo-fitness.png",
    "/favicon-32x32.png",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/icon-512.png",
  ]) {
    const response = await request.get(src);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/png");
  }
  const favicon = await request.get("/favicon.ico");
  expect(favicon.ok()).toBe(true);
});

test("Bounce keeps the still when the motion module is unavailable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("ket-live"),
  );
  await page.route("**/*ket-live*", (route) => route.abort());
  await page.goto("/");
  await failed;
  await expect(page.locator("[data-ket=default]:visible")).toBeVisible();
  await expect(page.locator("[data-ket-live=default]")).toBeHidden();
});

test("serves the privacy policy without provider configuration", async ({
  page,
}) => {
  const response = await page.goto("/privacy");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "byo.fitness privacy" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Disconnect or delete" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Privacy · byo.fitness");
  await expect(
    page.getByText("Several iPhones can have the same key name"),
  ).toBeVisible();
  await expect(
    page.getByText(
      "byo.fitness keeps your original note and the assistant can read it",
    ),
  ).toBeVisible();
  // Only Settings' sign-out deletes the iPhone's copy, as the app says.
  await expect(
    page.getByText("Signing out from the app's Settings deletes"),
  ).toBeVisible();
  await expect(
    page.getByText(
      "If your account doesn't open, Sign out on that screen ends the sign-in and leaves that copy on the iPhone; sign in and sign out from Settings to remove it.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "When byo.fitness has been updated and the app asks you to update it, install the current version first, then sign in and sign out from Settings to remove the copy.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Account services need setup." }),
  ).toHaveCount(0);
});

test("serves the support page without provider configuration", async ({
  page,
}) => {
  const response = await page.goto("/support");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Support · byo.fitness");
  await expect(
    page.getByRole("heading", { level: 1, name: "byo.fitness support" }),
  ).toBeVisible();
  for (const name of ["Contact support", "Guides", "Privacy and your account"])
    await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Email support" }),
  ).toHaveAttribute(
    "href",
    "mailto:liam@bent.build?subject=byo.fitness%20support",
  );
  await expect(
    page.getByRole("link", { name: "liam@bent.build" }),
  ).toHaveAttribute("href", /^mailto:liam@bent\.build/);
  await expect(
    page.getByText("Leave out passwords, sign-in codes, API keys"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Privacy policy" }),
  ).toHaveAttribute("href", "/privacy");
  await expect(
    page.getByRole("link", { name: "Delete account" }),
  ).toHaveAttribute("href", "/delete-account");
  await expect(
    page.getByRole("link", { name: /^Manage your data/ }),
  ).toHaveAttribute("href", "/docs/account");
  await expect(
    page.getByRole("link", { name: "All byo.fitness guides" }),
  ).toHaveAttribute("href", "/docs");
  await expect(
    page.getByRole("heading", { name: "Account services need setup." }),
  ).toHaveCount(0);
  // The page fits a phone without scrolling sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(
    page.getByRole("heading", { name: "byo.fitness privacy" }),
  ).toBeVisible();
});

test("renders the light or dark appearance on the server from the Appearance cookie", async ({
  browser,
  baseURL,
}) => {
  const background = async (scheme: "light" | "dark", cookie?: string) => {
    const context = await browser.newContext({ colorScheme: scheme });
    if (cookie)
      await context.addCookies([
        { name: "fitness-theme", value: cookie, url: baseURL ?? "" },
      ]);
    const page = await context.newPage();
    const response = await page.goto("/privacy");
    const html = (await response?.text()) ?? "";
    const color = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    const themeColors = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas) =>
        metas.map((meta) => meta.getAttribute("content")),
      );
    await context.close();
    return { html, color, themeColors };
  };
  // System: the device's setting picks the colours, and the server adds no class.
  const systemDark = await background("dark");
  expect(systemDark.html).toMatch(/<html lang="en">/);
  expect(systemDark.color).toBe("rgb(16, 21, 26)");
  expect(systemDark.themeColors).toEqual(["#10151a", "#192228"]);
  expect((await background("light")).color).toBe("rgb(244, 249, 250)");
  // A saved choice wins over the device, in the server's HTML.
  const dark = await background("light", "dark");
  expect(dark.html).toMatch(/<html lang="en" class="dark">/);
  expect(dark.color).toBe("rgb(16, 21, 26)");
  expect(dark.themeColors).toEqual(["#192228", "#192228"]);
  const light = await background("dark", "light");
  expect(light.html).toMatch(/<html lang="en" class="light">/);
  expect(light.color).toBe("rgb(244, 249, 250)");
  // Anything else follows the device.
  expect((await background("dark", "sepia")).html).toMatch(/<html lang="en">/);
});

test("keeps iPhone sync routes closed without provider configuration", async ({
  request,
}, testInfo) => {
  // Server-side only, and each server allows a small burst of device-route
  // requests, so one browser project covers it.
  test.skip(testInfo.project.name !== "mobile");
  const ready = await request.get("/api/health/devices/ready");
  expect(ready.status()).toBe(503);
  expect(ready.headers()["cache-control"]).toContain("no-store");
  expect(await ready.json()).toMatchObject({ code: "enrollment_unavailable" });
  const bearerless: Record<string, string> = {};
  for (const headers of [
    bearerless,
    { Authorization: "Bearer oat_synthetic" },
  ]) {
    const enroll = await request.post("/api/health/devices", {
      headers,
      data: { installationId: crypto.randomUUID(), deviceName: "iPhone" },
    });
    expect(enroll.status()).toBe(503);
    expect(enroll.headers()["cache-control"]).toContain("no-store");
    expect(await enroll.json()).toMatchObject({
      code: "enrollment_unavailable",
    });
  }
  const disconnect = await request.delete("/api/health/devices/current", {
    headers: { Authorization: "Bearer ak_synthetic" },
  });
  expect(disconnect.status()).toBe(503);
  expect(await disconnect.json()).toMatchObject({ code: "auth_unavailable" });
  const healthImport = await request.post("/api/health/import", {
    headers: { Authorization: "Bearer ak_synthetic" },
    data: { data: { metrics: [] } },
  });
  expect(healthImport.status()).toBe(401);
  expect(await healthImport.json()).toMatchObject({ code: "unauthorized" });
});

test("lists every catalogue exercise's illustration and thumbnail", async ({
  page,
  request,
}) => {
  const illustrated = catalogue.filter((entry) => guideIllustrated(entry.id));
  expect(illustrated.length).toBeGreaterThan(0);
  // Released builds read the manifest from the site; current builds load
  // the AVIF copies it lists from the asset bucket.
  const manifest = await request.get("/exercise-guides/manifest.json");
  expect(manifest.status()).toBe(200);
  const { encoded } = (await manifest.json()) as {
    encoded: Record<string, string>;
  };
  for (const { id } of catalogue) {
    const sheet = guideImagePath(id);
    const thumbnail = guideThumbPath(id);
    expect({
      id,
      sheet: Boolean(sheet),
      thumbnail: Boolean(thumbnail),
    }).toEqual({
      id,
      sheet: guideIllustrated(id),
      thumbnail: guideIllustrated(id),
    });
    if (!sheet || !thumbnail) continue;
    for (const url of [sheet, thumbnail]) {
      expect(url.startsWith(guidePicturesUrl)).toBe(true);
      expect(url.endsWith(".avif")).toBe(true);
      expect(encoded[url.slice(guidePicturesUrl.length)]).toMatch(
        /^[0-9a-f]{64}$/,
      );
    }
  }
  // The browser decodes AVIF from the bucket's URLs.
  await page.goto("/privacy");
  const loaded = await page.evaluate(
    (src) =>
      new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image.naturalWidth);
        image.onerror = () => reject(new Error(`${src} didn't load`));
        image.src = src;
      }),
    guideImagePath(illustrated[0]?.id ?? "") ?? "",
  );
  expect(loaded).toBe(2);
});

test("Undo puts back the last Done or Skip and the rest Done started", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real workout screen, drawn with a synthetic workout and no account.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/workout-harness.tsx");
  const exercise = "Goblet squat";
  await expect(
    page.getByRole("heading", { name: new RegExp(`^${exercise}, `) }),
  ).toBeVisible();
  const bar = page.locator("[data-slot=set-bar]");
  const rest = page.getByRole("timer", { name: "Rest timer" });
  const choice = (set: number, state: string) =>
    page.getByRole("button", { name: `${exercise} set ${set}, ${state}` });
  const undo = (label: string) =>
    bar.getByRole("button", { name: `Undo ${exercise} set 1 ${label}` });
  const done = bar.getByRole("button", { name: `${exercise} set 1 complete` });
  await expect(bar.getByRole("button", { name: /^Undo / })).toHaveCount(0);

  // Done, then a value typed in the next set, then Undo: the mark and the
  // rest go back, and the typed value stays.
  await done.click();
  await expect(choice(1, "done")).toBeVisible();
  await expect(rest).not.toContainText("Not running");
  const reps = page.getByRole("spinbutton", { name: `${exercise} set 2 reps` });
  await reps.fill("9");
  await expect(undo("done")).toBeInViewport({ ratio: 1 });
  await undo("done").click();
  await expect(choice(1, "in progress")).toBeVisible();
  await expect(rest).toContainText("Not running");
  await expect(reps).toHaveValue("9");
  await expect(done).toBeFocused();
  await expect(
    page.getByRole("status").filter({ hasText: "mark cleared" }),
  ).toHaveText(`${exercise} set 1: mark cleared.`);
  await expect(bar.getByRole("button", { name: /^Undo / })).toHaveCount(0);

  // A rest changed after Done keeps running once Done is undone.
  await done.click();
  await page.getByRole("button", { name: "Lengthen by 15 s" }).click();
  await undo("done").click();
  await expect(choice(1, "in progress")).toBeVisible();
  await expect(rest).not.toContainText("Not running");

  // Skip, then Undo.
  await bar.getByRole("button", { name: `${exercise} set 1 skip` }).click();
  await expect(choice(1, "skipped")).toBeVisible();
  await undo("skipped").click();
  await expect(choice(1, "in progress")).toBeVisible();
});

for (const width of [320, 360])
  test(`shows five-character weights in full in a four-field set row at ${width}px`, async ({
    page,
    context,
  }) => {
    hydrateOnNavigation(context);
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/privacy");
    // The real workout screen, drawn with a synthetic workout and no account.
    await page.evaluate(async (harness) => {
      await import(/* @vite-ignore */ harness);
    }, "/e2e/workout-harness.tsx");
    const exercise = "Supported one-arm row";
    // The workout draws once its records load.
    await expect(
      page.getByRole("heading", { name: new RegExp(`^${exercise}, `) }),
    ).toBeVisible();
    await chooseSet(page, exercise, 1);
    const weight = (set: number) =>
      page.getByRole("spinbutton", {
        name: `${exercise} set ${set} weight, kg per dumbbell`,
      });
    // The chosen set draws its fields' boxes; the next shows only values.
    for (const [set, shown] of [
      [1, "12.25"],
      [2, "112.5"],
    ] as const) {
      await expect(weight(set)).toHaveValue(shown);
      await expect(weight(set)).toBeInViewport();
      // The value fits its field, with nothing scrolled out of sight.
      const { scroll, client } = await weight(set).evaluate((input) => ({
        scroll: input.scrollWidth,
        client: input.clientWidth,
      }));
      expect(scroll, `${shown} at ${width}px`).toBeLessThanOrEqual(client);
    }
    // Every set field stays within the screen, and so does the page.
    for (const field of await page.locator("[data-slot=set] input").all()) {
      const box = await field.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? width) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    // Each field keeps a heading: the column headings from 360px, and below
    // that one above each field.
    const card = page
      .locator("div")
      .filter({ has: page.locator("[data-slot=sets]") })
      .filter({ has: weight(1) })
      .last();
    for (const heading of [
      "kg / dumbbell",
      "Left reps",
      "Right reps",
      "Reps left",
    ])
      await expect(
        card.getByText(heading, { exact: true }).filter({ visible: true }),
      ).not.toHaveCount(0);
    const done = page.getByRole("button", {
      name: `${exercise} set 1 complete`,
    });
    await expect(done).toBeInViewport({ ratio: 1 });
    await done.click();
    await expect(
      page.getByRole("button", { name: `${exercise} set 1, done` }),
    ).toBeVisible();
  });

test("an open exercise lists its recent sessions without moving typing", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real workout screen, with four finished Strength A workouts before it.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/workout-history-harness.tsx");
  const exercise = "Goblet squat";
  await expect(
    page.getByRole("heading", { name: new RegExp(`^${exercise}, `) }),
  ).toBeVisible();
  const recent = page.getByRole("button", { name: "Recent sessions" });
  // Only the open exercise lists its sessions, closed until asked.
  await expect(recent).toHaveCount(1);
  await expect(recent).toHaveAttribute("aria-expanded", "false");
  const table = page.getByRole("table");
  await expect(table).toBeHidden();
  await recent.click();
  await expect(recent).toHaveAttribute("aria-expanded", "true");
  // The latest three sessions, newest first, with the change from the one before.
  const rows = table.getByRole("row");
  await expect(rows).toHaveText([
    /^Date\s*Best set\s*Change$/,
    /^Thu 1 Jan\s*14 kg × 10\s*\+2 kg$/,
    /^Mon 29 Dec\s*12 kg × 10\s*No change$/,
    /^Mon 22 Dec\s*12 kg × 10\s*\+2 kg$/,
  ]);
  // Last time and the weight advice stay.
  await expect(page.locator("[data-slot=last-result]")).toHaveText(
    "Last time: 14 kg × 10 reps",
  );
  await expect(
    page.getByText(
      "Repeat the load and build controlled reps within the range.",
    ),
  ).toBeVisible();
  // Typing in a set keeps its focus and value with the sessions open.
  const weight = page.getByRole("spinbutton", {
    name: `${exercise} set 1 weight, kg per dumbbell`,
  });
  await weight.fill("15");
  await expect(weight).toBeFocused();
  await expect(weight).toHaveValue("15");
  await expect(rows).toHaveCount(4);
  // An exercise with no completed session shows no list.
  await page.goto("/privacy");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/workout-harness.tsx");
  await expect(
    page.getByRole("heading", { name: new RegExp(`^${exercise}, `) }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Recent sessions" }),
  ).toHaveCount(0);
});

test("History compares a finished workout with its routine's previous session", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real History page, as Finish opens it, with two synthetic Strength A
  // workouts and one Strength B.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/comparison-harness.tsx");
  const comparison = page.getByRole("region", { name: "Since Thu 1 Jan" });
  await expect(comparison).toBeVisible();
  const rows = comparison.locator("[data-slot=comparison-row]");
  const expected = [
    ["Duration", "46:30", "−3 min 30 sec"],
    ["Goblet squat", "22 kg × 10", "+2 kg"],
    ["Flat dumbbell bench press", "16 kg × 10", "+2 reps"],
    ["Supported one-arm row", "14 kg × 12 each side", "No change"],
    ["Dumbbell Romanian deadlift", "18 kg × 8", "−2 kg"],
    ["Lateral raise", "6 kg × 14", "+2 reps"],
    ["Forearm plank", "45 s", "+5 s"],
  ];
  await expect(rows).toHaveCount(expected.length);
  for (const [index, [label, value, change]] of expected.entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole("term")).toHaveText(label ?? "");
    await expect(row.getByRole("definition")).toHaveText([
      value ?? "",
      change ?? "",
    ]);
  }
  // Each change stays on one line, and the page doesn't scroll sideways.
  for (const change of await rows.getByRole("definition").all()) {
    const box = await change.boundingBox();
    expect(box?.height ?? 0).toBeLessThan(24);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  // The routine's first session has nothing to compare with yet.
  await page.getByRole("button", { name: /Strength B, done/ }).click();
  await expect(
    page.getByText(
      "First Strength B in History. Your next one will show what changed.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: /^Since / })).toHaveCount(0);
});

test("Progress shows each exercise's record and the fastest easy run in each distance range", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  // The real Progress page with synthetic Strength A workouts, one corrected
  // to a lighter squat, and easy runs beside an interval run and a run
  // under 1 km.
  await page.goto("/privacy?view=strength");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/progress-harness.tsx");
  const card = (name: string) =>
    page.locator("[data-slot=strength-card]", { hasText: name });
  // The corrected 26 kg squat no longer counts; the heaviest set does.
  const squat = card("Goblet squat").locator("[data-slot=strength-record]");
  await expect(squat.getByRole("term")).toHaveText("Record · Mon 22 Dec");
  await expect(squat.getByRole("definition")).toHaveText("24 kg × 8");
  // A timed hold's record is its longest hold, and sides use the weaker side.
  await expect(
    card("Forearm plank").locator("[data-slot=strength-record]"),
  ).toContainText("60 s");
  await expect(
    card("Supported one-arm row").locator("[data-slot=strength-record]"),
  ).toContainText("14 kg × 12 each side");
  // A card with one session has no record yet.
  await expect(
    card("Hammer curl").locator("[data-slot=strength-record]"),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Page sections" })
    .getByRole("link", { name: "Runs", exact: true })
    .click();
  const records = page.getByRole("region", { name: "Run records" });
  await expect(records.getByRole("listitem")).toHaveText(
    [
      "1 to 5 kilometres: 5:30 per kilometre, 3.2 kilometres in 17 minutes 36 seconds on Tue 23 Dec",
      "5 to 10 kilometres: 5:12 per kilometre, 6.2 kilometres in 32 minutes 14 seconds on Sat 3 Jan",
      "10 to 21.1 kilometres: 5:50 per kilometre, 10.2 kilometres in 59 minutes 30 seconds on Sat 20 Dec",
    ].map((spoken) => new RegExp(`^${spoken}`)),
  );
  await expect(records).toContainText(
    "Fastest average pace in each distance range, from whole runs without set steps.",
  );
  // A long run name truncates, so the row's distance, time and mark stay on
  // a phone's screen.
  const width = page.viewportSize()?.width ?? 0;
  const row = page
    .getByRole("region", { name: "Runs", exact: true })
    .getByRole("link", { name: /^Intervals: 6 × 400 m on / });
  for (const part of [
    row.getByText("6 km", { exact: true }),
    row.getByText("27:00", { exact: true }),
    row.locator("[data-slot=status-circle]"),
  ]) {
    const box = await part.boundingBox();
    expect((box?.x ?? width) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
});

test("Progress reviews last week's training, food, bodyweight and records", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  if ((page.viewportSize()?.width ?? 0) < 600)
    await page.setViewportSize({ width: 375, height: 812 });
  // The real Progress page on Monday 5 Jan, with synthetic sessions, meals
  // and weigh-ins in the weeks before.
  await page.goto("/privacy");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/progress-harness.tsx");
  const review = page.getByRole("region", {
    name: "Last week · 29 Dec 2025 – 4 Jan",
  });
  await expect(
    review.locator("[data-slot=weekly-review-row] > .sr-only"),
  ).toHaveText([
    "Training: 2 of 5 planned done, 3 not recorded, 3 added",
    "Food: Logged on 4 of 7 days, logged days average 930 kcal and 50 g protein",
    "Bodyweight: 80.0 kg average, 3 weigh-ins, −0.5 kg from the week before",
    "Records: 3 new records",
  ]);
  for (const name of ["Machine chest press", "Machine shoulder press"]) {
    const label = review.getByText(name, { exact: true });
    await expect(label).toBeVisible();
    expect(
      await label.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  // The corrected squat and the sets that only tie an earlier best set no
  // record; the 6.2 km run beats the 8 km run's pace.
  await expect(review.getByRole("listitem").last()).toHaveText(
    /^Run of 5 to 10 kilometres: 5:12 per kilometre, 6.2 kilometres in 32 minutes 14 seconds on Sat 3 Jan/,
  );
  await expect(review).toContainText(
    "A new record beats your best from the weeks before.",
  );
});

for (const width of [320, 360])
  test(`shows five-character weights in full in History's set editor at ${width}px`, async ({
    page,
    context,
  }) => {
    hydrateOnNavigation(context);
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/privacy");
    // The real History page, drawn with a synthetic finished workout and no
    // account.
    await page.evaluate(async (harness) => {
      await import(/* @vite-ignore */ harness);
    }, "/e2e/history-harness.tsx");
    await page.getByRole("button", { name: /^Correct Strength A/ }).click();
    await expect(
      page.getByRole("heading", { name: /^Correct Strength A/, level: 1 }),
    ).toBeVisible();
    const exercise = "Supported one-arm row";
    const weight = (set: number) =>
      page.getByRole("spinbutton", {
        name: `${exercise} set ${set} weight, kg per dumbbell`,
      });
    for (const [set, shown] of [
      [1, "12.25"],
      [2, "112.5"],
    ] as const) {
      await expect(weight(set)).toHaveValue(shown);
      await weight(set).scrollIntoViewIfNeeded();
      await expect(weight(set)).toBeInViewport({ ratio: 1 });
      // The value fits its field, with nothing scrolled out of sight.
      const { scroll, client } = await weight(set).evaluate((input) => ({
        scroll: input.scrollWidth,
        client: input.clientWidth,
      }));
      expect(scroll, `${shown} at ${width}px`).toBeLessThanOrEqual(client);
    }
    // Every set field stays within the screen, and so does the page.
    for (const field of await page.locator("[data-slot=set] input").all()) {
      const box = await field.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? width) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    // Each field has a visible heading above it.
    const set = page.locator("[data-slot=set]").filter({ has: weight(1) });
    for (const [heading, field] of [
      ["kg / dumbbell", `${exercise} set 1 weight, kg per dumbbell`],
      ["Left reps", `${exercise} set 1 reps`],
      ["Right reps", `${exercise} set 1 right reps`],
      ["Reps left", `Reps left, ${exercise} set 1`],
    ]) {
      const label = set.getByText(heading, { exact: true });
      await expect(label).toBeVisible();
      const input = set.getByRole("spinbutton", { name: field, exact: true });
      await expect(input).toBeVisible();
      const [above, below] = await Promise.all([
        label.boundingBox(),
        input.boundingBox(),
      ]);
      expect(
        (above?.y ?? Infinity) + (above?.height ?? 0),
        heading,
      ).toBeLessThanOrEqual(below?.y ?? 0);
    }
  });

test("adds food to Saved meals once, and offers to try again when that save fails", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real Food page, drawn with synthetic meals and no account.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx");
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  const status = page.getByRole("status");
  const entries = page.locator("[data-slot=list-row]");
  const savedMeals = page.getByRole("button", {
    name: /^Add saved meal \d+: /,
  });
  const retry = page.getByRole("button", { name: "Add to Saved meals" });
  async function addFood(name: string, calories: string) {
    await page.getByLabel("Meal or snack").fill(name);
    await page.getByLabel("Calories · kcal").fill(calories);
    await page.getByLabel("Protein · g", { exact: true }).fill("9");
    await page.getByRole("checkbox", { name: "Add to Saved meals" }).check();
    await page.getByRole("button", { name: "Add food", exact: true }).click();
  }
  await expect(entries).toHaveCount(2);
  await expect(savedMeals).toHaveCount(1);

  // The first save logs the food and adds it to Saved meals.
  await addFood("Synthetic toast", "300");
  await expect(status).toHaveText("Added Synthetic toast for Mon 5 Jan 2026.");
  await expect(entries).toHaveCount(3);
  await expect(savedMeals).toHaveCount(2);

  // Food that matches a saved meal doesn't add it again.
  await addFood("synthetic TOAST", "300");
  await expect(status).toHaveText(
    "Added synthetic TOAST for Mon 5 Jan 2026. It is already in Saved meals.",
  );
  await expect(entries).toHaveCount(4);
  await expect(savedMeals).toHaveCount(2);

  // Device storage refuses the saved meal once, as when it is full. The
  // food stays logged, and the page says the saved meal is missing.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let refused = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!refused && value.includes('"kind":"regular"')) {
        refused = true;
        throw new DOMException("Storage is full.", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await addFood("Synthetic soup", "180");
  await expect(status).toHaveText(
    "Added Synthetic soup for Mon 5 Jan 2026. It wasn't added to Saved meals.",
  );
  await expect(entries).toHaveCount(5);
  await expect(savedMeals).toHaveCount(2);

  // Removing and restoring another entry leaves the retry for soup available.
  await page.getByRole("button", { name: "Remove Synthetic wrap" }).click();
  await page
    .getByRole("alertdialog", { name: "Remove Synthetic wrap?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(retry).toBeVisible();
  await expect(status.filter({ hasText: "Synthetic soup" })).toContainText(
    "wasn't added to Saved meals",
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("[data-slot=food-removal-notice]")).toContainText(
    "Added Synthetic wrap back",
  );
  await expect(retry).toBeVisible();

  // Trying again saves only the saved meal: the day keeps one entry.
  await retry.click();
  await expect(status).toHaveText("Added Synthetic soup to Saved meals.");
  await expect(retry).toHaveCount(0);
  await expect(entries).toHaveCount(5);
  await expect(entries.filter({ hasText: "Synthetic soup" })).toHaveCount(1);
  await expect(savedMeals).toHaveCount(3);
});

test("undoes removing a logged meal once, and offers Undo again when that save fails", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real Food page, drawn with synthetic meals and no account.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx");
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  const status = page.locator("[data-slot=food-removal-notice]");
  const entries = page.locator("[data-slot=list-row]");
  const wrap = entries.filter({ hasText: "Synthetic wrap" });
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(entries).toHaveCount(2);
  const logged = await wrap.innerText();
  expect(logged).toContain("Estimated nutrition · medium confidence");

  // Removing still asks first, then offers Undo.
  await page.getByRole("button", { name: "Remove Synthetic wrap" }).click();
  await page
    .getByRole("alertdialog", { name: "Remove Synthetic wrap?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(status).toHaveText(
    "Removed Synthetic wrap from Mon 5 Jan 2026.",
  );
  await expect(wrap).toHaveCount(0);

  // Device storage refuses the first Undo, as when it is full. Undo stays.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let refused = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!refused && value.includes('"name":"Synthetic wrap"')) {
        refused = true;
        throw new DOMException("Storage is full.", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await undo.click();
  await expect(status).toHaveText("Synthetic wrap wasn't added back.");
  await expect(wrap).toHaveCount(0);

  // Trying again adds the entry back once, as it was.
  await undo.click();
  await expect(status).toHaveText(
    "Added Synthetic wrap back to Mon 5 Jan 2026.",
  );
  await expect(undo).toHaveCount(0);
  await expect(entries).toHaveCount(2);
  await expect(wrap).toHaveCount(1);
  expect(await wrap.innerText()).toBe(logged);
});

test("copies recent meals with portions, and copies only the rest after a failed save", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real Food page, drawn with synthetic meals and no account.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx");
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  const entries = page.locator("[data-slot=list-row]");
  await expect(entries).toHaveCount(2);

  await page.getByRole("button", { name: "Copy meals" }).click();
  const sheet = page.getByRole("dialog", { name: "Copy meals" });
  await expect(sheet).toContainText("Copies to today, Mon 5 Jan 2026");
  await expect(sheet.getByLabel("Copy to")).toHaveValue("2026-01-05");
  // Today's own meals stay out, and oats logged on two days shows once.
  const rows = sheet.locator("[data-slot=repeat-row]");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Synthetic porridge" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Synthetic oats" })).toHaveCount(1);
  await sheet.getByRole("checkbox", { name: /Synthetic oats/ }).check();

  // By date opens on the day before, and keeps the meals already chosen.
  await sheet.getByText("By date", { exact: true }).click();
  const loggedOn = sheet.getByLabel("Logged on");
  await expect(loggedOn).toHaveValue("2026-01-04");

  // A day's meals never copy onto that same day.
  await loggedOn.fill("2026-01-05");
  await expect(rows).toHaveCount(0);
  await expect(sheet.getByRole("alert")).toHaveText(
    "These meals are already on Mon 5 Jan 2026. Choose a different day to copy to.",
  );
  await expect(
    sheet.getByRole("button", { name: "Copy 1 meal to today" }),
  ).toBeDisabled();
  await loggedOn.fill("2026-01-04");
  await expect(rows).toHaveCount(2);
  await expect(
    sheet.getByRole("checkbox", { name: /Synthetic oats/ }),
  ).toBeChecked();
  await sheet.getByRole("checkbox", { name: /Synthetic curry/ }).check();
  await sheet
    .getByRole("button", { name: "Larger portion of Synthetic curry" })
    .click();
  await expect(sheet.locator("[data-slot=portion] output").last()).toHaveText(
    /×1\.5/,
  );

  // Device storage refuses the curry twice, as when it is full.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let refused = 0;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (refused < 2 && value.includes('"name":"Synthetic curry"')) {
        refused++;
        throw new DOMException("Storage is full.", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await sheet.getByRole("button", { name: "Copy 2 meals to today" }).click();
  await expect(sheet.getByRole("alert")).toContainText(
    "Copied Synthetic oats to Mon 5 Jan 2026. Synthetic curry wasn't copied. Try again to copy it.",
  );
  await expect(entries).toHaveCount(3);

  // The sheet still explains how to recover if storage remains full.
  const retry = sheet.getByRole("button", { name: "Copy 1 meal to today" });
  await retry.click();
  await expect(sheet.getByRole("alert")).toContainText("Free space and retry.");
  await expect(entries).toHaveCount(3);

  // Trying again copies only the curry, at its chosen portion.
  await retry.click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText(
    "Copied Synthetic curry to Mon 5 Jan 2026.",
  );
  await expect(entries).toHaveCount(4);
  await expect(entries.filter({ hasText: "Synthetic oats" })).toHaveCount(1);
  await expect(entries.filter({ hasText: "Synthetic curry" })).toContainText(
    "1080",
  );
});

test("copies an earlier day's meals to today, or to another day, and opens that day", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real Food page on Sun 4 Jan, the day before the synthetic today.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx?day=2026-01-04");
  const day = page.getByRole("heading", { level: 2, name: "Sun 4 Jan 2026" });
  await expect(day).toBeVisible();
  const entries = page.locator("[data-slot=list-row]");
  await expect(entries).toHaveCount(2);

  // It starts from the day's own meals, copying them to today.
  await page.getByRole("button", { name: "Copy meals" }).click();
  const sheet = page.getByRole("dialog", { name: "Copy meals" });
  await expect(sheet).toContainText("Copies to today, Mon 5 Jan 2026");
  const copyTo = sheet.getByLabel("Copy to");
  await expect(copyTo).toHaveValue("2026-01-05");
  await expect(sheet.getByLabel("Logged on")).toHaveValue("2026-01-04");
  const rows = sheet.locator("[data-slot=repeat-row]");
  await expect(rows).toHaveCount(2);
  for (const name of ["Synthetic oats", "Synthetic curry"])
    await sheet.getByRole("checkbox", { name: new RegExp(name) }).check();
  const copy = sheet.getByRole("button", { name: "Copy 2 meals to today" });
  await expect(copy).toBeEnabled();

  // Choosing the same day as the destination stops the copy.
  await copyTo.fill("2026-01-04");
  await expect(sheet).toContainText("Copies to Sun 4 Jan 2026");
  await expect(sheet.getByRole("alert")).toHaveText(
    "These meals are already on Sun 4 Jan 2026. Choose a different day to copy to.",
  );
  // The chosen meals are already on Sun 4 Jan, so none count.
  await expect(
    sheet.getByRole("button", { name: "Copy meals" }),
  ).toBeDisabled();

  // Recent leaves out Sun 4 Jan, and the meals chosen from it, now out of
  // sight, can't be copied back onto it.
  await sheet.getByText("Recent", { exact: true }).click();
  const recent = sheet.locator("[data-slot=repeat-row]");
  await expect(recent).toHaveCount(3);
  await expect(recent.filter({ hasText: "Synthetic curry" })).toHaveCount(0);
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(
    sheet.getByRole("button", { name: "Copy meals" }),
  ).toBeDisabled();

  // A cleared date field asks for a day and copies nothing.
  await copyTo.fill("");
  await expect(sheet.getByRole("alert")).toHaveText("Choose a day to copy to.");
  await expect(sheet).not.toContainText("Copies to");
  await expect(
    sheet.getByRole("button", { name: "Copy 2 meals" }),
  ).toBeDisabled();

  // Another day works too, and the Food page opens on it with the message.
  await sheet.getByText("By date", { exact: true }).click();
  await copyTo.fill("2026-01-07");
  await sheet
    .getByRole("button", { name: "Copy 2 meals to Wed 7 Jan" })
    .click();
  await expect(sheet).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 2, name: "Wed 7 Jan 2026" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(
    "Copied 2 meals to Wed 7 Jan 2026.",
  );
  await expect(entries).toHaveCount(2);

  // Back on Sun 4 Jan, its meals are unchanged; copying them goes to today.
  await page.getByRole("link", { name: /^Back to today/ }).click();
  await page.getByRole("link", { name: /^Previous day/ }).click();
  await expect(day).toBeVisible();
  await expect(entries).toHaveCount(2);
  await page.getByRole("button", { name: "Copy meals" }).click();
  await sheet.getByRole("checkbox", { name: /Synthetic oats/ }).check();
  await sheet.getByRole("button", { name: "Copy 1 meal to today" }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Today" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(
    "Copied Synthetic oats to Mon 5 Jan 2026.",
  );
  await expect(entries).toHaveCount(3);
  await expect(entries.filter({ hasText: "Synthetic oats" })).toHaveCount(1);
});

test("keeps a meal chosen from Recent on its row when Copy to changes, and copies it once", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx");
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  const entries = page.locator("[data-slot=list-row]");
  const open = page.getByRole("button", { name: "Copy meals" });
  const sheet = page.getByRole("dialog", { name: "Copy meals" });
  const oats = sheet.getByRole("checkbox", { name: /Synthetic oats/ });

  // The same oats on yesterday and today.
  await open.click();
  await oats.check();
  await sheet.getByRole("button", { name: "Copy 1 meal to today" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(entries.filter({ hasText: "Synthetic oats" })).toHaveCount(1);

  // Chosen from Recent at one and a half portions, then sent to tomorrow,
  // where Recent shows today's oats on the same row.
  await open.click();
  await oats.check();
  await sheet
    .getByRole("button", { name: "Larger portion of Synthetic oats" })
    .click();
  await sheet.getByLabel("Copy to").fill("2026-01-06");
  const rows = sheet.locator("[data-slot=repeat-row]");
  await expect(rows.filter({ hasText: "Synthetic oats" })).toHaveCount(1);
  await expect(oats).toBeChecked();
  await expect(sheet.locator("[data-slot=portion] output")).toHaveText(/×1\.5/);
  const copy = sheet.getByRole("button", { name: "Copy 1 meal to Tue 6 Jan" });
  await expect(copy).toBeEnabled();

  // Unticking it leaves nothing to copy, and ticking it again chooses it once.
  await oats.uncheck();
  await expect(
    sheet.getByRole("button", { name: "Copy meals" }),
  ).toBeDisabled();
  await oats.check();
  await copy.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Tue 6 Jan 2026" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(
    "Copied Synthetic oats to Tue 6 Jan 2026.",
  );
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText("380");
});

test("keeps one choice for a meal chosen by date across Recent, By date and Copy to", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx?day=2026-01-04");
  const entries = page.locator("[data-slot=list-row]");
  const open = page.getByRole("button", { name: "Copy meals" });
  const sheet = page.getByRole("dialog", { name: "Copy meals" });
  const oats = sheet.getByRole("checkbox", { name: /Synthetic oats/ });
  const portion = sheet.locator("[data-slot=portion] output");
  const larger = sheet.getByRole("button", {
    name: "Larger portion of Synthetic oats",
  });
  const copyTo = sheet.getByLabel("Copy to");
  const recent = sheet.getByText("Recent", { exact: true });
  const byDate = sheet.getByText("By date", { exact: true });
  const toToday = sheet.getByRole("button", { name: "Copy 1 meal to today" });

  // The same oats on Sun 4 Jan and today.
  await open.click();
  await oats.check();
  await toToday.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Today" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /^Previous day/ }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Sun 4 Jan 2026" }),
  ).toBeVisible();

  // Chosen under By date, then shown on Recent's row for tomorrow.
  await open.click();
  await oats.check();
  await copyTo.fill("2026-01-06");
  await recent.click();
  await expect(oats).toBeChecked();
  await expect(portion).toHaveText("×11 portion");
  await larger.click();
  await expect(
    sheet.getByRole("button", { name: "Copy 1 meal to Tue 6 Jan" }),
  ).toBeEnabled();

  // Back to today: one oats at ×1.5 in Recent and By date.
  await copyTo.fill("2026-01-05");
  await expect(oats).toBeChecked();
  await expect(portion).toHaveText(/×1\.5/);
  await expect(toToday).toBeEnabled();
  await byDate.click();
  await expect(oats).toBeChecked();
  await expect(portion).toHaveText(/×1\.5/);

  // Unticking once in Recent clears it from both lists.
  await recent.click();
  await oats.uncheck();
  await expect(
    sheet.getByRole("button", { name: "Copy meals" }),
  ).toBeDisabled();
  await byDate.click();
  await expect(oats).not.toBeChecked();

  // Chosen again under By date at ×1.5, it copies once.
  await oats.check();
  await larger.click();
  await recent.click();
  await expect(oats).toBeChecked();
  await expect(portion).toHaveText(/×1\.5/);
  await toToday.click();
  await expect(page.getByRole("status")).toHaveText(
    "Copied Synthetic oats to Mon 5 Jan 2026.",
  );
  const copied = entries.filter({ hasText: "Synthetic oats" });
  await expect(copied).toHaveCount(2);
  await expect(copied.filter({ hasText: "570" })).toHaveCount(1);
});

test("shows the day's weigh-in, edits it, saves only over the version shown and undoes a removal", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  // The real Bodyweight page, drawn with synthetic weigh-ins and no account.
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/bodyweight-harness.tsx");
  await expect(
    page.getByRole("heading", { level: 1, name: "Bodyweight" }),
  ).toBeVisible();
  const day = page.getByRole("region", { name: /^Weigh-in · / });
  const date = page.getByLabel("Date (weigh-in)", { exact: true });
  const weight = page.getByLabel("Weight · kg", { exact: true });
  const save = page.getByRole("button", { name: "Save weigh-in" });
  const status = page.getByRole("status").filter({ hasText: /\S/ });
  const alert = page.getByRole("alert");
  const harness = page.evaluate.bind(page);

  // The day's weigh-in, and what saving another does.
  await expect(day).toHaveAccessibleName("Weigh-in · Mon 5 Jan");
  await expect(day).toContainText("78.4 kg");
  await expect(weight).toHaveAccessibleDescription(
    "From 20 to 500 kg. A new weigh-in replaces the one saved for that date.",
  );

  // Edit fills the form, and a two-decimal weight saves over it.
  await day.getByRole("button", { name: "Edit this weigh-in" }).click();
  await expect(date).toHaveValue("2026-01-05");
  await expect(weight).toHaveValue("78.4");
  await expect(weight).toBeFocused();
  await weight.fill("78.25");
  await save.click();
  await expect(status).toHaveText("Saved 78.3 kg for Mon 5 Jan 2026.");
  await expect(day).toContainText("78.3 kg");
  await expect(weight).toHaveValue("");

  // Another device changes it while the edit is open: Save keeps the typed
  // weight and asks, and a second Save replaces the version now shown.
  await day.getByRole("button", { name: "Edit this weigh-in" }).click();
  await harness(() =>
    window.bodyweightHarness?.saveElsewhere("2026-01-05", 77),
  );
  await expect(day).toContainText("77.0 kg");
  await weight.fill("78");
  await save.click();
  await expect(alert).toHaveText(
    "This weigh-in changed since you opened it, so your edit wasn't saved. Check the weigh-in for this date, then save again to replace it.",
  );
  await expect(weight).toHaveValue("78");
  await save.click();
  await expect(status).toHaveText("Saved 78.0 kg for Mon 5 Jan 2026.");
  await expect(day).toContainText("78.0 kg");

  // Removed elsewhere: Save says so, and a second Save adds it again.
  await day.getByRole("button", { name: "Edit this weigh-in" }).click();
  await harness(() => window.bodyweightHarness?.removeElsewhere("2026-01-05"));
  await expect(day).toContainText("No weigh-in recorded for this day.");
  await save.click();
  await expect(alert).toHaveText(
    "This weigh-in was removed since you opened it, so your edit wasn't saved. Save again to add it.",
  );
  await save.click();
  await expect(status).toHaveText("Saved 78.0 kg for Mon 5 Jan 2026.");

  // An edit moved to a date with a weigh-in asks before replacing it, and
  // the confirmation names the date it saved.
  await day.getByRole("button", { name: "Edit this weigh-in" }).click();
  await date.fill("2026-01-04");
  await weight.fill("78.5");
  await save.click();
  await expect(alert).toHaveText(
    "There's already a weigh-in for Sun 4 Jan 2026. Save again to replace it.",
  );
  await save.click();
  await expect(status).toHaveText("Saved 78.5 kg for Sun 4 Jan 2026.");
  await expect(day).toContainText("78.0 kg");
  await expect(date).toHaveValue("2026-01-05");

  // A failed save keeps what was typed.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let refused = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!refused && value.includes('"kind":"weight"')) {
        refused = true;
        throw new DOMException("Storage is full.", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await weight.fill("79.75");
  await save.click();
  await expect(alert).toHaveText(
    "This weigh-in could not be saved. Check the message above.",
  );
  await expect(weight).toHaveValue("79.75");
  await expect(date).toHaveValue("2026-01-05");

  // All weigh-ins shows another day from the date card at the top.
  await page.getByRole("button", { name: "All weigh-ins" }).click();
  await page.getByRole("link", { name: "Fri 2 Jan 2026 78.8 kg" }).click();
  await expect(day).toHaveAccessibleName("Weigh-in · Fri 2 Jan");
  await expect(day).toContainText("78.8 kg");
  await expect(date).toHaveValue("2026-01-02");
  await expect(weight).toHaveValue("");
  await expect(page.locator("[data-date-part=chooser]")).toBeFocused();

  // Remove asks first, then says what it removed.
  await day.getByRole("button", { name: "Remove this weigh-in" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(status).toHaveText("Removed the weigh-in for Fri 2 Jan 2026.");
  await expect(day).toContainText("No weigh-in recorded for this day.");

  // Undo brings it back once, and focus moves to it.
  const undo = (date: string) =>
    page.getByRole("button", {
      name: `Undo removing the weigh-in for ${date}`,
    });
  await undo("Fri 2 Jan 2026").click();
  await expect(status).toHaveText("Restored 78.8 kg for Fri 2 Jan 2026.");
  await expect(day).toContainText("78.8 kg");
  await expect(undo("Fri 2 Jan 2026")).toHaveCount(0);
  await expect(
    day.getByRole("button", { name: "Edit this weigh-in" }),
  ).toBeFocused();

  // Removing from All weigh-ins shows Undo there. A weigh-in saved for the
  // date since stays.
  const all = page.getByRole("button", { name: "All weigh-ins" });
  if ((await all.getAttribute("aria-expanded")) !== "true") await all.click();
  const removeFromList = async (date: string) => {
    await page.getByRole("button", { name: `Remove weigh-in ${date}` }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await expect(status).toHaveText(`Removed the weigh-in for ${date}.`);
  };
  await removeFromList("Thu 1 Jan 2026");
  await harness(() =>
    window.bodyweightHarness?.saveElsewhere("2026-01-01", 78.7),
  );
  await undo("Thu 1 Jan 2026").click();
  await expect(alert).toHaveText(
    "There's already a weigh-in for Thu 1 Jan 2026, so the removed one wasn't restored.",
  );
  await expect(undo("Thu 1 Jan 2026")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Thu 1 Jan 2026 78.7 kg" }),
  ).toBeVisible();

  // A failed Undo keeps Undo to try again.
  await removeFromList("Wed 31 Dec 2025");
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let refused = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!refused && value.includes('"kind":"weight"')) {
        refused = true;
        throw new DOMException("Storage is full.", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await undo("Wed 31 Dec 2025").click();
  await expect(alert).toHaveText(
    "The weigh-in could not be restored. Try Undo again.",
  );
  await undo("Wed 31 Dec 2025").click();
  await expect(status).toHaveText("Restored 79.2 kg for Wed 31 Dec 2025.");
  await expect(
    page.getByRole("link", { name: "Wed 31 Dec 2025 79.2 kg" }),
  ).toBeFocused();

  // A newer cloud weigh-in wins over both offline changes. Its value and
  // the message should agree, and the open form keeps its typed value.
  await weight.fill("82.5");
  await context.setOffline(true);
  await removeFromList("Tue 30 Dec 2025");
  await undo("Tue 30 Dec 2025").click();
  await expect(status).toHaveText("Restored 79.1 kg for Tue 30 Dec 2025.");
  await harness(() =>
    window.bodyweightHarness?.saveElsewhere("2025-12-30", 77),
  );
  await context.setOffline(false);
  await page.waitForFunction(() => Boolean(window.bodyweightHarness?.useCloud));
  await harness(() => window.bodyweightHarness?.useCloud?.());
  await expect(
    page.getByRole("link", { name: "Tue 30 Dec 2025 77 kg" }),
  ).toBeVisible();
  await expect(status).toHaveCount(0);
  await expect(weight).toHaveValue("82.5");

  // Keeping a cloud edit for one day leaves another day's Undo available.
  await context.setOffline(true);
  await day.getByRole("button", { name: "Edit this weigh-in" }).click();
  await weight.fill("81.5");
  await save.click();
  await expect(day).toContainText("81.5 kg");
  await removeFromList("Mon 29 Dec 2025");
  await harness(() =>
    window.bodyweightHarness?.saveElsewhere("2026-01-02", 76),
  );
  await context.setOffline(false);
  await page.waitForFunction(() => Boolean(window.bodyweightHarness?.useCloud));
  await harness(() => window.bodyweightHarness?.useCloud?.());
  await expect(day).toContainText("76.0 kg");
  await expect(undo("Mon 29 Dec 2025")).toBeVisible();
  await undo("Mon 29 Dec 2025").click();
  await expect(status).toHaveText("Restored 79.2 kg for Mon 29 Dec 2025.");
});

test("the guides header uses a high-resolution portrait of Bounce", async ({
  page,
}, testInfo) => {
  await page.goto("/docs");
  const portrait = page.locator("img[data-ket=wink]");
  if (testInfo.project.name === "mobile") {
    await expect(portrait).toBeHidden();
    return;
  }
  await expect(portrait).toBeVisible();
  await expect
    .poll(() =>
      portrait.evaluate(
        (image) =>
          image instanceof HTMLImageElement &&
          image.naturalWidth >= 2 * image.clientWidth,
      ),
    )
    .toBe(true);
});

test("visitors can browse guides, follow cross-links and find a specific MCP tool", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/docs");
  const search = page.getByRole("searchbox", { name: "Search guides" });
  await search.fill("no such guide");
  await expect(page.getByText("0 results")).toBeVisible();
  await search.fill("copy meals");
  await page.getByRole("link", { name: /^Save and copy meals/ }).click();
  await expect(page.locator("#save-and-copy-meals")).toBeInViewport();
  await page.goto("/docs/runs");
  await page.getByRole("link", { name: "check Health sync" }).click();
  await expect(page.locator("#import-weigh-ins-and-runs")).toBeInViewport();
  await page.goto("/docs");
  await search.fill("fitness_search_workouts");
  await page.getByRole("link", { name: /^fitness_search_workouts/ }).click();
  await expect(page.locator("#fitness_search_workouts")).toBeInViewport();
  await expect(page.locator("#fitness_search_workouts")).toContainText("read");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Endpoints", exact: true }).click();
  await expect(page.locator("#endpoints")).toBeInViewport();
  await expect(page.locator("#endpoints")).toContainText("POST /api/mcp");
  await page.getByRole("link", { name: "setting up your profile" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Choose your first plan",
  );
});

test("Apple Health nutrition appears together and can be removed without changing logged meals", async ({
  page,
  context,
}) => {
  hydrateOnNavigation(context);
  await page.goto("/privacy");
  await page.evaluate(async (harness) => {
    await import(/* @vite-ignore */ harness);
  }, "/e2e/food-harness.tsx?health");
  await expect(
    page.getByText("Apple Health · 13 g protein · 2 g fibre"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove Synthetic berries" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(page.getByText("Synthetic berries")).toHaveCount(0);
  await expect(
    page.getByText("Synthetic porridge", { exact: true }),
  ).toBeVisible();
  await page.goto("/docs/food");
  await page
    .getByRole("link", { name: "Apple Health sync", exact: true })
    .click();
  await expect(page.locator("#sync-nutrition-and-workouts")).toBeInViewport();
  await expect(
    page.getByText("Save to Apple Health", { exact: true }).first(),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
