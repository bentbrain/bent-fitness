import { expect, test } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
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
import { settleWrites, trackWrites } from "./quiescence";
import { z } from "zod";
import { guideImagePath } from "@bent/fitness-contracts/guides";
import { storePlan } from "@bent/fitness-contracts/proposal";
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
    page.getByRole("heading", { level: 1, name: "Your week" }),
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
  const pageA2 = await contextA2.newPage();
  await setupClerkTestingToken({ page: pageA2 });
  await pageA2.goto("/");
  await clerk.signIn({ page: pageA2, emailAddress: syntheticEmails[0] ?? "" });
  await pageA2.reload();
  await pageA2
    .getByRole("link", { name: "Resume workout", exact: true })
    .click();
  await expect(
    pageA2.getByRole("spinbutton", {
      name: /^Goblet squat set 2 weight(,|$)/,
    }),
  ).toHaveValue("9");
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
  await expect(page.locator("[data-slot=page-description]")).toHaveText(
    "Synthetic private cloud goal",
  );
  const panel = page
    .frames()
    .find((frame) =>
      frame.url().startsWith("https://toolbar.bent.build/toolbar?"),
    );
  if (!panel) throw new Error("Toolbar panel did not load.");
  await expect(panel.locator("#context")).toBeAttached();
  for (const selector of [
    "[data-slot=page-description]",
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
    await expect(panel.locator("#context")).not.toContainText(
      "Synthetic private cloud goal",
    );
    await expect(panel.locator("#context")).toContainText(
      selector === "[data-slot=page-description]"
        ? '"tag":"p"'
        : '"tag":"section"',
    );
    if (selector === "[data-slot=page-description]")
      await expect(panel.locator("#context")).toContainText(
        "[Private element]",
      );
  }

  const contextB = await browser.newContext({
    baseURL: "http://localhost:3025",
  });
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

  // A signs back in, and the changes send.
  await clerk.signOut({ page });
  await signInAs(page, syntheticEmails[0] ?? "");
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
        sent.push(input instanceof Request ? input.url : String(input));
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
  // saves, each once.
  await clerk.signOut({ page });
  await signInAs(page, syntheticEmails[0] ?? "");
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
 * the assistant tool named `name`, and returns its reply as text. With
 * `from: "kept"`, it runs the handle `keepTools` kept, as an assistant that
 * held on to it would.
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
  return (name: string, input: object, from: "current" | "kept" = "current") =>
    page.evaluate(
      async ([base, value, which]) => {
        const tools: unknown = Reflect.get(
          window,
          which === "kept" ? "keptTools" : "testTools",
        );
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
      [name, input, from] as const,
    );
}
/** Keeps the assistant tools `page` has registered now. */
const keepTools = (page: Page) =>
  page.evaluate(() => {
    const tools: unknown = Reflect.get(window, "testTools");
    if (tools instanceof Map) Reflect.set(window, "keptTools", new Map(tools));
  });
const checkingAccount =
  "Fitness is checking which account is signed in. Try again in a few seconds.";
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
      // Its first read after B signs in gets none of A's page, and the page
      // locks.
      const reply = await call(name, input);
      expect(reply).not.toContain(goal);
      await expect(locked).toBeVisible();
      await page.unroute(/\/v1\/client/);
      await page.reload();
      await clerk.signOut({ page });
    });
  }
});

