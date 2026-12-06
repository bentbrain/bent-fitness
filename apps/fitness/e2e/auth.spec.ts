import { expect, test } from "@playwright/test";
import type { Browser, Page, Request, Route } from "@playwright/test";
import {
  clerk,
  clerkSetup,
  setupClerkTestingToken,
} from "@clerk/testing/playwright";
import { mkdir } from "node:fs/promises";
import {
  accountExport,
  ownerId,
  removeAccounts,
  testDatabase,
  withTestDatabase,
} from "./test-database";
import { defaultSettings, settingsId } from "@bent/fitness-contracts/domain";
import { storePlan } from "@bent/fitness-contracts/proposal";
import { settleWrites, trackWrites } from "./quiescence";
import { hydrateOnNavigation } from "./hydration";
import { z } from "zod";
import { guideImagePath } from "@bent/fitness-contracts/guides";
import { signInHandoffCopy } from "@bent/fitness-contracts/sign-in-handoff";
import { serveGuidePictures } from "./guide-pictures";

/** Answers the app's own confirmation question in the page. */
async function answer(page: Page, choice: string) {
  const question = page.getByRole("alertdialog");
  await question.getByRole("button", { name: choice, exact: true }).click();
  await expect(question).toBeHidden();
}
const syntheticEmails = [
  "fitness-a+clerk_test@example.com",
  "fitness-b+clerk_test@example.com",
];
async function openBodyweight(page: Page) {
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Progress", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Page sections" })
    .getByRole("link", { name: "Bodyweight", exact: true })
    .click();
}
/** Removes the synthetic accounts' rows and their photos' objects. */
async function removeSyntheticAccounts() {
  for (const email of syntheticEmails) {
    const r = await fetch(
      "https://api.clerk.com/v1/users?email_address=" +
        encodeURIComponent(email),
      {
        headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` },
      },
    );
    if (!r.ok) throw new Error("Could not load synthetic users.");
    const users = z.array(z.object({ id: z.string() })).parse(await r.json());
    await removeAccounts(users.map((user) => user.id));
  }
}
test.beforeEach(async () => {
  // The configuration and marker checks run before any lookup or change.
  await (await testDatabase()).end();
  await removeSyntheticAccounts();
});
test.afterEach(async ({ context }) => {
  await settleWrites(context);
  // Cleanup after each test too, so a run that stops here leaves no photos
  // in the development bucket.
  await removeSyntheticAccounts();
});

test.beforeAll(async () => {
  await clerkSetup({ publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY });
});
test.beforeEach(async ({ page, context }) => {
  trackWrites(context);
  hydrateOnNavigation(context);
  await serveGuidePictures(context);
  await setupClerkTestingToken({ page });
});
test("real accounts sync workout drafts, food and weight and isolate photos and exports", async ({
  page,
  browser,
}, info) => {
  const lastPhotoRead = photoReads(page);
  const writes: { url: string; body: string }[] = [];
  page.on("request", (request) => {
    const body = request.postData();
    if (
      request.method() === "POST" &&
      request.url().includes("/_serverFn/") &&
      body
    )
      writes.push({ url: request.url(), body });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Track strength sessions, runs, food and bodyweight.",
    }),
  ).toBeVisible();
  await clerk.signIn({
    page,
    emailAddress: "fitness-a+clerk_test@example.com",
  });
  await page.reload();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  const setup = page.getByRole("button", { name: "Set up my plan" });
  if (await setup.isVisible()) await setup.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await expect(page.locator("[data-feedback-host]")).toBeAttached();
  await page.getByLabel("Choose date").fill("2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await page.getByRole("link", { name: "Edit repeating week" }).click();
  await page.getByLabel("Plan start date").fill("2026-01-05");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await page.getByLabel("Choose date").fill("2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await mkdir("private/screenshots", { recursive: true });
  await page.screenshot({
    path: `private/screenshots/today-${info.project.name}.png`,
    fullPage: true,
  });
  await page
    .getByRole("link", { name: "View workout plan", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Log workout for Mon 5 Jan 2026" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Strength A", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("spinbutton", { name: /^Goblet squat set 1 weight(,|$)/ })
    .fill("8");
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.context().setOffline(true);
  await page
    .getByRole("spinbutton", { name: /^Goblet squat set 2 weight(,|$)/ })
    .fill("9");
  await expect(page.getByRole("status").first()).toContainText("Offline");
  await page
    .reload({ waitUntil: "domcontentloaded", timeout: 15000 })
    .catch((error: unknown) => {
      if (
        !(error instanceof Error) ||
        !error.message.includes("ERR_INTERNET_DISCONNECTED")
      )
        throw error;
    });
  await page.context().setOffline(false);
  await page.goto("/");
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await page.reload();
  // The page is interactive once the browser has opened the account.
  await expect(page.getByRole("status").first()).not.toHaveText("Loading…");
  await expect(
    page.getByRole("spinbutton", {
      name: /^Goblet squat set 2 weight(,|$)/,
    }),
  ).toHaveValue("9");
  await page
    .getByRole("button", { name: "How to do Goblet squat", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("dialog", { name: "Goblet squat" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Watch tutorial/ }).first(),
  ).toHaveAttribute("href", "https://www.youtube.com/watch?v=MeIiIdhvXT4");
  const illustrated = page
    .locator("[data-slot=exercise-illustration] img")
    .first();
  await expect(illustrated).toHaveAttribute(
    "src",
    guideImagePath("squat") ?? "",
  );
  await expect
    .poll(() =>
      illustrated.evaluate(
        (element) =>
          element instanceof HTMLImageElement &&
          element.complete &&
          element.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await expect(
    page.locator("[data-slot=exercise-illustration] a").first(),
  ).toHaveAttribute("target", "_blank");
  await page.screenshot({
    path: `private/screenshots/workout-${info.project.name}.png`,
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("spinbutton", {
      name: /^Goblet squat set 2 weight(,|$)/,
    }),
  ).toHaveValue("9");
  // The workout takes over the top bar; the tabs return on Week.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  await page.getByLabel("Choose date").fill("2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await page.getByLabel("Meal or snack").fill("Synthetic lunch");
  await page.getByLabel("Calories · kcal").fill("600");
  await page.getByLabel("Protein · g", { exact: true }).fill("35");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await openBodyweight(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Bodyweight" }),
  ).toBeVisible();
  await page.getByLabel("Choose date").fill("2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const upload = page.getByRole("button", { name: "Upload equipment photo" });
  // A file Fitness doesn't store is turned away before it uploads.
  const refused = page.waitForEvent("filechooser");
  await upload.click();
  await (
    await refused
  ).setFiles({
    name: "synthetic-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a photo"),
  });
  await expect(
    page.getByText("Choose a JPEG, PNG or WebP photo."),
  ).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await upload.click();
  await (
    await chooser
  ).setFiles({
    name: "synthetic-equipment.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const photo = page.getByRole("img", {
    name: "synthetic-equipment.png",
    exact: true,
  });
  await expect(photo).toBeVisible();
  const photoUrl = await lastPhotoRead();
  const ownPhoto = await page.request.get(photoUrl);
  expect(ownPhoto.status()).toBe(200);
  expect(ownPhoto.headers()["cache-control"]).toContain("no-store");
  const ownExport = await accountExport(page);
  expect(ownExport.status()).toBe(200);
  const exported = z
    .object({
      records: z.array(z.unknown()),
      photos: z.array(z.object({ name: z.string() })),
    })
    .parse(await ownExport.json());
  expect(
    exported.photos.some((p) => p.name === "synthetic-equipment.png"),
  ).toBe(true);
  const lastWrite = writes.at(-1);
  if (!lastWrite)
    throw new Error("Missing server write for CSRF verification.");
  expect(
    (
      await page.request.post(lastWrite.url, {
        headers: {
          Origin: "https://example.invalid",
          "Content-Type": "application/json",
        },
        data: lastWrite.body,
      })
    ).status(),
  ).toBe(403);
  const contextA2 = await browser.newContext({
    baseURL: "http://localhost:3025",
  });
  hydrateOnNavigation(contextA2);
  const pageA2 = await contextA2.newPage();
  await setupClerkTestingToken({ page: pageA2 });
  await pageA2.goto("/");
  await clerk.signIn({ page: pageA2, emailAddress: syntheticEmails[0] ?? "" });
  await pageA2.reload();
  await expect(pageA2.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await pageA2
    .getByRole("link", { name: "Resume workout", exact: true })
    .click();
  await expect(
    pageA2.getByRole("spinbutton", {
      name: /^Goblet squat set 2 weight(,|$)/,
    }),
  ).toHaveValue("9");
  // The workout takes over the top bar; the tabs return on Week.
  await pageA2.getByRole("link", { name: "Back to week", exact: true }).click();
  await openBodyweight(pageA2);
  await expect(
    pageA2.getByRole("heading", { level: 1, name: "Bodyweight" }),
  ).toBeVisible();
  await pageA2.getByLabel("Choose date").fill("2026-01-05");
  await expect(pageA2).toHaveURL(/date=2026-01-05/);
  await expect(
    pageA2.getByLabel("Date (weigh-in)", { exact: true }),
  ).toHaveValue("2026-01-05");
  await pageA2.getByLabel("Weight · kg", { exact: true }).fill("71");
  await pageA2.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(pageA2.getByRole("status").first()).toHaveText("Saved");
  await openBodyweight(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Bodyweight" }),
  ).toBeVisible();
  await page.getByLabel("Choose date").fill("2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await page.getByLabel("Weight · kg", { exact: true }).fill("72");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Use cloud version for this record" })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await pageA2.getByRole("link", { name: "Settings", exact: true }).click();
  await pageA2
    .getByLabel("Goal", { exact: true })
    .fill("Synthetic private cloud goal");
  await pageA2
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(pageA2.getByRole("status").first()).toHaveText("Saved");
  await page.getByLabel("Goal", { exact: true }).fill("Stale device goal");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Use cloud version for this record" })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await expect(page.getByLabel("Goal", { exact: true })).toHaveValue(
    "Synthetic private cloud goal",
  );
  await page
    .getByRole("radiogroup", { name: "Display units" })
    .getByRole("radio", { name: "Pounds" })
    .click();
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await pageA2.reload();
  await expect(pageA2.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await pageA2.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(pageA2.getByLabel("Goal", { exact: true })).toHaveValue(
    "Synthetic private cloud goal",
  );
  await contextA2.close();
  await openBodyweight(page);
  const pounds = page.getByLabel("Weight · lb", { exact: true });
  await pounds.fill("154.35");
  expect(
    await pounds.evaluate(
      (element) =>
        element instanceof HTMLInputElement && element.checkValidity(),
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.getByText("All weigh-ins", { exact: true }).click();
  await expect(
    page
      .locator("[data-slot=list-row]")
      .getByText("154.35 lb", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: /Repeating week and routines/ }).click();
  for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    await page
      .getByRole("radiogroup", { name: day, exact: true })
      .getByRole("radio", { name: "Rest" })
      .click();
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await page.getByText("Discard this workout", { exact: true }).click();
  await page
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  await answer(page, "Discard draft");
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await expect(
    page.getByText("No training days are scheduled.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Log run", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("link", { name: "Record an unscheduled run", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Record your completed run" }),
  ).toBeVisible();
  // Keep the hosted loader intact and intercept only its isolated panel UI.
  // Its real selection handler must redact the goal and remove it from ancestor context.
  await page.route("https://toolbar.bent.build/toolbar?**", async (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<pre id="context"></pre><script>addEventListener('message',event=>{if(event.data.type==='feedback:selected')document.querySelector('#context').textContent=JSON.stringify(event.data.context)});</script>`,
    }),
  );
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await page.reload();
  // The week opens in place of its skeleton once the account loads. Its
  // rotation note names the account's routines.
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  const rotation = page.locator("[data-slot=rotation-note]");
  await expect(rotation).toHaveCount(1);
  const routines = (await rotation.textContent()) ?? "";
  expect(routines).toContain("Repeating strength days take turns through");
  const panel = page
    .frames()
    .find((frame) =>
      frame.url().startsWith("https://toolbar.bent.build/toolbar?"),
    );
  if (!panel) throw new Error("Toolbar panel did not load.");
  await expect(panel.locator("#context")).toBeAttached();
  for (const selector of [
    "[data-slot=rotation-note]",
    "[data-slot=content] > section",
  ]) {
    await panel.evaluate(() =>
      window.parent.postMessage(
        { type: "feedback:select" },
        "http://localhost:3025",
      ),
    );
    await expect(page.locator("html")).toHaveCSS("cursor", "crosshair");
    await page.locator(selector).dispatchEvent("click");
    await expect(panel.locator("#context")).not.toContainText(routines);
    await expect(panel.locator("#context")).toContainText(
      selector === "[data-slot=rotation-note]"
        ? '"tag":"p"'
        : '"tag":"section"',
    );
    if (selector === "[data-slot=rotation-note]")
      await expect(panel.locator("#context")).toContainText(
        "[Private element]",
      );
  }

  const contextB = await browser.newContext({
    baseURL: "http://localhost:3025",
  });
  hydrateOnNavigation(contextB);
  const pageB = await contextB.newPage();
  await setupClerkTestingToken({ page: pageB });
  await pageB.goto("/");
  await clerk.signIn({ page: pageB, emailAddress: syntheticEmails[1] ?? "" });
  await pageB.reload();
  await expect(
    pageB.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  // The photo's URL names the account it was shown for, so B's request is
  // refused. Under B's own account no such photo exists.
  expect((await pageB.request.get(photoUrl)).status()).toBe(409);
  const photoForB = new URL(photoUrl, "http://localhost:3025");
  photoForB.searchParams.set("owner", await ownerId(pageB));
  expect((await pageB.request.get(photoForB.href)).status()).toBe(404);
  const otherExport = z
    .object({ records: z.array(z.unknown()), photos: z.array(z.unknown()) })
    .parse(await (await accountExport(pageB)).json());
  expect(otherExport.records).toHaveLength(0);
  expect(otherExport.photos).toHaveLength(0);
  await clerk.signOut({ page: pageB });
  expect((await pageB.request.get(photoUrl)).status()).toBe(403);
  await clerk.signIn({
    page: pageB,
    emailAddress: "fitness-denied+clerk_test@example.com",
  });
  await pageB.reload();
  await expect(
    pageB.getByText(
      "This account needs an invitation. Contact the app owner.",
      { exact: true },
    ),
  ).toBeVisible();
  expect((await pageB.request.get("/api/export")).status()).toBe(403);
  await contextB.close();
});

/** The name of the server function `url` calls, or null. */
/** The value a server function call sent under `key`, as serialized. */
function sentValue(node: unknown, key: string): unknown {
  if (!node || typeof node !== "object") return undefined;
  const props: unknown = Reflect.get(node, "p");
  if (props && typeof props === "object") {
    const keys: unknown = Reflect.get(props, "k");
    const values: unknown = Reflect.get(props, "v");
    if (Array.isArray(keys) && Array.isArray(values)) {
      const index = keys.indexOf(key);
      if (index >= 0) return values[index];
    }
  }
  for (const child of Object.values(node)) {
    const found = sentValue(child, key);
    if (found !== undefined) return found;
  }
  return undefined;
}
function serverFn(url: string) {
  const id = new URL(url).pathname.split("/_serverFn/")[1] ?? "";
  try {
    const name: unknown = Reflect.get(
      JSON.parse(Buffer.from(id, "base64url").toString()) as object,
      "export",
    );
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}
/**
 * Records the photos `page` reads. Photos show from the reply's bytes, so
 * the requests hold their URLs. The returned call gives the latest.
 */
function photoReads(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/photos/"))
      urls.push(request.url());
  });
  return async () => {
    await expect.poll(() => urls.length).toBeGreaterThan(0);
    return urls.at(-1) ?? "";
  };
}
/** Signs in as `email` on the open page and waits for its account to load. */
async function signInAs(page: Page, email: string) {
  await clerk.signIn({ page, emailAddress: email });
  await page.reload();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  const setup = page.getByRole("button", { name: "Set up my plan" });
  if (await setup.isVisible()) await setup.click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");
}
const weighIns = async (page: Page) =>
  z
    .object({ records: z.array(z.object({ data: z.unknown() })) })
    .parse(await (await accountExport(page)).json())
    .records.filter(
      (record) =>
        typeof record.data === "object" &&
        record.data !== null &&
        Reflect.get(record.data, "kind") === "weight",
    );

test("an account without access gets none of its saved settings in the page", async ({
  page,
}) => {
  await page.goto("/");
  await clerk.signIn({
    page,
    emailAddress: "fitness-denied+clerk_test@example.com",
  });
  const owner = await ownerId(page);
  // Settings the account saved while it had access.
  const goal = "Synthetic goal saved before access ended";
  await withTestDatabase(async (sql, t) => {
    await sql`INSERT INTO ${t.accounts}(owner_id) VALUES(${owner}) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO ${t.records}(owner_id,id,revision,data) VALUES(${owner},${settingsId},1,${sql.json({ ...defaultSettings("2026-01-05", "UTC"), goal })}) ON CONFLICT DO NOTHING`;
  });
  try {
    const html = await (await page.request.get("/")).text();
    expect(html).not.toContain(goal);
    await page.reload();
    await expect(
      page.getByText(
        "This account needs an invitation. Contact the app owner.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(await page.content()).not.toContain(goal);
  } finally {
    await removeAccounts([owner]);
  }
});

test("each account sees its own proposal after the accounts switch twice on one page", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[1] ?? "");
  await clerk.signOut({ page });
  await signInAs(page, syntheticEmails[0] ?? "");
  // A plan proposal waits for A only.
  const owner = await ownerId(page);
  const plan = storePlan({
    summary: "Upper and lower sessions.",
    schedule: ["strength", "rest", "rest", "rest", "strength", "rest", "rest"],
    routines: [
      { name: "Upper", exercises: [{ id: "bench", sets: 3, min: 8, max: 12 }] },
      { name: "Lower", exercises: [{ id: "squat", sets: 3, min: 8, max: 12 }] },
    ],
  });
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(plan)})`,
  );
  // A opens Food, so the week is read only after B signs in on this page.
  await page.goto("/food");
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Week", exact: true })
    .click();
  const week = page.getByRole("heading", { level: 1, name: "Week" });
  await expect(week).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.waitForTimeout(1000);
  await expect(page.locator("[data-slot=proposal-notice]")).toHaveCount(0);
  // A signs back in on the same page and sees the proposal waiting.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect(week).toBeVisible();
  await expect(page.locator("[data-slot=proposal-notice]")).toBeVisible();
});

test("Settings shows the photos as they are now after a change and a trip away", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const settings = page.getByRole("link", { name: "Settings", exact: true });
  await settings.click();
  // Photos are named by their content, so each one differs by a byte.
  for (const [index, name] of [
    "synthetic-equipment-1.png",
    "synthetic-equipment-2.png",
  ].entries()) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload equipment photo" }).click();
    await (
      await chooser
    ).setFiles({
      name,
      mimeType: "image/png",
      buffer: Buffer.concat([
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
          "base64",
        ),
        Buffer.from([index]),
      ]),
    });
    await expect(page.getByRole("img", { name, exact: true })).toBeVisible();
  }
  await page
    .getByRole("button", {
      name: "Remove photo synthetic-equipment-1.png",
      exact: true,
    })
    .click();
  await answer(page, "Remove");
  const removed = page.getByRole("img", {
    name: "synthetic-equipment-1.png",
    exact: true,
  });
  await expect(removed).toHaveCount(0);
  // Back on Settings, the removed photo never shows again.
  await page.evaluate(() => {
    const seen = { removed: false };
    Reflect.set(window, "__removed", seen);
    new MutationObserver(() => {
      if (document.querySelector('img[alt="synthetic-equipment-1.png"]'))
        seen.removed = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await settings.click();
  const kept = page.getByRole("img", {
    name: "synthetic-equipment-2.png",
    exact: true,
  });
  // Each photo loads as it nears the screen.
  await page
    .getByText("synthetic-equipment-2.png", { exact: true })
    .scrollIntoViewIfNeeded();
  await expect(kept).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => Reflect.get(window, "__removed"))).toEqual({
    removed: false,
  });
  await expect(removed).toHaveCount(0);
});

test("Settings opened signed out shows the account's photos once it signs in", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload equipment photo" }).click();
  await (
    await chooser
  ).setFiles({
    name: "synthetic-equipment-signed-in.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const photo = page.getByRole("img", {
    name: "synthetic-equipment-signed-in.png",
    exact: true,
  });
  await expect(photo).toBeVisible();
  await clerk.signOut({ page });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  // The account signs in on the page that loaded signed out.
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  // The photo loads as it nears the screen.
  await page
    .getByText("synthetic-equipment-signed-in.png", { exact: true })
    .scrollIntoViewIfNeeded();
  await expect(photo).toBeVisible();
  await expect(
    page.getByText("Equipment photos could not load.", { exact: true }),
  ).toHaveCount(0);
});

test("equipment photos that can't load offer another try", async ({ page }) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  // The account keeps one photo.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload equipment photo" }).click();
  await (
    await chooser
  ).setFiles({
    name: "synthetic-equipment-retry.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const photo = page.getByRole("img", {
    name: "synthetic-equipment-retry.png",
    exact: true,
  });
  await expect(photo).toBeVisible();
  // Its list can't load when Settings opens again.
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await page.route("**/_serverFn/**", (route) =>
    (serverFn(route.request().url()) ?? "").startsWith("listPhotos")
      ? route.abort()
      : route.continue(),
  );
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(
    page.getByText("Equipment photos could not load.", { exact: true }),
  ).toBeVisible();
  await expect(photo).toHaveCount(0);
  await page.unroute("**/_serverFn/**");
  await page
    .getByRole("button", { name: "Load photos again", exact: true })
    .click();
  // Trying again shows the photo once the list loads.
  await expect(photo).toBeVisible();
  await expect(
    page.getByText("Equipment photos could not load.", { exact: true }),
  ).toHaveCount(0);
});

test("a page loaded signed in reads the proposal again when the account signs back in", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  const week = page.getByRole("heading", { level: 1, name: "Week" });
  const notice = page.locator("[data-slot=proposal-notice]");
  await expect(week).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(notice).toHaveCount(0);
  // The page stays the same document through the sign-out and sign-in.
  await page.evaluate(() => Reflect.set(window, "__sameDocument", true));
  // The week reads the proposal again when it opens, here for this account,
  // which has no proposal yet.
  const isProposalRead = (url: string) => {
    const [, id = ""] = url.split("/_serverFn/");
    const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
    // The week reads a summary; earlier releases read the whole review.
    return (
      name.includes('"proposalNotice_createServerFn_handler"') ||
      name.includes('"planProposal_createServerFn_handler"')
    );
  };
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await navigation.getByRole("link", { name: "Food", exact: true }).click();
  const read = page.waitForResponse((response) =>
    isProposalRead(response.url()),
  );
  await navigation.getByRole("link", { name: "Week", exact: true }).click();
  const answer = await read;
  const earlier = {
    status: answer.status(),
    headers: answer.headers(),
    body: await answer.body(),
  };
  // A read of the proposal sent as the account signs out, just before the
  // sign-out takes effect, answers for this account too.
  let replaying = true;
  const replayed: Request[] = [];
  await page.route("**/_serverFn/**", async (route) => {
    if (!replaying || !isProposalRead(route.request().url()))
      return route.fallback();
    replayed.push(route.request());
    await route.fulfill(earlier);
  });
  await clerk.signOut({ page });
  await expect(page.locator("[data-slot=app-shell]")).toHaveCount(0);
  await Promise.all(replayed.map((request) => request.response()));
  const plan = storePlan({
    summary: "Upper and lower sessions.",
    schedule: ["strength", "rest", "rest", "rest", "strength", "rest", "rest"],
    routines: [
      { name: "Upper", exercises: [{ id: "bench", sets: 3, min: 8, max: 12 }] },
      { name: "Lower", exercises: [{ id: "squat", sets: 3, min: 8, max: 12 }] },
    ],
  });
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(plan)})`,
  );
  replaying = false;
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect(week).toBeVisible();
  await expect(notice).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "__sameDocument"))).toBe(
    true,
  );
});