test("while the page checks which account is signed in, nobody can see, reach or read the account's views", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const call = await assistantTools(page);
  const goal = "Synthetic goal A saved before the check";
  const draft = "Synthetic draft A typed before the check";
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
  await field.fill(draft);
  await expect.poll(() => call("snapshot", {})).toContain(draft);
  await keepTools(page);
  /** Whether find in page finds `text`. */
  const found = (text: string) =>
    page.evaluate((value) => {
      const find: unknown = Reflect.get(window, "find");
      getSelection()?.removeAllRanges();
      return typeof find === "function"
        ? Boolean(Reflect.apply(find, window, [value]))
        : false;
    }, text);
  // Find in page finds Settings' own words while the views show.
  const label = "Track carbs";
  expect(await found(label)).toBe(true);

  // The page's check of which account is signed in waits here.
  let checkAsked = () => {};
  const asked = new Promise<void>((resolve) => (checkAsked = resolve));
  let answerCheck = () => {};
  const answering = new Promise<void>((resolve) => (answerCheck = resolve));
  await page.route("**/api/account", async (route) => {
    checkAsked();
    await answering;
    await route.continue();
  });
  // Nobody is signed in when the tab comes back into view, so the server
  // refuses its check, and the page checks again.
  await signOutFromAnotherTab(page);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await asked;

  const views = page.locator("[data-slot=account-views]");
  await expect(
    page.getByRole("status").filter({
      hasText: "Checking which account is signed in…",
    }),
  ).toBeVisible();
  await expect(views).toBeHidden();
  await expect(page.getByLabel("Goal", { exact: true })).toBeHidden();
  await expect(views).toHaveAttribute("inert", "");
  await expect(views).toHaveAttribute("aria-hidden", "true");
  // Screen readers and keyboards reach none of it.
  await expect(page.getByRole("textbox", { name: "Goal" })).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press("Tab");
    expect(
      await views.evaluate((node) => node.contains(document.activeElement)),
    ).toBe(false);
  }
  // Find in page finds none of it.
  expect(await found(label)).toBe(false);
  // The assistant tools close: none is registered, and the handles an
  // assistant kept answer that the account is being checked.
  expect(await call("snapshot", {})).toBe("no tool");
  for (const [name, input] of [
    ["snapshot", {}],
    ["query", { text: "Goal" }],
    ["query", { saveStatus: true }],
    ["act", { steps: [{ ref: "Goal", action: "expect" }] }],
  ] as const) {
    const reply = await call(name, input, "kept");
    expect(reply).not.toContain(goal);
    expect(reply).not.toContain(draft);
    if (name !== "snapshot") expect(reply).toContain(checkingAccount);
  }

  // B signs in, and the check finds B: the page locks with none of A's data.
  await signInFromAnotherTab(page);
  answerCheck();
  await expect(
    page.getByText(
      "You're signed in as a different account in another tab. Reload to continue.",
    ),
  ).toBeVisible();
  expect(await call("snapshot", {})).toBe("no tool");
  const html = await page.content();
  expect(html).not.toContain(goal);
  expect(html).not.toContain(draft);
  await page.unroute(/\/v1\/client/);
  await page.unroute("**/api/account");
  await page.reload();
  await clerk.signOut({ page });
});

test("once the page confirms the account it shows, its views come back as they were", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const call = await assistantTools(page);
  await page.setViewportSize({
    width: page.viewportSize()?.width ?? 1280,
    height: 500,
  });
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  const ownerA = await ownerId(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  // A draft in a field further down, focused, with the page scrolled to it.
  const field = page.getByLabel("Dumbbell sizes · kg, comma separated");
  await field.fill("5, 7.5, 10");
  await field.scrollIntoViewIfNeeded();
  await field.focus();
  const scrolled = await page.evaluate(() => scrollY);
  await expect.poll(() => call("snapshot", {})).toContain("5, 7.5, 10");
  await keepTools(page);

  let checkAsked = () => {};
  const asked = new Promise<void>((resolve) => (checkAsked = resolve));
  let answerCheck = () => {};
  const answering = new Promise<void>((resolve) => (answerCheck = resolve));
  await page.route("**/api/account", async (route) => {
    checkAsked();
    await answering;
    await route.continue();
  });
  await signOutFromAnotherTab(page);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await asked;
  await expect(
    page.getByRole("status").filter({
      hasText: "Checking which account is signed in…",
    }),
  ).toBeVisible();
  await expect(field).toBeHidden();

  // A signs in again from another tab, and the check finds A.
  expect(await signInFromAnotherTab(page, syntheticEmails[0] ?? "")).toBe(
    ownerA,
  );
  answerCheck();
  await expect(field).toBeVisible();
  await expect(
    page.getByText("Checking which account is signed in…"),
  ).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("5, 7.5, 10");
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  await expect(
    page.getByText(
      "You're signed in as a different account in another tab. Reload to continue.",
    ),
  ).toHaveCount(0);
  // New assistant tools open; the ones from before the check stay closed.
  await expect.poll(() => call("snapshot", {})).toContain("5, 7.5, 10");
  expect(await call("query", { text: "Dumbbell" }, "kept")).toContain(
    checkingAccount,
  );
  await page.unroute(/\/v1\/client/);
  await page.unroute("**/api/account");
  await page.reload();
  await clerk.signOut({ page });
});