/**
 * Signs the account out in another tab. Clerk tells this page, which stays
 * where it is and shows the signed-out page.
 */
async function signOutInAnotherTab(page: Page) {
  const other = await page.context().newPage();
  await setupClerkTestingToken({ page: other });
  await other.goto("/beta");
  await clerk.signOut({ page: other });
  await other.close();
  await expect(page.locator("[data-slot=app-shell]")).toHaveCount(0);
}

/** A plan proposal waiting for `owner`, with `summary`. */
async function proposeTo(owner: string, summary: string) {
  const plan = storePlan({
    summary,
    schedule: ["strength", "rest", "rest", "rest", "strength", "rest", "rest"],
    routines: [
      { name: "Upper", exercises: [{ id: "bench", sets: 3, min: 8, max: 12 }] },
      { name: "Lower", exercises: [{ id: "squat", sets: 3, min: 8, max: 12 }] },
    ],
  });
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(plan)})`,
  );
}

test("the week reads the proposal again for a sign-in after the page's first one ended before the week opened", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  // The page loads again, and its account read waits, so the week is still
  // opening when the account signs out in another tab.
  const held: Route[] = [];
  let holding = true;
  await page.route("**/_serverFn/**", async (route) => {
    const [, id = ""] = route.request().url().split("/_serverFn/");
    const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
    if (holding && name.includes('"load_createServerFn_handler"'))
      held.push(route);
    else await route.fallback();
  });
  await page.reload();
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await expect(page.locator("[data-slot=week-board]")).toHaveCount(0);
  await page.evaluate(() => Reflect.set(window, "__sameDocument", true));
  await signOutInAnotherTab(page);
  holding = false;
  await Promise.all(held.map((route) => route.abort()));
  // A proposal arrives, and the account signs in again on this page.
  await proposeTo(owner, "Upper and lower sessions.");
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect(page.locator("[data-slot=week-board]")).toBeVisible();
  await expect(page.locator("[data-slot=proposal-notice]")).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "__sameDocument"))).toBe(
    true,
  );
});

test("a proposal keeps the page's skeleton while it loads, and a read that fails offers another try", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  await proposeTo(owner, "Upper and lower sessions.");
  // The proposal's reply waits until the test lets it, then fails.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!(serverFn(route.request().url()) ?? "").startsWith("planProposal_"))
      return route.fallback();
    reads += 1;
    await released;
    await route.abort();
  });
  await page.goto("/proposal");
  await expect.poll(() => reads).toBeGreaterThan(0);
  // The account has loaded; the proposal hasn't.
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(page.locator("[data-skeleton]")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Back to week" })).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toContainText(
    "Plan proposals could not load. Check your connection and try again.",
  );
  await page.unroute("**/_serverFn/**");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByText("Upper and lower sessions.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the proposal opened from the iPhone app shows for its account and asks another account to switch", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  await proposeTo(owner, "Upper and lower sessions.");
  await page.goto(`/proposal?${new URLSearchParams({ owner })}`);
  await expect(page.getByText("Upper and lower sessions.")).toBeVisible();
  await page.goto("/proposal?owner=user_synthetic_other");
  await expect(
    page.getByRole("heading", { name: "Switch Fitness accounts" }),
  ).toBeVisible();
  await expect(page.getByText("Upper and lower sessions.")).toHaveCount(0);
});

test("the proposal review reads again for a sign-in after the page's first one", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  await proposeTo(owner, "Upper and lower sessions.");
  await page.goto("/proposal");
  const summary = page.locator("[data-slot=plan-summary]");
  await expect(summary).toContainText("Upper and lower sessions.");
  await page.evaluate(() => Reflect.set(window, "__sameDocument", true));
  await signOutInAnotherTab(page);
  // Another device replaces the proposal while this page is signed out.
  await withTestDatabase(
    (sql, t) =>
      sql`UPDATE ${t.proposals} SET status='replaced', decided_at=now() WHERE owner_id=${owner} AND status='pending'`,
  );
  await proposeTo(owner, "A shorter week.");
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect(summary).toContainText("A shorter week.");
  await expect(summary).not.toContainText("Upper and lower sessions.");
  expect(await page.evaluate(() => Reflect.get(window, "__sameDocument"))).toBe(
    true,
  );
});

test("an account signing in again after the page's first sign-in ended reads its records again", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  // A records change holds the account's load, so Settings shows its
  // skeleton while the header already works.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let locked = () => {};
  const holding = new Promise<void>((resolve) => (locked = resolve));
  const change = withTestDatabase(async (sql, t) => {
    await sql`LOCK TABLE ${t.records} IN ACCESS EXCLUSIVE MODE`;
    locked();
    await released;
  });
  await holding;
  let opening: Promise<unknown> = Promise.resolve();
  try {
    opening = page.goto("/settings");
    await expect(page.locator("[data-skeleton]")).toBeVisible();
    await page.waitForFunction(() =>
      Object.keys(
        document.querySelector("[data-slot=app-shell] > header") ?? {},
      ).some((key) => key.startsWith("__reactFiber$")),
    );
    // The account signs out before its records arrive.
    await signOutInAnotherTab(page);
  } finally {
    release();
    await change;
  }
  await opening;
  // Another device changes the goal, and the account signs in again here.
  await withTestDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{goal}', '"Changed on another device"'), updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`,
  );
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect(page.getByLabel("Goal", { exact: true })).toHaveValue(
    "Changed on another device",
  );
});

test("a page whose session changes before Clerk opens in it shows the new session's account and keeps what is typed there", async ({
  page,
}) => {
  const email = syntheticEmails[0] ?? "";
  await page.goto("/");
  await signInAs(page, email);
  const owner = await ownerId(page);
  // Clerk's script waits, so the page opens with the session the server
  // saw.
  let releaseClerk = () => {};
  const clerkHeld = new Promise<void>((resolve) => (releaseClerk = resolve));
  await page.route(/\/clerk\.browser\.js/, async (route) => {
    await clerkHeld;
    await route.fallback();
  });
  const opening = page.goto("/settings");
  const goal = page.getByLabel("Goal", { exact: true });
  try {
    await expect(page.locator("[data-skeleton]")).toBeVisible();
    // In another tab the account signs out and in again, a new session for
    // the same account, and another device changes the goal.
    const other = await page.context().newPage();
    await setupClerkTestingToken({ page: other });
    await other.goto("/beta");
    await clerk.signOut({ page: other });
    await withTestDatabase(
      (sql, t) =>
        sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{goal}', '"Changed in the new session"'), updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`,
    );
    await clerk.signIn({ page: other, emailAddress: email });
    await other.close();
    // Settings offers nothing to type in until Clerk confirms the session,
    // so a session change can't discard what was typed.
    await page.waitForTimeout(1000);
    await expect(page.locator("[data-skeleton]")).toBeVisible();
    await expect(goal).toHaveCount(0);
  } finally {
    releaseClerk();
  }
  await opening;
  // Clerk opens here with the new session and never shows this page signed
  // out. The page reads the account for that session.
  await expect(goal).toHaveValue("Changed in the new session");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // What is typed now stays while Clerk refreshes the session, and the
  // account's view stays the same one. Clerk here allows one session at a
  // time, and a loaded page passes through signed out to reach another
  // session, so the session token's refresh is the change it sees.
  await goal.fill("A goal not saved yet");
  await page.evaluate(() => {
    const shell = document.querySelector("[data-slot=app-shell]");
    if (shell) Reflect.set(shell, "__kept", true);
  });
  // Clerk issues the session a fresh token.
  const refreshed = await page.evaluate(async () => {
    const clerk: unknown = Reflect.get(window, "Clerk");
    const session: unknown =
      clerk && typeof clerk === "object" ? Reflect.get(clerk, "session") : null;
    const getToken: unknown =
      session && typeof session === "object"
        ? Reflect.get(session, "getToken")
        : null;
    if (typeof getToken !== "function") return "no getToken";
    const token: unknown = await getToken.call(session, { skipCache: true });
    return typeof token === "string" && token.length > 0 ? "refreshed" : "none";
  });
  expect(refreshed).toBe("refreshed");
  await page.waitForTimeout(1000);
  await expect(goal).toHaveValue("A goal not saved yet");
  expect(
    await page.evaluate(() => {
      const shell = document.querySelector("[data-slot=app-shell]");
      return shell ? Reflect.get(shell, "__kept") : false;
    }),
  ).toBe(true);
});