test("an open confirmation, or anything outside the account's views, can't be seen or answered while the page checks which account is signed in", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const item = "Synthetic bench only A has";
  const outside = "Synthetic dialog outside the views only A has";
  await page.goto("/");
  await signInAs(page, syntheticEmails[0] ?? "");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Add equipment" }).click();
  const name = page
    .getByRole("textbox", { name: /^Equipment \(equipment \d+\)$/ })
    .last();
  await name.fill(item);
  await page
    .getByRole("button", { name: /^Remove equipment/ })
    .last()
    .click();
  const question = page.getByText(`Remove ${item} from your equipment?`);
  await expect(question).toBeVisible();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove", exact: true })
    .focus();
  // Browsers without popovers get UI SDK's dialogs under the body, outside
  // the account's views. This stands in for one.
  await page.evaluate((text) => {
    const box = document.createElement("div");
    box.id = "outside";
    // Above everything in the page, as such a dialog would be.
    Object.assign(box.style, {
      position: "fixed",
      inset: "0 0 auto 0",
      zIndex: "2147483647",
      padding: "20px",
      background: "white",
    });
    const button = document.createElement("button");
    button.textContent = text;
    button.addEventListener("click", () =>
      Reflect.set(window, "answered", true),
    );
    box.append(button);
    document.body.append(box);
  }, outside);
  /** Whether find in page finds `text`. */
  const found = (text: string) =>
    page.evaluate((value) => {
      const find: unknown = Reflect.get(window, "find");
      getSelection()?.removeAllRanges();
      return typeof find === "function"
        ? Boolean(Reflect.apply(find, window, [value]))
        : false;
    }, text);
  expect(await found(item)).toBe(true);

  let checkAsked = () => {};
  const asked = new Promise<void>((resolve) => (checkAsked = resolve));
  let answerCheck = () => {};
  const answering = new Promise<void>((resolve) => (answerCheck = resolve));
  await page.route("**/api/account", async (route) => {
    checkAsked();
    await answering;
    await route.continue();
  });
  await signOutFromAnotherTab(page);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await asked;
  const status = page.getByRole("status").filter({
    hasText: "Checking which account is signed in…",
  });
  await expect(status).toBeVisible();
  // The question is out of sight. The stand-in is covered, and both are out
  // of reach: find in page, a click and the keyboard miss them.
  await expect(question).toBeHidden();
  const outsideButton = page.locator("#outside button");
  expect(
    await outsideButton.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return (
        top !== null &&
        top.closest(
          "dialog[aria-label='Checking which account is signed in']",
        ) !== null
      );
    }),
  ).toBe(true);
  expect(await found(item)).toBe(false);
  expect(await found(outside)).toBe(false);
  const box = await outsideButton.boundingBox();
  if (box)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  for (const key of ["Enter", " ", "Escape", "Tab", "Enter"])
    await page.keyboard.press(key);
  await expect(status).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "answered"))).toBe(
    undefined,
  );

  // A signs in again, and the check finds A. The question closed without
  // an answer, so the equipment is still there, and asking again works.
  await signInFromAnotherTab(page, syntheticEmails[0] ?? "");
  answerCheck();
  await expect(status).toHaveCount(0);
  await expect(question).toBeHidden();
  await expect(name).toHaveValue(item);
  await page
    .getByRole("button", { name: /^Remove equipment/ })
    .last()
    .click();
  await expect(question).toBeVisible();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(name).toHaveValue(item);
  await page.unroute(/\/v1\/client/);
  await page.unroute("**/api/account");
  await page.reload();
  await clerk.signOut({ page });
});