test("a page shows none of an account's data until Clerk in the browser confirms who is signed in", async ({
  page,
}) => {
  const [emailA = "", emailB = ""] = syntheticEmails;
  await page.goto("/");
  await signInAs(page, emailA);
  const owner = await ownerId(page);
  const secret = "A goal only account A holds";
  await withTestDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{goal}', to_jsonb(${secret}::text)), updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`,
  );
  // Notes whether A's goal ever shows on the page, as text or in a field.
  await page.addInitScript((text) => {
    const seen = { shown: false };
    Reflect.set(window, "__secret", seen);
    const check = () => {
      if (document.body?.innerText.includes(text)) seen.shown = true;
      for (const field of document.querySelectorAll("input, textarea"))
        if (
          (field instanceof HTMLInputElement ||
            field instanceof HTMLTextAreaElement) &&
          field.value.includes(text)
        )
          seen.shown = true;
    };
    new MutationObserver(() => queueMicrotask(check)).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    setInterval(check, 50);
  }, secret);
  // Clerk's script waits, so the page opens with the session the server
  // saw.
  let releaseClerk = () => {};
  const clerkHeld = new Promise<void>((resolve) => (releaseClerk = resolve));
  await page.route(/\/clerk\.browser\.js/, async (route) => {
    await clerkHeld;
    await route.fallback();
  });
  const opening = page.goto("/settings");
  try {
    await expect(page.locator("[data-skeleton]")).toBeVisible();
    // In another tab, A signs out and B signs in.
    const other = await page.context().newPage();
    await setupClerkTestingToken({ page: other });
    await other.goto("/beta");
    await clerk.signOut({ page: other });
    await clerk.signIn({ page: other, emailAddress: emailB });
    await other.close();
    // Still waiting on Clerk, the page shows only its skeleton.
    await page.waitForTimeout(1000);
    await expect(page.locator("[data-skeleton]")).toBeVisible();
    await expect(page.getByLabel("Goal", { exact: true })).toHaveCount(0);
  } finally {
    releaseClerk();
  }
  await opening;
  // Clerk opens with B, whose plan isn't set up yet.
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "__secret"))).toEqual({
    shown: false,
  });
});

test("the deletion page shows none of an account's deletion until Clerk in the browser confirms who is signed in", async ({
  page,
}) => {
  const [emailA = "", emailB = ""] = syntheticEmails;
  await page.goto("/");
  await signInAs(page, emailA);
  const owner = await ownerId(page);
  // A's deletion is under way.
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id) VALUES(${owner})`,
  );
  const deleted =
    "Your Fitness records were deleted. Fitness will retry deleting the rest of your account each day.";
  // A opens the deletion page from the week, once Clerk confirms A here.
  await page.goto("/");
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByRole("status")).toHaveText(deleted);
  // The server's page names neither the deletion nor the account it
  // belongs to.
  for (const path of ["/", "/delete-account"]) {
    const html = await (await page.request.get(path)).text();
    expect(html).not.toContain("were deleted");
    expect(html).not.toMatch(/pendingOwner|recovered/);
  }
  // Notes whether A's deletion ever shows on the page.
  await page.addInitScript(() => {
    const seen = { shown: false };
    Reflect.set(window, "__deletion", seen);
    const check = () => {
      if (document.body?.innerText.includes("were deleted")) seen.shown = true;
    };
    new MutationObserver(() => queueMicrotask(check)).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  let releaseClerk = () => {};
  const clerkHeld = new Promise<void>((resolve) => (releaseClerk = resolve));
  await page.route(/\/clerk\.browser\.js/, async (route) => {
    await clerkHeld;
    await route.fallback();
  });
  const opening = page.goto("/delete-account");
  try {
    await expect(page.getByText("Loading account…")).toBeVisible();
    // In another tab, A signs out and B signs in.
    const other = await page.context().newPage();
    await setupClerkTestingToken({ page: other });
    await other.goto("/beta");
    await clerk.signOut({ page: other });
    await clerk.signIn({ page: other, emailAddress: emailB });
    await other.close();
    await page.waitForTimeout(1000);
    await expect(page.getByText("Loading account…")).toBeVisible();
  } finally {
    releaseClerk();
  }
  await opening;
  // Clerk opens with B, whose account can be deleted.
  await expect(page.getByText("Signed in as")).toContainText(emailB);
  expect(await page.evaluate(() => Reflect.get(window, "__deletion"))).toEqual({
    shown: false,
  });
});

test("a deletion link from the iPhone shows its deletion signed out, and the server's page holds none of it", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  // The iPhone's deletion finished, with the receipt its link names.
  const state = "a1".repeat(24);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.deletionReceipts}(state_digest, owner_digest) VALUES(sha256(convert_to(${state}, 'UTF8')), sha256(convert_to(${owner}, 'UTF8')))`,
  );
  const link = `/delete-account?${new URLSearchParams({ owner, scheme: "build.bent.fitness", state })}`;
  const signedOut = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  try {
    const html = await (await signedOut.request.get(link)).text();
    expect(html).not.toContain("were deleted");
    expect(html).not.toMatch(/pendingOwner|recovered/);
    const handoff = await signedOut.newPage();
    await setupClerkTestingToken({ page: handoff });
    await handoff.goto(link);
    await expect(handoff.getByRole("status")).toHaveText(
      "Your Fitness account and stored data were deleted.",
    );
    await expect(
      handoff.getByRole("link", {
        name: "Return to bent Fitness and clear this iPhone",
      }),
    ).toHaveAttribute(
      "href",
      `build.bent.fitness://account-deleted?state=${state}`,
    );
  } finally {
    await signedOut.close();
  }
});

test("a deletion's result shows only to its own account, even when another signs in on the open page", async ({
  page,
}) => {
  const [emailA = "", emailB = ""] = syntheticEmails;
  await page.goto("/");
  await signInAs(page, emailA);
  const owner = await ownerId(page);
  const state = "b2".repeat(24);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.deletionReceipts}(state_digest, owner_digest) VALUES(sha256(convert_to(${state}, 'UTF8')), sha256(convert_to(${owner}, 'UTF8')))`,
  );
  const link = `/delete-account?${new URLSearchParams({ owner, scheme: "build.bent.fitness", state })}`;
  const deleted = "Your Fitness account and stored data were deleted.";
  await page.goto(link);
  await expect(page.getByRole("status")).toHaveText(deleted);
  // Signed out, the link's deletion still shows.
  await clerk.signOut({ page });
  const isReceiptRead = (url: string) =>
    (serverFn(url) ?? "").startsWith("deletionReceipt_");
  const signedOutRead = page.waitForRequest((request) =>
    isReceiptRead(request.url()),
  );
  await page.goto(link);
  await expect(page.getByRole("status")).toHaveText(deleted);
  const receiptRead = await signedOutRead;
  expect(await (await receiptRead.response())?.text()).toContain("complete");
  // B signs in on that open page and is asked to switch accounts instead.
  const answersForB: Promise<string>[] = [];
  page.on("response", (response) => {
    if (isReceiptRead(response.url())) answersForB.push(response.text());
  });
  await clerk.signIn({ page, emailAddress: emailB });
  await expect(
    page.getByRole("heading", { name: "Switch Fitness accounts" }),
  ).toBeVisible();
  await expect(page.getByText("were deleted")).toHaveCount(0);
  // Asked with the link while B is signed in, Fitness answers nothing of
  // A's deletion.
  const answerForB = await page.evaluate(
    async ({ url, headers }) => await (await fetch(url, { headers })).text(),
    {
      url: receiptRead.url(),
      headers: Object.fromEntries(
        Object.entries(receiptRead.headers()).filter(
          ([name]) => name !== "cookie",
        ),
      ),
    },
  );
  expect(answerForB).not.toContain("complete");

  // Opened again while Clerk loads, the page shows nothing of A's deletion.
  await page.addInitScript(() => {
    const seen = { shown: false };
    Reflect.set(window, "__deletion", seen);
    const check = () => {
      if (document.body?.innerText.includes("were deleted")) seen.shown = true;
    };
    new MutationObserver(() => queueMicrotask(check)).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  let releaseClerk = () => {};
  const clerkHeld = new Promise<void>((resolve) => (releaseClerk = resolve));
  await page.route(/\/clerk\.browser\.js/, async (route) => {
    await clerkHeld;
    await route.fallback();
  });
  const opening = page.goto(link);
  try {
    await expect(page.getByText("Loading account…")).toBeVisible();
    await page.waitForTimeout(1000);
  } finally {
    releaseClerk();
  }
  await opening;
  await expect(
    page.getByRole("heading", { name: "Switch Fitness accounts" }),
  ).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "__deletion"))).toEqual({
    shown: false,
  });
  // Nothing the page read while B was signed in held A's deletion.
  for (const answer of await Promise.all(answersForB))
    expect(answer).not.toContain("complete");
});

test("a deletion page signed out and back in shows no earlier answer while it checks the account again", async ({
  page,
}) => {
  const email = syntheticEmails[0] ?? "";
  await page.goto("/");
  await signInAs(page, email);
  const owner = await ownerId(page);
  await page.goto("/delete-account");
  await expect(page.getByLabel("Type DELETE to confirm")).toBeVisible();
  // A signs out on the open page, and A's deletion begins elsewhere.
  await clerk.signOut({
    page,
    signOutOptions: { redirectUrl: "/delete-account" },
  });
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id) VALUES(${owner})`,
  );
  // A signs back in while the deletion check waits.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_serverFn/**", async (route) => {
    if (
      (serverFn(route.request().url()) ?? "").startsWith(
        "pendingDeletionOwner_",
      )
    )
      await released;
    await route.fallback();
  });
  await clerk.signIn({ page, emailAddress: email });
  try {
    await expect(page.getByText("Checking your account…")).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByLabel("Type DELETE to confirm")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole("status")).toHaveText(
    "Your Fitness records were deleted. Fitness will retry deleting the rest of your account each day.",
  );
  await expect(page.getByLabel("Type DELETE to confirm")).toHaveCount(0);
});

test("records requests from a page showing one account learn nothing of another account's deletion", async ({
  page,
}) => {
  const [emailA = "", emailB = ""] = syntheticEmails;
  await page.goto("/");
  await signInAs(page, emailA);
  const first = await ownerId(page);
  // A's page loads its records and saves a weigh-in.
  const loaded = page.waitForRequest((request) =>
    (serverFn(request.url()) ?? "").startsWith("load_"),
  );
  await page.reload();
  const load = await loaded;
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await openBodyweight(page);
  const saved = page.waitForRequest((request) =>
    (serverFn(request.url()) ?? "").startsWith("save_"),
  );
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  const save = await saved;
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");

  // B signs in, and B's deletion is under way.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: emailB });
  const later = await ownerId(page);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id) VALUES(${later})`,
  );
  const replay = (request: Request) =>
    page.evaluate(
      async ({ url, method, headers, body }) =>
        await (await fetch(url, { method, headers, body })).text(),
      {
        url: request.url(),
        method: request.method(),
        headers: Object.fromEntries(
          Object.entries(request.headers()).filter(
            ([name]) => name !== "cookie" && name !== "content-length",
          ),
        ),
        body: request.postData() ?? undefined,
      },
    );
  // A's records load and save name A's page, so Fitness refuses each for
  // B before it runs. Neither answer mentions B's deletion or redirects.
  for (const request of [load, save]) {
    const answer = await replay(request);
    expect(answer).toContain("signed in as a different account");
    expect(answer).not.toContain("delete-account");
    expect(answer).not.toContain("deleting");
    expect(answer).not.toContain("deletion is under way");
    expect(answer).not.toContain(first);
  }
  // B's own page opens B's deletion.
  await page.goto("/");
  await expect(page).toHaveURL(/\/delete-account$/);

  // A deletion that starts while A's page is open opens A's deletion page
  // at A's next save.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: emailA });
  await page.goto("/");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await openBodyweight(page);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id) VALUES(${first})`,
  );
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-06");
  await page.getByLabel("Weight · kg", { exact: true }).fill("71");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page).toHaveURL(/\/delete-account$/);
});

test("a deletion check from a page showing no account yet learns nothing of another account's deletion", async ({
  page,
}) => {
  const [emailA = "", emailB = ""] = syntheticEmails;
  await page.goto("/");
  await signInAs(page, emailA);
  const first = await ownerId(page);
  // A opens an assistant handoff for another account. The handoff page shows
  // no account, and its deletion check asks about A.
  const checked = page.waitForRequest((request) =>
    (serverFn(request.url()) ?? "").startsWith("pendingDeletionOwner_"),
  );
  await page.goto("/setup-assistant?owner=user_synthetic_other");
  const check = await checked;
  const payload: unknown = JSON.parse(
    new URL(check.url()).searchParams.get("payload") ?? "null",
  );
  expect(Reflect.get(Object(sentValue(payload, "owner")), "s")).toBe(first);
  expect(
    Reflect.get(Object(sentValue(payload, "pageAccount")), "s"),
  ).not.toEqual(expect.stringContaining("user_"));

  // B signs in, and B's deletion is under way.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: emailB });
  const later = await ownerId(page);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id) VALUES(${later})`,
  );
  // The check, sent again with B's session, answers about A only: it
  // succeeds and names no account.
  const answer = await page.evaluate(
    async ({ url, headers }) => {
      const reply = await fetch(url, { headers });
      return { ok: reply.ok, text: await reply.text() };
    },
    {
      url: check.url(),
      headers: Object.fromEntries(
        Object.entries(check.headers()).filter(([name]) => name !== "cookie"),
      ),
    },
  );
  expect(answer.ok).toBe(true);
  expect(answer.text).not.toContain(later);
  expect(answer.text).not.toContain("user_");
  // B's own page still opens B's deletion.
  await page.goto("/");
  await expect(page).toHaveURL(/\/delete-account$/);
});

test("a deletion check that fails offers another try, not a sign-in or the deletion form", async ({
  page,
  browser,
}) => {
  const email = syntheticEmails[0] ?? "";
  await page.goto("/");
  await signInAs(page, email);
  const owner = await ownerId(page);
  const state = "c3".repeat(24);
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.deletionReceipts}(state_digest, owner_digest) VALUES(sha256(convert_to(${state}, 'UTF8')), sha256(convert_to(${owner}, 'UTF8')))`,
  );
  // The deletion checks fail until the test lets them through.
  let failing = true;
  const failChecks = async (route: Route) => {
    const name = serverFn(route.request().url()) ?? "";
    if (
      failing &&
      (name.startsWith("pendingDeletionOwner_") ||
        name.startsWith("deletionReceipt_"))
    )
      return route.abort();
    return route.fallback();
  };
  await page.route("**/_serverFn/**", failChecks);
  await page.goto("/delete-account");
  await expect(page.getByRole("alert")).toHaveText(
    "Fitness couldn't check your account. Check your connection and try again.",
  );
  await expect(page.getByText("Signed in as")).toHaveCount(0);
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Signed in as")).toContainText(email);

  // Signed out, the iPhone's link offers another try, then shows its
  // deletion.
  failing = true;
  const link = `/delete-account?${new URLSearchParams({ owner, scheme: "build.bent.fitness", state })}`;
  const signedOut = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  try {
    const handoff = await signedOut.newPage();
    await setupClerkTestingToken({ page: handoff });
    await handoff.route("**/_serverFn/**", failChecks);
    await handoff.goto(link);
    await expect(handoff.getByRole("alert")).toHaveText(
      "Fitness couldn't check this deletion. Check your connection and try again.",
    );
    await expect(handoff.getByRole("button", { name: "Sign in" })).toHaveCount(
      0,
    );
    failing = false;
    await handoff.getByRole("button", { name: "Try again" }).click();
    await expect(handoff.getByRole("status")).toHaveText(
      "Your Fitness account and stored data were deleted.",
    );
  } finally {
    await signedOut.close();
  }
});

test("unsaved Settings changes stay while the app refreshes after a sign-in", async ({
  page,
}) => {
  const email = syntheticEmails[0] ?? "";
  await page.goto("/");
  await signInAs(page, email);
  await page.goto("/settings");
  const goal = page.getByLabel("Goal", { exact: true });
  await expect(goal).toBeVisible();
  await signOutInAnotherTab(page);
  // Checks of whether Fitness is ready wait from here, then fail.
  const held: Route[] = [];
  await page.route("**/_serverFn/**", async (route) => {
    const [, id = ""] = route.request().url().split("/_serverFn/");
    const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
    if (name.includes('"readiness_createServerFn_handler"')) held.push(route);
    else await route.fallback();
  });
  await clerk.signIn({ page, emailAddress: email });
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await goal.fill("A goal not saved yet");
  await Promise.all(held.map((route) => route.abort()));
  await page.waitForTimeout(1000);
  await expect(goal).toHaveValue("A goal not saved yet");
  await page.unroute("**/_serverFn/**");
});

test("a page one account loaded shows none of its photos once another signs in on the same page", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[1] ?? "");
  await clerk.signOut({ page });
  await signInAs(page, syntheticEmails[0] ?? "");
  const settings = page.getByRole("link", { name: "Settings", exact: true });
  await settings.click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload equipment photo" }).click();
  await (
    await chooser
  ).setFiles({
    name: "synthetic-equipment-a.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const photo = page.getByRole("img", {
    name: "synthetic-equipment-a.png",
    exact: true,
  });
  await expect(photo).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  // The router keeps Settings as A loaded it. B signs in on the same page
  // and opens it.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await page.evaluate(() => {
    const seen = { other: false };
    Reflect.set(window, "__otherPhoto", seen);
    new MutationObserver(() => {
      if (document.querySelector('img[alt="synthetic-equipment-a.png"]'))
        seen.other = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await settings.click();
  await expect(
    page.getByRole("heading", { name: "Private equipment photos" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.waitForTimeout(1000);
  expect(
    await page.evaluate(() => Reflect.get(window, "__otherPhoto")),
  ).toEqual({ other: false });
  await expect(photo).toHaveCount(0);
});

test("changes one account queued aren't sent once another signs in, and send when it signs back in", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await openBodyweight(page);
  // The first save is slow: it goes out only when the test lets it.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const name = serverFn(route.request().url()) ?? "";
    if (!name.startsWith("save_") || held > 0) return route.continue();
    held += 1;
    await released;
    await route.continue().catch(() => undefined);
  });
  const weighIn = async (date: string, kg: string) => {
    await page.getByLabel("Date (weigh-in)", { exact: true }).fill(date);
    await page.getByLabel("Weight · kg", { exact: true }).fill(kg);
    await page.getByRole("button", { name: "Save weigh-in" }).click();
  };
  await weighIn("2026-01-05", "70");
  await expect.poll(() => held).toBe(1);
  // The form is ready for the next weigh-in.
  await expect(page.getByLabel("Weight · kg", { exact: true })).toHaveValue("");
  // A second weigh-in waits behind that save.
  await weighIn("2026-01-06", "71");
  const pending = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("fitness:pending:v2:"))
        .sort(),
    );
  await expect.poll(pending).toHaveLength(2);
  const queued = await pending();
  // Account A signs out and B signs in before that save goes out.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  release();
  // B's session receives nothing of A's, and A's changes stay queued.
  await page.waitForTimeout(2000);
  expect(await weighIns(page)).toEqual([]);
  expect(await pending()).toEqual(queued);
  await page.unroute("**/_serverFn/**");

  // A signs back in on the same page, and the changes send.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect.poll(pending).toEqual([]);
  await expect
    .poll(async () => JSON.stringify(await weighIns(page)))
    .toContain('"date":"2026-01-06","kg":71');
  expect(JSON.stringify(await weighIns(page))).toContain(
    '"date":"2026-01-05","kg":70',
  );
});

test("a photo chosen in one account is never saved to another that signs in during the upload", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const upload = page.getByRole("button", { name: "Upload equipment photo" });
  const choose = async (name: string, base64: string) => {
    const chooser = page.waitForEvent("filechooser");
    await upload.click();
    await (
      await chooser
    ).setFiles({
      name,
      mimeType: "image/png",
      buffer: Buffer.from(base64, "base64"),
    });
  };
  const isUpload = (request: Request) =>
    (serverFn(request.url()) ?? "").startsWith("uploadPhoto_");
  const isRemoval = (request: Request) =>
    (serverFn(request.url()) ?? "").startsWith("deletePhoto_");
  // A's own upload and removal go through.
  const sent = page.waitForRequest(isUpload);
  await choose(
    "synthetic-first.png",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
  );
  const first = await sent;
  const firstPhoto = page.getByRole("img", { name: "synthetic-first.png" });
  await expect(firstPhoto).toBeVisible();
  const removal = page.waitForRequest(isRemoval);
  await page
    .getByRole("button", { name: "Remove photo synthetic-first.png" })
    .click();
  await answer(page, "Remove");
  const removed = await removal;
  await expect(firstPhoto).toBeHidden();

  // The next photo's reading waits until the test lets it.
  await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    Reflect.set(window, "__releaseDigest", release);
    crypto.subtle.digest = async (
      algorithm: AlgorithmIdentifier,
      data: BufferSource,
    ) => {
      Reflect.set(window, "__digestHeld", true);
      await released;
      const result = await digest(algorithm, data);
      // Set once the upload has run on from the digest to its request.
      setTimeout(() => Reflect.set(window, "__digestDone", true));
      return result;
    };
    // The page records each request it starts, as it starts it.
    const sent: string[] = [];
    Reflect.set(window, "__sent", sent);
    const send = window.fetch.bind(window);
    Reflect.set(
      window,
      "fetch",
      (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(
          typeof input === "string"
            ? input
            : "url" in input
              ? input.url
              : input.href,
        );
        return send(input, init);
      },
    );
  });
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (isUpload(request)) uploads.push(request.url());
  });
  await choose(
    "synthetic-second.png",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg==",
  );
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "__digestHeld")))
    .toBe(true);

  // A signs out and B signs in on the same page before the upload sends.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  await page.evaluate(() => {
    const release: unknown = Reflect.get(window, "__releaseDigest");
    if (typeof release === "function") release();
  });
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "__digestDone")))
    .toBe(true);
  const started = z
    .array(z.string())
    .parse(await page.evaluate(() => Reflect.get(window, "__sent")));
  expect(
    started.filter((url) =>
      (serverFn(new URL(url, page.url()).href) ?? "").startsWith(
        "uploadPhoto_",
      ),
    ),
  ).toEqual([]);
  expect(uploads).toEqual([]);

  // An upload or removal made in A's account is refused while B is signed in.
  const replay = (request: Request) =>
    page.evaluate(
      async ({ url, headers, body }) => {
        const response = await fetch(url, { method: "POST", headers, body });
        return await response.text();
      },
      {
        url: request.url(),
        headers: Object.fromEntries(
          Object.entries(request.headers()).filter(
            ([name]) => name !== "cookie" && name !== "content-length",
          ),
        ),
        body: request.postData() ?? "",
      },
    );
  for (const request of [first, removed]) {
    const text = await replay(request);
    // The request names the account its page showed, so the account guard
    // refuses it before it runs.
    expect(text).toBe(
      "You're signed in as a different account in another tab. Reload to continue.",
    );
  }
  const exported = z
    .object({ photos: z.array(z.unknown()) })
    .parse(await (await accountExport(page)).json());
  expect(exported.photos).toEqual([]);
});

test("a page left open in one account shows none of the photos of another that signs in", async ({
  page,
}) => {
  const lastPhotoRead = photoReads(page);
  // The first account opens Settings, reads its photos and uploads one.
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const first = await ownerId(page);
  const listed = page.waitForRequest((request) =>
    (serverFn(request.url()) ?? "").startsWith("listPhotos_"),
  );
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const list = await listed;
  const uploaded = page.waitForRequest((request) =>
    (serverFn(request.url()) ?? "").startsWith("uploadPhoto_"),
  );
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload equipment photo" }).click();
  await (
    await chooser
  ).setFiles({
    name: "synthetic-first-account.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const upload = await uploaded;
  const photo = page.getByRole("img", { name: "synthetic-first-account.png" });
  await expect(photo).toBeVisible();
  const id = new URL(await lastPhotoRead()).pathname.split("/").at(-1);

  // Another account signs in and saves its own photo under the same ID.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  const later = await ownerId(page);
  const replay = (request: Request, body?: string) =>
    page.evaluate(
      async ({ url, method, headers, body }) =>
        await (await fetch(url, { method, headers, body })).text(),
      {
        url: request.url(),
        method: request.method(),
        headers: Object.fromEntries(
          Object.entries(request.headers()).filter(
            ([name]) => name !== "cookie" && name !== "content-length",
          ),
        ),
        body,
      },
    );
  const saved = await replay(
    upload,
    (upload.postData() ?? "")
      .replaceAll(first, later)
      .replaceAll("synthetic-first-account.png", "synthetic-other-account.png"),
  );
  expect(saved).not.toContain('"$TSR/Error"');

  // The first account's page asks again for its photos and its photo.
  const again = await replay(list);
  // The request names the account its page showed, so the account guard
  // refuses it before it runs.
  expect(again).toBe(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  const shown = (owner?: string) =>
    page.evaluate(
      async (url) => (await fetch(url)).status,
      `/api/photos/${id}${owner === undefined ? "" : `?owner=${owner}`}`,
    );
  expect(await shown(first)).toBe(409);
  expect(await shown()).toBe(409);
  expect(await shown(later)).toBe(200);
});

/**
 * Keeps `page` showing the account it shows while another tab changes who
 * is signed in. Clerk in `page` would learn of the change, or write the
 * page's session back to the cookie, when it next checks. The page stops
 * reaching Clerk and writing cookies.
 */
async function keepShowing(page: Page) {
  await page.route(/\/v1\/client/, (route) => route.abort());
  await page.evaluate(() => {
    const cookie = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie",
    );
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => String(cookie?.get?.call(document) ?? ""),
      set: () => undefined,
    });
  });
}
/** Signs out from another tab, while `page` keeps showing its account. */
async function signOutFromAnotherTab(page: Page) {
  await keepShowing(page);
  const other = await page.context().newPage();
  await setupClerkTestingToken({ page: other });
  await other.goto("/beta");
  await clerk.signOut({ page: other });
  await other.close();
}
/**
 * Signs in B, or the account `email` names, from another tab while `page`
 * still shows A, and returns that account.
 */
async function signInFromAnotherTab(
  page: Page,
  email = syntheticEmails[1] ?? "",
) {
  await keepShowing(page);
  const other = await page.context().newPage();
  await setupClerkTestingToken({ page: other });
  await other.goto("/beta");
  await clerk.signOut({ page: other });
  await clerk.signIn({ page: other, emailAddress: email });
  const owner = await ownerId(other);
  await other.close();
  return owner;
}

/** A's record revisions summed, which any write by A raises. */
const writesBy = (owner: string) =>
  withTestDatabase(async (sql, t) => {
    const [row] = await sql`SELECT coalesce(sum(revision),0)::int AS n
      FROM ${t.records} WHERE owner_id=${owner}`;
    return z.object({ n: z.number() }).parse(row).n;
  });
test("a page left on one account locks once another signs in from another tab, and shows, sends and downloads none of it", async ({
  page,
}) => {
  // This page hears about the other tab's sign-in only when Clerk next
  // checks, so it still shows A while B is signed in.
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  const photoReads: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/photos/"))
      photoReads.push(request.url());
  });
  const goal = "Synthetic goal only A has";
  const photoName = "synthetic-guarded.png";
  let uploaded = false;
  /** A's Settings, saved with a goal and a photo only A has. */
  async function openAsA(height = 900) {
    await page.setViewportSize({
      width: page.viewportSize()?.width ?? 1280,
      height,
    });
    await page.goto("/");
    await signInAs(page, syntheticEmails[0] ?? "");
    // Settings opens at the top, not where an earlier step left it.
    await page.evaluate(() => sessionStorage.clear());
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    const goalField = page.getByLabel("Goal", { exact: true });
    if ((await goalField.inputValue()) !== goal) {
      await goalField.fill(goal);
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(page.getByRole("status").first()).toHaveText("Saved");
    }
    if (uploaded)
      await expect(page.getByText(photoName, { exact: true })).toBeVisible();
    else {
      const chooser = page.waitForEvent("filechooser");
      await page
        .getByRole("button", { name: "Upload equipment photo" })
        .click();
      await (
        await chooser
      ).setFiles({
        name: photoName,
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
      await expect(page.getByText(photoName, { exact: true })).toBeVisible();
      uploaded = true;
    }
    return ownerId(page);
  }
  const switchToB = () => signInFromAnotherTab(page);
  const locked = page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  /** The page is locked and holds none of A's data. */
  async function expectLocked() {
    await expect(locked).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain(goal);
    expect(html).not.toContain(photoName);
    expect(html).not.toContain("blob:");
    expect(downloads).toEqual([]);
  }

  const triggers: [string, () => Promise<void>][] = [
    [
      // The app's route loads and Settings' photo list.
      "opening Settings",
      async () => {
        await page.getByRole("link", { name: "Week", exact: true }).click();
        await switchToB();
        await page.getByRole("link", { name: "Settings", exact: true }).click();
      },
    ],
    [
      "a photo coming into view",
      async () => {
        const read = photoReads.length;
        await switchToB();
        await page
          .getByText(photoName, { exact: true })
          .scrollIntoViewIfNeeded();
        await expect.poll(() => photoReads.length).toBeGreaterThan(read);
      },
    ],
    [
      "an export",
      async () => {
        await switchToB();
        await page
          .getByRole("button", { name: "Export account data and photos" })
          .click();
      },
    ],
    [
      "a save",
      async () => {
        await switchToB();
        await page.getByLabel("Goal", { exact: true }).fill("Synthetic goal B");
        await page
          .getByRole("button", { name: "Save settings", exact: true })
          .click();
      },
    ],
  ];
  for (const [name, trigger] of triggers) {
    await test.step(name, async () => {
      const photo = name === "a photo coming into view";
      const owner = await openAsA(photo ? 400 : 900);
      if (photo) {
        // A fresh page opens Settings at the top, with the photo out of
        // view, so only scrolling to it loads it.
        await page.goto("/settings");
        await expect(page.getByRole("status").first()).toHaveText("Saved");
        await expect(page.getByText(photoName, { exact: true })).toHaveCount(1);
        const reads = photoReads.length;
        await page.waitForTimeout(1000);
        expect(photoReads.length).toBe(reads);
        await expect(page.locator("[data-slot=account-photo] img")).toHaveCount(
          0,
        );
      }
      await expect(locked).toHaveCount(0);
      const writes = await writesBy(owner);
      await trigger();
      await expectLocked();
      // A reply that arrives later finds the page locked, and sends nothing.
      await page.waitForTimeout(1000);
      await expectLocked();
      expect(await writesBy(owner)).toBe(writes);
      await page.unroute(/\/v1\/client/);
      await page.reload();
      await clerk.signOut({ page });
    });
  }
});

test("an export started in one account never downloads after another signs in", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  // A's export reply waits until the test lets it.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let held: Request | undefined;
  let heldReply: { status: number; photos: unknown } | undefined;
  let settled = false;
  await page.route("**/api/export", async (route) => {
    if (held) return route.continue();
    held = route.request();
    const response = await route.fetch();
    const body = await response.text();
    heldReply = {
      status: response.status(),
      photos: z.object({ photos: z.array(z.unknown()) }).parse(JSON.parse(body))
        .photos,
    };
    await released;
    await route.fulfill({ response, body }).catch(() => undefined);
    settled = true;
  });
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  await page
    .getByRole("button", { name: "Export account data and photos" })
    .click();
  await expect.poll(() => held).toBeDefined();
  const madeIn = held?.headers()["x-fitness-made-in"] ?? "";
  expect(madeIn).toMatch(/^user_/);
  // The held reply is A's complete export.
  await expect.poll(() => heldReply).toEqual({ status: 200, photos: [] });

  // A signs out and B signs in on the same page before the export arrives.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  release();
  await expect.poll(() => settled).toBe(true);

  // An export naming A is refused while B is signed in, and a page from an
  // earlier release, which names no account, is asked to reload.
  const replay = (headers: Record<string, string>) =>
    page.evaluate(async (headers) => {
      const response = await fetch("/api/export", { headers });
      return { status: response.status, text: await response.text() };
    }, headers);
  expect(await replay({ "X-Fitness-Made-In": madeIn })).toEqual({
    status: 409,
    text: "This export was started in another account, so nothing was downloaded. Sign in to that account and try again.",
  });
  expect(await replay({})).toEqual({
    status: 409,
    text: "Reload this page, then export your data again.",
  });
  // A's held reply, settled before that request, saved no file either.
  expect(downloads).toEqual([]);
});

test("a save Fitness kept while the account switched, and one queued behind it, both settle once it returns", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await openBodyweight(page);
  // Fitness keeps the first weigh-in; its reply waits until the test lets it.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  let responseStatus: number | undefined;
  await page.route("**/_serverFn/**", async (route) => {
    const name = serverFn(route.request().url()) ?? "";
    if (!name.startsWith("save_") || held) return route.continue();
    held = true;
    const response = await route.fetch();
    const body = await response.text();
    responseStatus = response.status();
    await released;
    await route.fulfill({ response, body }).catch(() => undefined);
  });
  const weighIn = async (date: string, kg: string) => {
    await page.getByLabel("Date (weigh-in)", { exact: true }).fill(date);
    await page.getByLabel("Weight · kg", { exact: true }).fill(kg);
    await page.getByRole("button", { name: "Save weigh-in" }).click();
  };
  await weighIn("2026-01-05", "70");
  await expect.poll(() => responseStatus).toBe(200);
  expect(await weighIns(page)).toContainEqual({
    data: { kind: "weight", date: "2026-01-05", kg: 70 },
  });
  await expect(page.getByLabel("Weight · kg", { exact: true })).toHaveValue("");
  await weighIn("2026-01-06", "71");
  const pending = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("fitness:pending:v2:"))
        .sort(),
    );
  await expect.poll(pending).toHaveLength(2);
  const queued = await pending();
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[1] ?? "" });
  await expect(
    page.getByRole("button", { name: "Set up my plan" }),
  ).toBeVisible();
  release();
  // Both of A's changes stay in the browser, the kept one too.
  await page.waitForTimeout(2000);
  expect(await weighIns(page)).toEqual([]);
  expect(await pending()).toEqual(queued);
  await page.unroute("**/_serverFn/**");

  // Back in A, the kept change settles as Fitness has it and the other
  // saves, each once, on the same page.
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: syntheticEmails[0] ?? "" });
  await expect.poll(pending).toEqual([]);
  await expect.poll(async () => (await weighIns(page)).length).toBe(2);
  const saved = JSON.stringify(await weighIns(page));
  expect(saved).toContain('"date":"2026-01-05","kg":70');
  expect(saved).toContain('"date":"2026-01-06","kg":71');
});

const keyed = z.looseObject({
  k: z.array(z.unknown()),
  v: z.array(z.unknown()),
});
/** A serialized server function payload without the fields named in `drop`. */
function withoutFields(node: unknown, drop: string[]): unknown {
  if (Array.isArray(node)) return node.map((item) => withoutFields(item, drop));
  if (typeof node !== "object" || node === null) return node;
  const copy = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      withoutFields(value, drop),
    ]),
  );
  const fields = keyed.safeParse(copy.p);
  if (fields.success) {
    const keep = fields.data.k.flatMap((key, index) =>
      typeof key === "string" && drop.includes(key) ? [] : [index],
    );
    copy.p = {
      ...fields.data,
      k: keep.map((index) => fields.data.k[index]),
      v: keep.map((index) => fields.data.v[index]),
    };
  }
  return copy;
}
/**
 * A request as a page from an earlier release sends it: without the
 * account guard's context, which names the page's account, and without the
 * other fields named.
 */
function earlierRelease(request: Request, drop: string[] = []) {
  const fields = ["context", ...drop];
  const url = new URL(request.url());
  const payload = url.searchParams.get("payload");
  if (payload !== null)
    url.searchParams.set(
      "payload",
      JSON.stringify(withoutFields(JSON.parse(payload), fields)),
    );
  const body = request.postData();
  return {
    url: url.toString(),
    method: request.method(),
    headers: Object.fromEntries(
      Object.entries(request.headers()).filter(
        ([name]) => name !== "cookie" && name !== "content-length",
      ),
    ),
    body:
      body === null
        ? undefined
        : JSON.stringify(withoutFields(JSON.parse(body), fields)),
  };
}
/** Whether `request` calls the server function named `name`. */
const calls = (request: Request, name: string) => {
  const id = new URL(request.url()).pathname.split("/_serverFn/")[1];
  return (
    id !== undefined &&
    Buffer.from(id, "base64url").toString().includes(`"${name}_`)
  );
};
const proposalStatus = (id: string) =>
  withTestDatabase(async (sql, t) => {
    const [row] = await sql`SELECT status FROM ${t.proposals} WHERE id=${id}`;
    return z.object({ status: z.string() }).parse(row).status;
  });
const proposeFor = (owner: string, summary: string) =>
  withTestDatabase(async (sql, t) => {
    const id = crypto.randomUUID();
    await sql`INSERT INTO ${t.accounts}(owner_id) VALUES(${owner}) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${id},${sql.json(
      storePlan({
        summary,
        schedule: [
          "strength",
          "rest",
          "rest",
          "strength",
          "rest",
          "rest",
          "rest",
        ],
        routines: [
          {
            name: "Upper",
            exercises: [{ id: "bench", sets: 3, min: 8, max: 12 }],
          },
          {
            name: "Lower",
            exercises: [{ id: "squat", sets: 3, min: 8, max: 12 }],
          },
        ],
      }),
    )})`;
    return id;
  });

test("a page from an earlier release loads, reads, decides and saves nothing for another account that signs in", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const ownerA = await ownerId(page);

  // A's page reads and dismisses A's proposal, and saves a weigh-in: the
  // requests are kept, to send again as an earlier release would.
  const proposalA = await proposeFor(ownerA, "Synthetic proposal only A has");
  const read = page.waitForRequest((request) => calls(request, "planProposal"));
  await page.goto("/proposal");
  const readA = await read;
  await expect(page.getByText("Synthetic proposal only A has")).toBeVisible();
  const decision = page.waitForRequest((request) =>
    calls(request, "decidePlanProposal"),
  );
  await page.getByRole("button", { name: "Dismiss" }).click();
  const decideA = await decision;
  await expect.poll(() => proposalStatus(proposalA)).toBe("dismissed");
  const loading = page.waitForRequest((request) => calls(request, "load"));
  await page.goto("/");
  const loadA = await loading;
  await expect(page.getByRole("status").first()).toHaveText("Saved");
  await openBodyweight(page);
  await page.getByLabel("Choose date").fill("2026-01-07");
  await expect(page).toHaveURL(/date=2026-01-07/);
  await page.getByLabel("Weight · kg", { exact: true }).fill("71");
  const saving = page.waitForRequest((request) => calls(request, "save"));
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  const saveA = await saving;
  await expect(page.getByRole("status").first()).toHaveText("Saved");

  // B signs in from another tab, and has a proposal of its own.
  const ownerB = await signInFromAnotherTab(page);
  expect(ownerB).not.toBe(ownerA);
  const proposalB = await proposeFor(ownerB, "Synthetic proposal only B has");
  const writes = await writesBy(ownerB);
  const send = (request: ReturnType<typeof earlierRelease>) =>
    page.evaluate(
      async ({ url, method, headers, body }) =>
        await (await fetch(url, { method, headers, body })).text(),
      request,
    );
  const reload = "Fitness has been updated. Reload this page to keep syncing.";

  // Each check reports on its own.
  // The earlier page reads no proposal of B's.
  const readB = await send(earlierRelease(readA));
  expect.soft(readB).not.toContain("Synthetic proposal only B has");
  expect.soft(readB).toContain(reload);
  // It decides nothing on B's proposal.
  const decided = earlierRelease(decideA);
  const decideB = await send({
    ...decided,
    body: decided.body?.replaceAll(proposalA, proposalB),
  });
  expect.soft(decideB).toContain(reload);
  expect.soft(await proposalStatus(proposalB)).toBe("pending");
  // Its save, which names no account, writes nothing to B.
  const savedB = await send(earlierRelease(saveA, ["owner"]));
  expect.soft(savedB).toContain(reload);
  expect.soft(await writesBy(ownerB)).toBe(writes);
  // It loads none of B's records.
  const loadedB = await send(earlierRelease(loadA));
  expect.soft(loadedB).toContain(reload);
  expect.soft(loadedB).not.toContain(ownerB);

  // Nor does it learn that B's account is being deleted: the page is
  // refused before Fitness looks.
  await withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.pendingDeletions}(owner_id,retry_at) VALUES(${ownerB},now() + interval '1 day')`,
  );
  try {
    for (const replay of [
      earlierRelease(loadA),
      earlierRelease(saveA, ["owner"]),
      earlierRelease(saveA),
    ]) {
      const answer = await send(replay);
      expect.soft(answer).not.toContain("delete-account");
      expect.soft(answer).not.toContain(ownerB);
    }
  } finally {
    await withTestDatabase(
      (sql, t) =>
        sql`DELETE FROM ${t.pendingDeletions} WHERE owner_id=${ownerB}`,
    );
  }
  expect.soft(await writesBy(ownerB)).toBe(writes);
  await page.unroute(/\/v1\/client/);
});

/**
 * Stands in for a browser's WebMCP API on `page`. The returned call runs
 * the assistant tool named `name`, and returns its reply as text.
 */
async function assistantTools(page: Page) {
  await page.addInitScript(() => {
    const tools = new Map<string, { execute: (input: unknown) => unknown }>();
    Reflect.set(window, "testTools", tools);
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        registerTool: async (
          tool: { name: string; execute: (input: unknown) => unknown },
          options?: { signal?: AbortSignal },
        ) => {
          tools.set(tool.name, tool);
          options?.signal?.addEventListener("abort", () => {
            if (tools.get(tool.name) === tool) tools.delete(tool.name);
          });
        },
        unregisterTool: async (name: string) => void tools.delete(name),
      },
    });
  });
  return (name: string, input: object) =>
    page.evaluate(
      async ([base, value]) => {
        const tools: unknown = Reflect.get(window, "testTools");
        if (!(tools instanceof Map)) return "no tools";
        const tool: unknown = [...tools.entries()].find(([key]) =>
          String(key).startsWith(`${base}_`),
        )?.[1];
        const execute: unknown =
          tool && typeof tool === "object"
            ? Reflect.get(tool, "execute")
            : null;
        if (typeof execute !== "function") return "no tool";
        return JSON.stringify(await Reflect.apply(execute, tool, [value]));
      },
      [name, input] as const,
    );
}
test("an assistant reading a page left on one account gets none of it once another signs in from another tab", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const call = await assistantTools(page);
  const goal = "Synthetic goal for the assistant only A has";
  const locked = page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  for (const [name, input] of [
    ["snapshot", {}],
    ["query", { text: "Goal" }],
  ] as const) {
    await test.step(name, async () => {
      await page.goto("/");
      await signInAs(page, syntheticEmails[0] ?? "");
      await page.getByRole("link", { name: "Settings", exact: true }).click();
      const field = page.getByLabel("Goal", { exact: true });
      if ((await field.inputValue()) !== goal) {
        await field.fill(goal);
        await page
          .getByRole("button", { name: "Save settings", exact: true })
          .click();
        await expect(page.getByRole("status").first()).toHaveText("Saved");
      }
      // While A is signed in, the assistant reads A's page.
      await expect.poll(() => call(name, input)).toContain(goal);

      await signInFromAnotherTab(page);
      // Its first read after B signs in gets none of A's page, only the
      // reason, and the page locks.
      const reply = await call(name, input);
      expect(reply).not.toContain(goal);
      expect(reply).toContain(
        "You're signed in as a different account in another tab.",
      );
      await expect(locked).toBeVisible();
      await page.unroute(/\/v1\/client/);
      await page.reload();
      await clerk.signOut({ page });
    });
  }
});

test("a page whose account signs out in another tab stays open, hands out nothing, and saves its changes once that account signs back in", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const call = await assistantTools(page);
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  const signedOut =
    "Fitness couldn't confirm you're signed in. Changes stay on this device. Try again, or sign in again if this keeps happening.";
  const locked = page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  const pending = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:v2:"),
      ),
    );
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const field = page.getByLabel("Goal", { exact: true });
  const before = await field.inputValue();
  const goal =
    before === "Synthetic goal saved after signing back in"
      ? "Synthetic goal saved again after signing back in"
      : "Synthetic goal saved after signing back in";
  await expect.poll(() => call("snapshot", {})).toContain(before);
  const writes = await writesBy(owner);

  await signOutFromAnotherTab(page);
  // The save is refused, stays queued on this device, and the page stays
  // open with what it showed.
  await field.fill(goal);
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: signedOut }),
  ).toBeVisible();
  await expect(locked).toHaveCount(0);
  await expect(field).toHaveValue(goal);
  expect(await pending()).not.toEqual([]);
  expect(await writesBy(owner)).toBe(writes);
  // Choosing the open screen again loads the app's routes again, which
  // Fitness refuses too: the screen stays as it was.
  const loading = page.waitForRequest((request) => calls(request, "readiness"));
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await loading;
  await page.waitForTimeout(1000);
  await expect(page.getByText("We could not open your plan.")).toHaveCount(0);
  await expect(field).toHaveValue(goal);
  await expect(
    page.getByRole("alert").filter({ hasText: signedOut }),
  ).toBeVisible();
  // Nothing leaves the page while nobody is signed in: neither the pending
  // changes nor anything for the assistant. The data export waits for the
  // changes to sync.
  await page.getByRole("button", { name: "Export pending changes" }).click();
  for (const [name, input] of [
    ["snapshot", {}],
    ["query", { text: "Goal" }],
  ] as const) {
    const reply = await call(name, input);
    expect(reply).toContain(signedOut);
    expect(reply).not.toContain(goal);
    expect(reply).not.toContain(before || "no goal to find");
  }
  await page.waitForTimeout(1000);
  expect(downloads).toEqual([]);
  await expect(locked).toHaveCount(0);

  // A signs back in from another tab, and the change saves.
  expect(await signInFromAnotherTab(page, syntheticEmails[0] ?? "")).toBe(
    owner,
  );
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect.poll(pending).toEqual([]);
  await expect.poll(() => writesBy(owner)).toBeGreaterThan(writes);
  await expect(locked).toHaveCount(0);
  await expect.poll(() => call("snapshot", {})).toContain(goal);
  await page.unroute(/\/v1\/client/);
});

test("the pending-changes export downloads when no request reaches Fitness, and not when Fitness answers with a server error or a redirect", async ({
  page,
}) => {
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  const pending = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:v2:"),
      ),
    );
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const owner = await ownerId(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const field = page.getByLabel("Goal", { exact: true });
  const goal =
    (await field.inputValue()) === "Synthetic goal kept through an outage"
      ? "Synthetic goal kept through another outage"
      : "Synthetic goal kept through an outage";
  const writes = await writesBy(owner);

  // Fitness answers every server function with a server error that names
  // no account, so the save stays queued.
  await page.route("**/_serverFn/**", (route) =>
    route.fulfill({ status: 503, body: "Service Unavailable" }),
  );
  await field.fill(goal);
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  const exportPending = page.getByRole("button", {
    name: "Export pending changes",
  });
  await expect(exportPending).toBeVisible();
  expect(await pending()).not.toEqual([]);
  // The confirmation gets that server error too: nothing downloads.
  await exportPending.click();
  await page.waitForTimeout(1000);
  expect(downloads).toEqual([]);

  // A redirect to a sign-in page elsewhere, which refuses the browser's
  // request, doesn't confirm the account either.
  await page.unroute("**/_serverFn/**");
  await page.route("**/_serverFn/**", (route) =>
    route.fulfill({
      status: 307,
      headers: { Location: "https://sign-in.example.invalid/" },
    }),
  );
  await exportPending.click();
  await page.waitForTimeout(1000);
  expect(downloads).toEqual([]);

  // With no connection at all, the device's own changes download. A route
  // would still answer offline, so it goes first.
  await page.unroute("**/_serverFn/**");
  await page.context().setOffline(true);
  const download = page.waitForEvent("download");
  await exportPending.click();
  expect((await download).suggestedFilename()).toBe("fitness-pending.json");

  // Back online, the change saves.
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect.poll(pending).toEqual([]);
  await expect.poll(() => writesBy(owner)).toBeGreaterThan(writes);
});

test("a locked page shows no private page again, even one browser history returns to", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const email = syntheticEmails[0] ?? "";
  const locked = page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  await page.goto("/");
  await signInAs(page, email);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Delete account", exact: true }).click();
  await expect(page).toHaveURL(/\/delete-account$/);
  // The deletion page names A's account.
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Back to Fitness" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Saved");

  await signInFromAnotherTab(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(locked).toBeVisible();
  // Back to the Week, then to the deletion page: the page stays locked.
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/delete-account$/);
  await page.waitForTimeout(1000);
  await expect(locked).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await page.unroute(/\/v1\/client/);
  await page.reload();
  await clerk.signOut({ page });
});

test("a deletion page left on one account locks, and deletes neither account, when it's sent after another signs in", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const email = syntheticEmails[0] ?? "";
  const locked = page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );
  await page.goto("/");
  await signInAs(page, email);
  const first = await ownerId(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Delete account", exact: true }).click();
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();

  const second = await signInFromAnotherTab(page);
  // The page still shows A's deletion form. Sending it locks the page.
  const answers: (string | null)[] = [];
  page.on("response", (response) => {
    if ((serverFn(response.url()) ?? "").startsWith("deleteAccount_"))
      answers.push(response.headers()["x-fitness-account"] ?? null);
  });
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page
    .getByRole("button", { name: "Permanently delete account", exact: true })
    .click();
  await expect(locked).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  // The server refused it for B, the account signed in.
  expect(answers).toEqual([second]);
  // A's records are still there, and neither account's deletion began.
  const kept = await withTestDatabase(async (sql, t) => {
    const [row] = await sql`SELECT
      (SELECT count(*) FROM ${t.accounts} WHERE owner_id=${first})::int AS accounts,
      (SELECT count(*) FROM ${t.pendingDeletions}
        WHERE owner_id IN (${first}, ${second}))::int AS deletions`;
    return z.object({ accounts: z.number(), deletions: z.number() }).parse(row);
  });
  expect(kept).toEqual({ accounts: 1, deletions: 0 });
  await page.unroute(/\/v1\/client/);
  await page.reload();
  await clerk.signOut({ page });
});

test.describe("signing in from the iPhone app", () => {
  /** The synthetic account's Clerk user ID. */
  async function userId(email: string) {
    const response = await fetch(
      "https://api.clerk.com/v1/users?email_address=" +
        encodeURIComponent(email),
      {
        headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` },
      },
    );
    if (!response.ok) throw new Error("Could not load the synthetic user.");
    const [user] = z
      .array(z.object({ id: z.string() }))
      .parse(await response.json());
    if (!user) throw new Error("The synthetic user is missing.");
    return user.id;
  }
  /** A single-use ticket from Clerk's Backend API, as Fitness asks for one. */
  async function ticketFor(user: string, seconds = 60) {
    const response = await fetch("https://api.clerk.com/v1/sign_in_tokens", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ user_id: user, expires_in_seconds: seconds }),
    });
    if (!response.ok) throw new Error("Clerk issued no sign-in ticket.");
    return z.object({ token: z.string() }).parse(await response.json()).token;
  }
  /** A new browser with no account signed in. */
  async function freshPage(browser: Browser) {
    const context = await browser.newContext({
      baseURL: "http://localhost:3025",
    });
    hydrateOnNavigation(context);
    const page = await context.newPage();
    await setupClerkTestingToken({ page });
    return { page, close: () => context.close() };
  }
  const opened = (owner: string, ticket: string, path = "/account") =>
    `${path}?owner=${owner}#${new URLSearchParams({ fitness_ticket: ticket })}`;
  const manageAccount = (page: Page) =>
    page.getByRole("link", { name: "Delete account" });

  test("opens a page signed in once, then asks to sign in when the ticket is used", async ({
    browser,
  }) => {
    const owner = await userId(syntheticEmails[0] ?? "");
    const ticket = await ticketFor(owner);
    const first = await freshPage(browser);
    try {
      await first.page.goto(opened(owner, ticket));
      await expect(manageAccount(first.page)).toBeVisible();
      expect(new URL(first.page.url()).hash).toBe("");
      expect(await ownerId(first.page)).toBe(owner);
    } finally {
      await first.close();
    }
    const second = await freshPage(browser);
    try {
      await second.page.goto(opened(owner, ticket));
      await expect(
        second.page.getByText(signInHandoffCopy.expired),
      ).toBeVisible();
      await expect(
        second.page.getByRole("button", { name: "Sign in" }),
      ).toBeVisible();
    } finally {
      await second.close();
    }
  });

  test("asks to sign in when the ticket has expired", async ({ browser }) => {
    const owner = await userId(syntheticEmails[0] ?? "");
    const ticket = await ticketFor(owner, 1);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const { page, close } = await freshPage(browser);
    try {
      await page.goto(opened(owner, ticket));
      await expect(page.getByText(signInHandoffCopy.expired)).toBeVisible();
      await expect(manageAccount(page)).toHaveCount(0);
    } finally {
      await close();
    }
  });

  test("keeps another signed-in account and asks to switch, leaving the ticket unused", async ({
    browser,
  }) => {
    const owner = await userId(syntheticEmails[0] ?? "");
    const other = await userId(syntheticEmails[1] ?? "");
    const ticket = await ticketFor(owner);
    const signedIn = await freshPage(browser);
    try {
      await signedIn.page.goto("/");
      await clerk.signIn({
        page: signedIn.page,
        emailAddress: syntheticEmails[1] ?? "",
      });
      await signedIn.page.goto(opened(owner, ticket));
      await expect(
        signedIn.page.getByRole("heading", { name: "Switch Fitness accounts" }),
      ).toBeVisible();
      expect(await ownerId(signedIn.page)).toBe(other);
    } finally {
      await signedIn.close();
    }
    // The ticket still works, so the page never used it.
    const fresh = await freshPage(browser);
    try {
      await fresh.page.goto(opened(owner, ticket));
      await expect(manageAccount(fresh.page)).toBeVisible();
    } finally {
      await fresh.close();
    }
  });

  test("never uses a ticket on a page outside the list", async ({
    browser,
  }) => {
    const owner = await userId(syntheticEmails[0] ?? "");
    const ticket = await ticketFor(owner);
    const outside = await freshPage(browser);
    try {
      await outside.page.goto(opened(owner, ticket, "/settings"));
      await expect(
        outside.page.getByRole("heading", {
          name: "Track strength sessions, runs, food and bodyweight.",
        }),
      ).toBeVisible();
      expect(new URL(outside.page.url()).hash).toBe("");
    } finally {
      await outside.close();
    }
    const fresh = await freshPage(browser);
    try {
      await fresh.page.goto(opened(owner, ticket));
      await expect(manageAccount(fresh.page)).toBeVisible();
    } finally {
      await fresh.close();
    }
  });
});
