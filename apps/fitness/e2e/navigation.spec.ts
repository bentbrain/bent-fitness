import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { clerk, syntheticUserIds } from "./clerk-backend";
import { withoutDetails } from "./signed-in-request";
import { mkdir } from "node:fs/promises";
import {
  accountExport,
  ownerId,
  removeAccounts,
  testDatabase,
  withTestDatabase,
} from "./test-database";
import { raiseStored } from "../scripts/contract-raise";
import { relationName } from "../src/server/db";
import { z } from "zod";
import { appContract } from "@bent/fitness-contracts";
import { catalogue } from "@bent/fitness-contracts/catalogue";
import {
  addDays,
  formatDate,
  mondayOf,
  localDate,
  scheduled,
  scheduledSessions,
  recordSchema,
  regularSessionId,
  unplannedWorkoutSessionId,
  runSchema,
  settingsId,
  settingsSchema,
} from "@bent/fitness-contracts/domain";
import { customPrescription } from "@bent/fitness-contracts/custom";
import {
  runDetailsSummary,
  type RunDetails,
} from "@bent/fitness-contracts/run-details";
import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import type { CustomExercise } from "@bent/fitness-contracts/domain";
import { storePlan } from "@bent/fitness-contracts/proposal";
import { settleWrites, trackWrites } from "./quiescence";
import { hydrateOnNavigation } from "./hydration";
import { appOrigin } from "./origin";
import { editWeek, openSchedule, weekAction } from "./week-edit";
import { chooseDate, dateChooser } from "./date-nav";
import { guideImagePath, guides } from "@bent/fitness-contracts/guides";
import { serveGuidePictures } from "./guide-pictures";
import { pendingPrefix } from "../src/storage-keys";
import { setUpPlanIfAsked } from "./onboarding";
import { designTokens } from "@bent/design-tokens";
import {
  ringLaps,
  targetStatus,
  type RingMode,
} from "@bent/fitness-contracts/food-rings";
import { chooseSet, openExercise } from "./workout-sets";
import { navigateInApp, openFromOutside } from "./open-from-outside";

/** Answers the app's own confirmation question in the page. */
async function answer(page: Page, choice: string) {
  const question = page.getByRole("alertdialog");
  await question.getByRole("button", { name: choice, exact: true }).click();
  await expect(question).toBeHidden();
}
const email = "fitness-a+clerk_test@example.com";
const exportSchema = z.object({ records: z.array(recordSchema) });
test.afterEach(async ({ context }) => {
  await settleWrites(context);
});
test.beforeAll(async () => {
  // The configuration check runs before anything reads or changes a row.
  // These checks save exercises from the newest records contract, so the
  // test database stores it, raised as the raise command raises it.
  const pool = await testDatabase();
  try {
    const [{ ready }] = await pool.transaction(
      (sql) =>
        sql`SELECT to_regclass(${relationName(sql, "fitness_records_contract")}) IS NOT NULL AS ready`,
    );
    if (!ready)
      throw Error("Run bun run db:migrate on the test database first");
    await raiseStored(pool, appContract, null);
  } finally {
    await pool.end();
  }
  await clerkSetup({ publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY });
});
/**
 * Removes the synthetic account's illustration reports, so a run that ends
 * mid-test leaves none behind for other runs' account cleanup.
 */
async function removeIllustrationReports() {
  const ids = await syntheticUserIds(email);
  await withTestDatabase(async (sql, t) => {
    for (const id of ids)
      await sql`DELETE FROM ${t.reports} WHERE owner_id=${id}`;
  });
}
test.beforeEach(async ({ page, context }) => {
  trackWrites(context);
  hydrateOnNavigation(context);
  await serveGuidePictures(context);
  page.setDefaultTimeout(10000);
  // The configuration and marker checks run before any lookup or change.
  await (await testDatabase()).end();
  const ids = await syntheticUserIds(email);
  await removeAccounts(ids);
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.reload();
  // The account's first load can take longer on a busy CI runner.
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 15000,
  });
  await setUpPlanIfAsked(page);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await openSchedule(page);
  await page.getByLabel("Plan start date").fill("2026-01-05");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await chooseDate(page, "2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
});
test("Week shows a read-only plan inline and honours saved workout links", async ({
  page,
}, info) => {
  await mkdir("private/screenshots", { recursive: true });
  await page.getByRole("heading", { level: 1, name: "Week" }).click();
  await page.screenshot({
    path: `private/screenshots/today-preview-${info.project.name}.png`,
    fullPage: true,
  });
  const before = exportSchema.parse(await (await accountExport(page)).json());
  await expect(
    page.getByRole("link", { name: "View workout plan" }),
  ).toHaveCount(0);
  const preview = page.locator("[data-slot=plan-exercise]").first();
  await preview
    .getByRole("button", { name: "Goblet squat details", exact: true })
    .click();
  await expect(preview.locator("[data-slot=plan-details]")).toContainText(
    "Last time",
  );
  await expect(page).toHaveURL(/\/\?date=2026-01-05$/);
  await expect(
    page.getByRole("heading", { name: "Strength A", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=plan-exercise]")).toHaveCount(6);
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(
    page
      .locator("[data-slot=plan-exercise]")
      .filter({ hasText: "Supported one-arm row" }),
  ).toContainText("2 × 10–15 reps each side");
  await expect(
    page
      .locator("[data-slot=plan-exercise]")
      .filter({ hasText: "Forearm plank" }),
  ).toContainText("2 × 20–40 seconds");
  await expect(
    page.getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Week · byo.fitness");
  await expect(
    preview.getByRole("button", { name: "Goblet squat details", exact: true }),
  ).toBeFocused();
  await page.screenshot({
    path: `private/screenshots/workout-plan-${info.project.name}.png`,
    fullPage: true,
  });
  const after = exportSchema.parse(await (await accountExport(page)).json());
  expect(after.records).toEqual(before.records);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Strength A", exact: true }),
  ).toBeVisible();
  await page.goto(
    "/plan?date=2026-01-05&routineId=00000000-0000-4000-8000-00000000000a",
  );
  await expect(page).toHaveURL(/\/\?date=2026-01-05&routineId=/);
  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Strength A", exact: true }),
  ).toBeVisible();
  await page.goto(
    "/plan?date=2026-01-08&routineId=00000000-0000-4000-8000-0000000000ff",
  );
  await expect(
    page.getByRole("heading", { name: "Plan unavailable" }),
  ).toBeVisible();
  const final = exportSchema.parse(await (await accountExport(page)).json());
  expect(final.records).toEqual(before.records);
});
test("main navigation preserves the selected day and the date picker adds browser history entries", async ({
  page,
}) => {
  await expect(page).toHaveURL(/\/\?date=2026-01-05$/);
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Mon 5 Jan",
  );
  await expect(page.locator("[data-slot=page-title] h1")).toHaveText("Week");
  const runner = page.locator("[data-slot=now-panel] [data-ket-live]");
  await expect(runner).toBeVisible();
  await expect(runner.locator("rect")).toHaveCount(0);
  await expect(runner.locator("path").first()).toHaveCSS(
    "fill",
    "rgb(80, 231, 245)",
  );
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page).toHaveURL(/\/food\?date=2026-01-05$/);
  await expect(page.getByRole("link", { name: /^Back to today/ })).toHaveCount(
    1,
  );
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .locator("[aria-current=page]"),
  ).toHaveText("Food");
  await expect(page).toHaveTitle("Food · byo.fitness");
  await expect(page.locator("[data-slot=page-title] h1")).toHaveText("Food");
  await expect(page.locator("h1")).toBeFocused();
  await page.reload();
  await expect(page.getByLabel("Meal or snack")).toBeVisible();
  await chooseDate(page, "2026-01-06");
  await expect(page).toHaveURL(/date=2026-01-06/);
  await expect(page).toHaveURL(/\/food\?date=2026-01-06/);
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Tue 6 Jan",
  );
  await expect(
    page.getByRole("heading", { name: "Tue 6 Jan 2026", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/food\?date=2026-01-05$/);
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Mon 5 Jan",
  );
  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Mon 5 Jan",
  );
  await page.goForward();
  await page.goForward();
  await expect(page.getByLabel("Meal or snack")).toBeVisible();
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Tue 6 Jan",
  );
  await page.getByRole("link", { name: /^Back to today/ }).click();
  await expect(page).toHaveURL(/\/food$/);
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await page.getByRole("link", { name: "Exercises", exact: true }).click();
  await expect(page).toHaveURL(/\/guides/);
  await expect(dateChooser(page)).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .locator("[aria-current=page]"),
  ).toHaveText("Exercises");
  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await page.locator("[data-slot=app-brand]").click();
  await expect(page).toHaveURL(/\/$/);
});
test("starting a workout runs elapsed time and preserves timers and draft across navigation", async ({
  page,
}, info) => {
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  const url = page.url();
  const planPath =
    "/plan?date=2026-01-05&routineId=00000000-0000-4000-8000-00000000000a";
  const elapsed = page.getByRole("timer", {
    name: "Workout elapsed time",
    exact: true,
  });
  await expect(elapsed).toBeVisible();
  const initial = await elapsed.locator("strong").textContent();
  await expect
    .poll(() => elapsed.locator("strong").textContent())
    .not.toBe(initial);
  const rest = page.getByRole("timer", { name: "Rest timer", exact: true });
  await expect(rest).toContainText("Not running");
  await page.screenshot({
    path: `private/screenshots/workout-timer-${info.project.name}.png`,
    fullPage: false,
  });
  await page.getByText("Rest controls", { exact: true }).click();
  await page
    .getByRole("button", { name: "Start new 2:00 rest", exact: true })
    .click();
  await expect(rest).not.toContainText("Not running");
  await page.screenshot({
    path: `private/screenshots/workout-rest-running-${info.project.name}.png`,
  });
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.reload();
  await expect(rest).not.toContainText("Not running");
  await page.getByRole("button", { name: "Skip rest", exact: true }).click();
  await expect(rest).toContainText("Not running");
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(rest).not.toContainText("Not running");
  for (const set of [1, 2]) {
    await chooseSet(page, "Dumbbell Romanian deadlift", set);
    await page
      .getByRole("button", {
        name: `Dumbbell Romanian deadlift set ${set} complete`,
        exact: true,
      })
      .click();
  }
  await expect(rest.locator("strong")).toHaveText(/^(2:00|1:\d{2})$/);
  if (!(await page.getByLabel("Rest length", { exact: true }).isVisible()))
    await page.getByText("Rest controls", { exact: true }).click();
  await page.getByRole("combobox", { name: "Rest length" }).click();
  await page.getByRole("option", { name: "1:15", exact: true }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("button", { name: "Goblet squat set 2 complete", exact: true })
    .click();
  await expect(rest.locator("strong")).toHaveText(/^1:(1[0-5]|0\d)$/);
  await page
    .getByRole("button", { name: "Start new 1:15 rest", exact: true })
    .click();
  await expect(rest.locator("strong")).toHaveText(/^1:(1[0-5]|0\d)$/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.reload();
  await expect(rest.locator("strong")).toHaveText(/^1:\d{2}$/);
  await expect(page.getByRole("button", { name: /Restart/ })).toHaveCount(0);
  const before = exportSchema.parse(await (await accountExport(page)).json());
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  // While a workout is active, Today shows only the resume card.
  await expect(
    page.getByRole("heading", { name: "In this workout", exact: true }),
  ).toHaveCount(0);
  // The open workout stays in progress on its own day.
  await page
    .getByRole("link", { name: "Mon 5 Jan 2026, Strength A, in progress" })
    .click();
  await expect(
    page.getByRole("heading", { name: "In this workout", exact: true }),
  ).toHaveCount(0);
  await page.goto(planPath);
  await expect(
    page.getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    }),
  ).toHaveCount(0);
  const after = exportSchema.parse(await (await accountExport(page)).json());
  expect(after.records).toEqual(before.records);
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await expect(page).toHaveURL(url);
  // Both Goblet squat sets are handled, so it shows as a closed row.
  await openExercise(page, "Goblet squat");
  await expect(
    page.getByRole("button", {
      name: "Goblet squat set 1, done",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByText("Discard this workout", { exact: true }).click();
  await page
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  await answer(page, "Cancel");
  await expect(page).toHaveURL(url);
  await page
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  await answer(page, "Discard draft");
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Workout unavailable" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Resume workout", exact: true }),
  ).toHaveCount(0);
});

test("finishing a workout opens history and browser Back keeps it completed", async ({
  page,
}) => {
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  const workoutUrl = page.url();
  await expect(
    page.locator("[data-slot=set-count] [data-slot=status-circle]"),
  ).toHaveCount(12);
  // Done acts on the next set to handle, so twelve presses handle them all.
  const sets = page.getByRole("button", { name: / set \d+ complete$/ });
  for (let index = 0; index < 12; index++) await sets.click();
  await expect(sets).toHaveCount(0);
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-05/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 20000,
  });
  await expect(
    page.locator("[data-slot=history-entry] button[aria-expanded=true]"),
  ).toHaveAttribute("aria-label", /^Mon 5 Jan 2026, Strength A, done/);
  const completion = page
    .getByRole("status")
    .filter({ hasText: "Workout completed" });
  await expect(completion).toBeVisible();
  const label = "Strength A on Mon 5 Jan 2026";
  await page
    .getByRole("button", { name: `Remove ${label}`, exact: true })
    .click();
  await answer(page, "Remove");
  await expect(
    page.getByRole("status").filter({ hasText: `Removed ${label}.` }),
  ).toBeVisible();
  await expect(completion).toHaveCount(0);
  await page
    .getByRole("button", { name: `Restore ${label}`, exact: true })
    .click();
  await answer(page, "Restore");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Restored the original results for ${label}.` }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(completion).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/\?date=2026-01-05/);
  await expect(
    page.getByRole("heading", { name: "Recorded sets" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View results for Strength A" }),
  ).toBeVisible();
  await page.goto(workoutUrl);
  await expect(
    page.getByRole("heading", { name: "Workout completed", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
  // A finished workout keeps the regular header and its section tabs.
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Week", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Workout completed", exact: true }),
  ).toBeVisible();

  // A saved plan can still be repeated without replacing its recorded result.
  const originalId = new URL(workoutUrl).searchParams.get("workoutId");
  if (!originalId) throw Error("Missing completed workout ID");
  const original = await workoutData(page, originalId);
  const plan = "/plan?date=2026-01-05";
  for (const link of [
    plan,
    `${plan}&routineId=${original.routineId}`,
    `${plan}&routineId=${original.routineId}&sessionId=${regularSessionId}`,
  ]) {
    await page.goto(link);
    await expect(
      page.getByRole("heading", { name: "In this workout" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "View results for Strength A" }),
    ).toHaveAttribute("href", `/history?date=2026-01-05#result-${originalId}`);
    await expect(
      page.getByRole("button", { name: "Do this workout today" }),
    ).toBeVisible();
  }
  const repeat = await startPastWorkout(page);
  expect(repeat).not.toBe(originalId);
  expect(await workoutData(page, repeat)).toMatchObject({
    date: original.date,
    routineId: original.routineId,
    planSessionId: unplannedWorkoutSessionId,
  });
  expect(await workoutData(page, originalId)).toEqual(original);
});

test("toolbar configure, navigation and selection redact private activity URL parameters", async ({
  page,
}) => {
  const privateRoutine = "Synthetic private teaching plan";
  await openSchedule(page);
  await page
    .locator(
      "[data-slot=routine-editor] > .bent-disclosure > .bent-disclosure-trigger",
    )
    .first()
    .click();
  await page
    .getByLabel(/^Routine name \(/)
    .first()
    .fill(privateRoutine);
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await chooseDate(page, "2026-01-05");
  await page.route("https://toolbar.bent.build/toolbar?**", async (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<pre id="messages">[]</pre><script>const messages=[];addEventListener('message',event=>{messages.push(event.data);document.querySelector('#messages').textContent=JSON.stringify(messages)});parent.postMessage({type:'feedback:ready'},'${appOrigin()}');</script>`,
    }),
  );
  await page.goto(
    "/?date=2026-01-05&routineId=00000000-0000-4000-8000-00000000000a",
  );
  const plan = new URL(page.url());
  const routineId = plan.searchParams.get("routineId");
  if (!routineId) throw Error("Missing synthetic routine ID");
  await page.reload();
  const panel = page
    .frames()
    .find((frame) =>
      frame.url().startsWith("https://toolbar.bent.build/toolbar?"),
    );
  if (!panel) throw Error("Toolbar panel did not load");
  const payloads = panel.locator("#messages");
  await expect(payloads).toContainText("feedback:configure");
  await expect(payloads).toContainText(`"url":"${appOrigin()}/"`);
  await panel.evaluate(
    (origin) => window.parent.postMessage({ type: "feedback:select" }, origin),
    appOrigin(),
  );
  await expect(page.locator("html")).toHaveCSS("cursor", "crosshair");
  await page.locator("[data-slot=page]").dispatchEvent("click");
  await expect(payloads).toContainText("feedback:selected");
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  const workoutId = new URL(page.url()).searchParams.get("workoutId");
  if (!workoutId) throw Error("Missing synthetic workout ID");
  await expect(payloads).toContainText("feedback:navigation");
  await expect(payloads).toContainText(`"url":"${appOrigin()}/workout"`);
  for (const secret of ["2026-01-05", routineId, workoutId])
    await expect(payloads).not.toContainText(secret);
  await panel.evaluate(
    (origin) => window.parent.postMessage({ type: "feedback:select" }, origin),
    appOrigin(),
  );
  await expect(page.locator("html")).toHaveCSS("cursor", "crosshair");
  await page.locator("[data-slot=content] > section").dispatchEvent("click");
  await expect(payloads).toContainText("[Private element]");
  for (const secret of ["2026-01-05", routineId, workoutId])
    await expect(payloads).not.toContainText(secret);
  // The workout takes over the top bar; the tabs return on Week.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Exercises", exact: true })
    .click();
  // The toolbar ends selection when it notices a navigation, so select only
  // once it has reported the Exercises page.
  await expect(page).toHaveURL(/\/guides(\?|$)/);
  await expect(payloads).toContainText(`"url":"${appOrigin()}/guides"`);
  for (const target of [
    "[data-slot=exercise-tile] strong",
    "[data-slot=content]",
  ]) {
    await panel.evaluate(
      (origin) =>
        window.parent.postMessage({ type: "feedback:select" }, origin),
      appOrigin(),
    );
    await expect(page.locator("html")).toHaveCSS("cursor", "crosshair");
    await page.locator(target).first().dispatchEvent("click");
    await expect(payloads).not.toContainText(privateRoutine);
  }
  await page
    .locator("[data-slot=exercise-tile]")
    .filter({ hasText: "Goblet squat" })
    .click();
  await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=squat$/);
  for (const target of [
    "[data-slot=exercise-detail] [data-slot=fact-list]",
    "[data-slot=content]",
  ]) {
    await panel.evaluate(
      (origin) =>
        window.parent.postMessage({ type: "feedback:select" }, origin),
      appOrigin(),
    );
    await expect(page.locator("html")).toHaveCSS("cursor", "crosshair");
    await page.locator(target).dispatchEvent("click");
    await expect(payloads).not.toContainText(privateRoutine);
    await expect(payloads).not.toContainText("2026-01-05");
  }
});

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
async function records(page: Page) {
  return exportSchema.parse(await (await accountExport(page)).json()).records;
}
async function startPastWorkout(page: Page) {
  // The page is interactive once the browser has opened the account.
  await expect(page.locator("[data-slot=sync-state]")).not.toHaveText(
    "Loading…",
  );
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  const workoutId = new URL(page.url()).searchParams.get("workoutId");
  if (!workoutId) throw Error("Missing synthetic workout ID");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  return workoutId;
}
async function keepTypedValues(page: Page, key: string, values: object) {
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key,
    value: JSON.stringify(values),
  });
}
/** Runs a query against the provider checks' database. */
const withDatabase = withTestDatabase;
async function openSecondTab(page: Page, path: string) {
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await setupClerkTestingToken({ page: other });
  await other.goto(path);
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  return other;
}
async function setUnits(page: Page, units: "Kilograms" | "Pounds") {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByRole("radiogroup", { name: "Display units" })
    .getByRole("radio", { name: units })
    .click();
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.goto("/?date=2026-01-05");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
}
async function workoutData(page: Page, id: string) {
  const record = (await records(page)).find((item) => item.id === id);
  if (record?.data.kind !== "workout") throw Error("Missing workout");
  return record.data;
}

test("the Appearance setting switches light and dark and the server keeps it", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  await expect(theme.getByRole("radio", { name: "System" })).toBeChecked();
  await theme.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass("dark");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(16, 21, 26)",
  );
  const html = await (
    await withoutDetails(page.request.get("/settings"))
  ).text();
  expect(html).toMatch(/<html lang="en" class="dark">/);
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(
    page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", {
      name: "Dark",
    }),
  ).toBeChecked();
  await page
    .getByRole("radiogroup", { name: "Theme" })
    .getByRole("radio", { name: "System" })
    .click();
  await expect(page.locator("html")).not.toHaveClass(/dark|light/);
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(244, 249, 250)",
  );
  // The choice applies offline too, and Settings stays open.
  await page.context().setOffline(true);
  await page
    .getByRole("radiogroup", { name: "Theme" })
    .getByRole("radio", { name: "Light" })
    .click();
  await expect(page.locator("html")).toHaveClass("light");
  await expect(
    page.getByRole("heading", { name: "Settings", level: 1 }),
  ).toBeVisible();
  await page.context().setOffline(false);
});
test("week days link to each day, and future plans start today", async ({
  page,
}) => {
  const week = page.getByRole("navigation", { name: "Training week" });
  await expect(week.getByRole("link")).toHaveCount(7);
  await expect(
    week.getByRole("link", {
      name: "Wed 7 Jan 2026, Strength B, not recorded",
    }),
  ).toBeVisible();
  await page
    .locator("[data-slot=date-nav]")
    .getByRole("link", { name: /^Next week, / })
    .click();
  await expect(page).toHaveURL(/\/\?date=2026-01-12/);
  await page.goBack();
  await week
    .getByRole("link", { name: "Wed 7 Jan 2026, Strength B, not recorded" })
    .click();
  await expect(page).toHaveURL(/\/\?date=2026-01-07$/);
  await expect(
    week.getByRole("link", {
      name: "Wed 7 Jan 2026, Strength B, not recorded",
    }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { name: "In this workout" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Strength B", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Do this workout today", exact: true }),
  ).toBeVisible();
  await week
    .getByRole("link", { name: "Tue 6 Jan 2026, Easy run, not recorded" })
    .click();
  await page.getByRole("link", { name: "Record run", exact: true }).click();
  await expect(page).toHaveURL(/\/run\?date=2026-01-06/);
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(
    "2026-01-06",
  );
  await page.goto("/plan?date=2026-01-05");
  await expect(
    page.getByRole("heading", { name: "Strength A", exact: true }),
  ).toBeVisible();
  await page.goto("/run");
  await expect(
    page.getByRole("heading", { name: "Easy run", exact: true }),
  ).toBeVisible();
  // A future plan becomes today's workout and does not move the date.
  await page.goto("/?date=2030-01-07");
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Mon 7 Jan 2030",
  );
  await week
    .getByRole("link", {
      name: /^Wed 9 Jan 2030, Strength [AB], planned(, |$)/,
    })
    .click();
  await page
    .getByRole("button", { name: "Do this workout today", exact: true })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=[^&]+$/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const workoutId = new URL(page.url()).searchParams.get("workoutId") ?? "";
  const settings = (await records(page)).find(
    (record) => record.data.kind === "settings",
  )?.data;
  if (settings?.kind !== "settings") throw Error("Missing settings");
  // The workout is the future plan's routine, recorded today as unplanned
  // activity, so it completes none of today's sessions.
  const started = await workoutData(page, workoutId);
  expect(started.date).toBe(localDate(settings.timezone));
  expect(started.routineId).toBe(scheduled(settings, "2030-01-09").routine?.id);
  expect(started.planSessionId).toBe(unplannedWorkoutSessionId);
  // The workout takes over the top bar; the tabs return on Week.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page).toHaveURL(/\/food$/);
  await expect(page.getByRole("link", { name: /^Back to today/ })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Resume workout", exact: true }),
  ).toBeVisible();
  // Today's own strength sessions stay planned with inline details, so
  // the count depends on the weekday. The workout's date comes from the
  // same app clock as Week's today.
  await expect(
    page.getByRole("heading", { name: "In this workout", exact: true }),
  ).toHaveCount(
    scheduledSessions(settings, started.date).filter(
      ({ type }) => type === "strength",
    ).length,
  );
});

test("View results on Week opens the run History lists first that day", async ({
  page,
}) => {
  // Two runs on a strength day that no session matches. The morning run's
  // notes were edited last, so the account's records list it first.
  const run = (recordedAt: string, notes: string) => ({
    kind: "run",
    date: "2026-01-05",
    minutes: 30,
    distanceKm: 5,
    notes,
    recordedAt,
  });
  const morning = crypto.randomUUID();
  const noon = crypto.randomUUID();
  const owner = await ownerId(page);
  await withDatabase(async (sql, t) => {
    await sql`INSERT INTO ${t.records}(owner_id,id,revision,data,deleted,updated_at) VALUES(${owner},${noon},1,${sql.json(run("2026-01-05T02:00:00.000Z", "Noon run"))},false,${"2026-01-05T02:05:00.000Z"}::timestamptz)`;
    await sql`INSERT INTO ${t.records}(owner_id,id,revision,data,deleted,updated_at) VALUES(${owner},${morning},2,${sql.json(run("2026-01-04T21:00:00.000Z", "Morning run, edited"))},false,${"2026-01-05T09:00:00.000Z"}::timestamptz)`;
  });
  await page.goto("/?date=2026-01-05");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const panel = page.locator("[data-slot=recorded-panel]");
  await expect(panel).toContainText("Run recorded on Mon 5 Jan 2026.");
  await panel
    .getByRole("link", {
      name: "View results: Run recorded on Mon 5 Jan 2026.",
    })
    .click();
  await expect(page).toHaveURL(new RegExp(`/history.*#result-${noon}$`));
  // History lists the run recorded later first.
  await expect(
    page.getByRole("button", { name: /^Mon 5 Jan 2026, / }).first(),
  ).toHaveAttribute("id", `result-${noon}`);
  await expect(page.locator(`#result-${morning}`)).toBeVisible();
});

test("typed set values save when leaving the set, invalid text stays, sets can be skipped and rest end is announced", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "vibrate", {
      value: (pattern: number[]) => {
        document.documentElement.dataset.vibrated = JSON.stringify(pattern);
        return true;
      },
    });
  });
  await page.clock.install();
  await page.reload();
  const workoutId = await startPastWorkout(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/_serverFn/"))
      writes.push(request.url());
  });
  const status = page.locator("[data-slot=sync-state]");
  const reps = page.getByRole("spinbutton", {
    name: "Goblet squat set 1 reps",
    exact: true,
  });
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(status).toHaveText("Saved");
  writes.length = 0;
  // Correcting a completed set keeps exactly what was typed.
  await reps.fill("");
  await page.locator("h1").click();
  await expect(reps).toHaveValue("");
  await expect(reps).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByText("Enter reps as a number of 0 or more.", { exact: true }),
  ).toBeVisible();
  await expect(status).toHaveText("Unsaved input on device");
  await reps.pressSequentially("9");
  await page
    .getByRole("spinbutton", { name: /^Goblet squat set 1 weight(,|$)/ })
    .fill("6.5");
  expect(writes).toHaveLength(0);
  await page.locator("h1").click();
  await expect(status).toHaveText("Saved");
  expect(writes).toHaveLength(1);
  await expect(reps).toHaveValue("9");
  const saved = await workoutData(page, workoutId);
  expect(saved.exercises[0]?.sets[0]).toMatchObject({
    value: 9,
    loadKg: 6.5,
    done: true,
  });
  // The rest timer stays in view beside the sets.
  await expect(page.locator("[data-slot=workout-timing]")).toBeInViewport();
  // Skip a set: finishing needs every set done or skipped. Typing in set 1
  // chose it, so set 2 is chosen first.
  await chooseSet(page, "Goblet squat", 2);
  await page
    .getByRole("button", { name: "Goblet squat set 2 skip", exact: true })
    .click();
  await expect(page.locator("[data-slot=set-count]")).toContainText(
    "1 skipped",
  );
  const finish = page.getByRole("button", {
    name: "Finish workout",
    exact: true,
  });
  await expect(finish).toBeDisabled();
  // Rest end is shown, announced and vibrates.
  await page.getByText("Rest controls", { exact: true }).click();
  await page.getByRole("combobox", { name: "Rest length" }).click();
  await page.getByRole("option", { name: "0:30", exact: true }).click();
  await page
    .getByRole("button", { name: "Start new 0:30 rest", exact: true })
    .click();
  const rest = page.getByRole("timer", { name: "Rest timer", exact: true });
  await expect(rest).toContainText(/0:(29|30)/);
  // The empty status message stays in the accessibility tree while the rest
  // runs, so screen readers read the text it gets when the rest ends.
  const restAnnouncement = page.locator("[data-slot=rest-announcement]");
  await expect(restAnnouncement).toBeEmpty();
  await expect(restAnnouncement).not.toHaveCSS("display", "none");
  await page.clock.fastForward("00:32");
  await expect(rest).toContainText("Rest done");
  await expect(restAnnouncement).toHaveText(
    "Rest done. Next: Flat dumbbell bench press, set 1.",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-vibrated",
    "[200,100,200]",
  );
  await page.screenshot({
    path: `private/screenshots/workout-rest-done-${info.project.name}.png`,
  });
  const remaining = page
    .locator("[data-slot=set-bar]")
    .getByRole("button", { name: / set \d+ complete$/ });
  while ((await remaining.count()) > 0) await remaining.first().click();
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-05/);
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  const detail = page.locator("[data-slot=history-detail]");
  await expect(detail).toContainText("6.5 kg × 9 reps");
  await expect(
    detail.getByRole("img", { name: "Set 2, skipped" }).first(),
  ).toBeVisible();
  const finished = await workoutData(page, workoutId);
  expect(finished.finishedAt).not.toBeNull();
  expect(finished.exercises[0]?.sets[1]).toMatchObject({
    skipped: true,
    done: false,
  });
});

test("typed values recovered on this device save automatically unless they changed elsewhere", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  // Simulate a closed tab that kept typed values without saving them.
  await keepTypedValues(page, `bent:fitness:inputs:v2:${owner}:${workoutId}`, {
    "0:0:value": { text: "11", base: "8", units: "kg" },
    "0:1:value": { text: "12", base: "5", units: "kg" },
    notes: { text: "Recovered note", base: "", units: "kg" },
  });
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await expect(
    page.getByText("A highlighted value changed on another device.", {
      exact: false,
    }),
  ).toBeVisible();
  const held = page.getByRole("spinbutton", {
    name: "Goblet squat set 2 reps",
    exact: true,
  });
  await expect(held).toHaveValue("12");
  await expect(held).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText(
    "Unsaved input on device",
  );
  await expect
    .poll(async () => (await workoutData(page, workoutId)).notes)
    .toBe("Recovered note");
  const recovered = await workoutData(page, workoutId);
  expect(recovered.exercises[0]?.sets[0]?.value).toBe(11);
  expect(recovered.exercises[0]?.sets[1]?.value).toBe(8);
  // Leaving the held field saves the typed value on purpose.
  await held.focus();
  await page.locator("h1").click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[1]?.value,
  ).toBe(12);
});

test("after a reload, recovered text and a set finished while the page opens save on top of the changes waiting on this device", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const status = page.locator("[data-slot=sync-state]");
  // Fitness can't be reached, so the finished set waits on this device.
  await page.route("**/_serverFn/**", (route) => route.abort());
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(status).toHaveText("Needs attention");
  // A note typed before the tab closed, kept on this device unsaved.
  await keepTypedValues(page, key, {
    notes: { text: "Recovered note", base: "", units: "kg" },
  });
  await page.unroute("**/_serverFn/**");
  // The workout takes input only once it shows the waiting change, so a
  // set finished while the page opens builds on it.
  await page.addInitScript(() => {
    const seen = { early: false, editable: false };
    Reflect.set(window, "__opening", seen);
    new MutationObserver(() => {
      const content = document.querySelector("main[data-slot=content]");
      const first = document.querySelector(
        'button[aria-label^="Goblet squat set 1, "]',
      );
      if (!content || !first || content.closest("[inert]")) return;
      seen.editable = true;
      if (first.getAttribute("aria-label") !== "Goblet squat set 1, done")
        seen.early = true;
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["inert", "aria-label"],
    });
  });
  // The server renders the workout without the waiting change.
  await page.reload();
  await page
    .getByRole("button", { name: "Goblet squat set 2 complete", exact: true })
    .click();
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  expect(await page.evaluate(() => Reflect.get(window, "__opening"))).toEqual({
    early: false,
    editable: true,
  });
  const saved = await workoutData(page, workoutId);
  expect(saved.notes).toBe("Recovered note");
  expect(saved.exercises[0]?.sets[0]?.done).toBe(true);
  expect(saved.exercises[0]?.sets[1]?.done).toBe(true);
  expect(await storedTypedValues(page, key)).toEqual({});
});

test("after a reload, a workout kept only on this device opens", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await expect(status).not.toHaveText("Loading…");
  // Fitness can't be reached, so the new workout waits on this device.
  await page.route("**/_serverFn/**", (route) => route.abort());
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  await expect(status).toHaveText("Needs attention");
  await page.unroute("**/_serverFn/**");
  await page.addInitScript(() => {
    const seen = { unavailable: false };
    Reflect.set(window, "__workout", seen);
    new MutationObserver(() => {
      if (document.body?.textContent?.includes("Workout unavailable"))
        seen.unavailable = true;
    }).observe(document, { subtree: true, childList: true });
  });
  // The server renders the page without the workout.
  await page.reload();
  await expect(
    page.getByRole("button", {
      name: "Goblet squat set 1 complete",
      exact: true,
    }),
  ).toBeVisible();
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  expect(await page.evaluate(() => Reflect.get(window, "__workout"))).toEqual({
    unavailable: false,
  });
});

test("after a reload, values typed for a workout survive a finished copy from another device", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const status = page.locator("[data-slot=sync-state]");
  // A finished set waits on this device, with a note typed before the tab
  // closed.
  await page.route("**/_serverFn/**", (route) => route.abort());
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(status).toHaveText("Needs attention");
  await keepTypedValues(page, key, {
    notes: { text: "Recovered note", base: "", units: "kg" },
  });
  // Meanwhile another device skipped every set and finished the workout.
  await withDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data || jsonb_build_object('finishedAt', '2026-01-05T10:00:00.000Z'::text), '{exercises}', (SELECT jsonb_agg(jsonb_set(e, '{sets}', (SELECT jsonb_agg(s || '{"skipped": true}'::jsonb) FROM jsonb_array_elements(e->'sets') s))) FROM jsonb_array_elements(data->'exercises') e)) WHERE owner_id=${owner} AND id=${workoutId}`,
  );
  await page.unroute("**/_serverFn/**");
  // The server renders the finished copy; the page opens from this
  // device's unfinished one and keeps the typed note.
  await page.reload();
  await expect(page.getByLabel("Session notes")).toHaveValue("Recovered note");
  // The note stays on this device, typed or with the changes waiting, while
  // the conflict waits for a choice.
  await page.waitForTimeout(1000);
  expect(
    await page.evaluate(() => JSON.stringify(Object.values(localStorage))),
  ).toContain("Recovered note");
});

test("after a reload, a run kept only on this device opens for editing", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await page.goto("/run?date=2026-01-06");
  await expect(status).toHaveText("Saved");
  // Fitness can't be reached, so the run waits on this device.
  await page.route("**/_serverFn/**", (route) => route.abort());
  await page.getByLabel("Duration · minutes").fill("25");
  await page.getByLabel("Distance · km").fill("4");
  await page.getByRole("button", { name: "Save run", exact: true }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  await expect(status).toHaveText("Needs attention");
  await page
    .getByRole("link", { name: "Edit Easy run on Tue 6 Jan 2026" })
    .click();
  await expect(page).toHaveURL(/runId=/);
  await page.unroute("**/_serverFn/**");
  await page.addInitScript(() => {
    const seen = { unavailable: false };
    Reflect.set(window, "__run", seen);
    new MutationObserver(() => {
      if (document.body?.textContent?.includes("Run unavailable"))
        seen.unavailable = true;
    }).observe(document, { subtree: true, childList: true });
  });
  // Fitness doesn't have the run, so it opens from this device's copy.
  await page.reload();
  await expect(page.getByLabel("Duration · minutes")).toHaveValue("25");
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  expect(await page.evaluate(() => Reflect.get(window, "__run"))).toEqual({
    unavailable: false,
  });
  expect((await records(page)).some((r) => r.data.kind === "run")).toBe(true);
});

/** Opens a run plan step's Edit step sheet by the step's name. */
async function editRunStep(page: Page, name: string) {
  await page
    .getByRole("button", { name: new RegExp(`^${name}, .*Edit step$`) })
    .first()
    .click();
  return page.getByRole("dialog", { name: "Edit step" });
}

test("after a reload, a run plan edit builds on the change waiting on this device", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  const date = "2027-03-02";
  const url = `/run?date=${date}&editPlan=true`;
  const save = page.getByRole("button", { name: "Save run plan", exact: true });
  const done = page.getByRole("button", { name: "Done", exact: true });
  await page.goto(url);
  await page.getByLabel("Run name", { exact: true }).fill("Synthetic tempo");
  await page.getByRole("button", { name: "Add Easy", exact: true }).click();
  let sheet = await editRunStep(page, "Easy");
  await sheet.getByLabel("Step name").fill("Steady");
  await sheet.getByRole("radio", { name: "Time" }).click();
  await sheet.getByLabel(/^Seconds/).fill("600");
  await done.click();
  await save.click();
  await expect(status).toHaveText("Saved");
  // Fitness takes no changes, so a longer step waits on this device. The
  // page still loads the account.
  await page.route("**/_serverFn/**", (route) => {
    const [, id = ""] = route.request().url().split("/_serverFn/");
    const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
    return name.includes('"save_createServerFn_handler"')
      ? route.abort()
      : route.fallback();
  });
  await page.goto(url);
  sheet = await editRunStep(page, "Steady");
  await expect(sheet.getByLabel(/^Seconds/)).toHaveValue("600");
  await sheet.getByLabel(/^Seconds/).fill("900");
  await done.click();
  await save.click();
  await expect(status).toHaveText("Needs attention");
  await page.unroute("**/_serverFn/**");
  // The server renders the plan without the waiting change; the form opens
  // with it, and a rename keeps it.
  await page.goto(url);
  await expect(
    page.getByRole("button", { name: /^Steady, 15 min, No pace\. Edit step$/ }),
  ).toBeVisible();
  await page.getByLabel("Run name", { exact: true }).fill("Synthetic renamed");
  await save.click();
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  const settings = (await records(page)).flatMap((r) =>
    r.data.kind === "settings" ? [r.data] : [],
  )[0];
  const run = settings?.dayPlans?.[date]?.run;
  expect(run?.name).toBe("Synthetic renamed");
  expect(run?.steps[0]?.target).toBe(900);
});

test("a one-step run plan lists its step once", async ({ page }) => {
  const date = "2027-03-16";
  await page.goto(`/run?date=${date}&editPlan=true`);
  await page.getByLabel("Run name", { exact: true }).fill("Synthetic easy");
  await page.getByRole("button", { name: "Add Easy", exact: true }).click();
  await page
    .getByRole("button", { name: "Save run plan", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.goto(`/run?date=${date}`);
  const steps = page.locator("[data-slot=run-steps-block]");
  const rows = steps.locator("[data-slot=run-group-list] li");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Easy");
  // With one step there is nothing to pick, so neither the bar nor the row
  // is a button and no step popover appears.
  await expect(steps.getByRole("button")).toHaveCount(0);
  await expect(steps.locator("[data-slot=run-timeline-popover]")).toHaveCount(
    0,
  );
});

test("a run plan built from blocks saves each rep and opens as a repeat again", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  const date = "2027-03-09";
  const url = `/run?date=${date}&editPlan=true`;
  await page.goto(url);
  await page.getByLabel("Run name", { exact: true }).fill("Synthetic reps");
  for (const block of ["Warm up", "Repeat", "Cool down"])
    await page
      .getByRole("button", { name: `Add ${block}`, exact: true })
      .click();
  await expect(page.locator("[data-slot=run-plan-formula]")).toHaveText(
    "Warm up 10 min → 4 × Fast 1 min, recovery 1 min between → Cool down 5 min",
  );
  // The count changes every rep, and Alt with an arrow moves a step into the repeat.
  await page.getByRole("button", { name: "Fewer reps", exact: true }).click();
  await page
    .getByRole("button", { name: /^Cool down, .*Edit step$/ })
    .press("Alt+ArrowUp");
  await expect(
    page.getByText("Cool down, in Repeat, position 3"),
  ).toBeAttached();
  await page
    .getByRole("button", { name: /^Cool down, .*Edit step$/ })
    .press("Alt+ArrowDown");
  // Move repeat up and down move the whole repeat, and focus stays on the
  // button pressed, which turns off at the top of the plan.
  const repeatUp = page.locator(
    "[data-slot=run-plan-repeat] [data-move-repeat=up]",
  );
  await expect(repeatUp).toHaveAccessibleName(
    "Move repeat up, Repeat, position 2, 3 times, Fast, Recovery",
  );
  await repeatUp.click();
  await expect(page.getByText("Repeat, position 1")).toBeAttached();
  await expect(repeatUp).toBeFocused();
  await expect(repeatUp).toHaveAttribute("aria-disabled", "true");
  await expect(repeatUp).toHaveAccessibleName(
    /^Move repeat up, Repeat, position 1, /,
  );
  await page
    .getByRole("button", { name: /^Move repeat down, Repeat, position 1, / })
    .click();
  await expect(page.getByText("Repeat, position 2")).toBeAttached();
  await expect(page.locator("[data-slot=run-plan-formula]")).toHaveText(
    /^Warm up 10 min → 3 × Fast 1 min/,
  );
  // A block dragged from Add a block lands where the line shows.
  const easy = page.getByRole("button", { name: "Add Easy", exact: true });
  // Below the sticky overview, with the top of the plan in view too.
  await easy.evaluate((element) =>
    window.scrollTo({
      top: element.getBoundingClientRect().top + window.scrollY - 300,
      behavior: "instant",
    }),
  );
  const chip = await easy.boundingBox();
  const top = await page
    .locator("[data-slot=run-plan-lane] [data-drop]")
    .first()
    .boundingBox();
  if (!chip || !top) throw new Error("The blocks aren't on screen.");
  const formula = page.locator("[data-slot=run-plan-formula]");
  const before = await formula.textContent();
  // Escape cancels a drag, and releasing over the block afterwards adds nothing.
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.mouse.down();
  await page.mouse.move(top.x + 40, top.y + top.height / 2, { steps: 8 });
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2, {
    steps: 8,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByText("Move cancelled.")).toBeAttached();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(formula).toHaveText(before ?? "");
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.mouse.down();
  await page.mouse.move(top.x + 40, top.y + top.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("[data-slot=run-plan-formula]")).toHaveText(
    /^Easy 1 km → Warm up 10 min → 3 × Fast 1 min/,
  );
  const sheet = await editRunStep(page, "Fast");
  await expect(sheet.getByText("Changes apply to every rep.")).toBeVisible();
  await sheet.getByLabel(/^Seconds/).fill("90");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page
    .getByRole("button", { name: "Save run plan", exact: true })
    .click();
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  const settings = (await records(page)).flatMap((r) =>
    r.data.kind === "settings" ? [r.data] : [],
  )[0];
  expect(
    settings?.dayPlans?.[date]?.run?.steps.map(
      (step) => `${step.name} ${step.target}`,
    ),
  ).toEqual([
    "Easy 1000",
    "Warm up 600",
    "Fast 90",
    "Recovery 60",
    "Fast 90",
    "Recovery 60",
    "Fast 90",
    "Cool down 300",
  ]);
  // Fitness stores contract 12, so the plan keeps its repeat.
  expect(settings?.dayPlans?.[date]?.run?.repeats).toEqual([
    { first: 2, length: 2, count: 3, skipLast: true },
  ]);
  await page.goto(url);
  await expect(
    page.getByRole("group", { name: "Repeat, 3 times", exact: true }),
  ).toBeVisible();
  const skip = page.getByLabel(/^Skip the last recovery/);
  await expect(skip).toBeChecked();
  // A repeat that plays once plays every step, so the choice stays hidden.
  const fewer = page.getByRole("button", { name: "Fewer reps", exact: true });
  await fewer.click();
  await fewer.click();
  await expect(skip).toHaveCount(0);
  await page.getByRole("button", { name: "More reps", exact: true }).click();
  await expect(skip).toBeChecked();
});

test.describe("while Fitness stores contract 11", () => {
  // The raise sets the contract and its floor back to the newest, as every
  // run's setup does, so a run stopped before this hook leaves nothing
  // lowered for the next one. Hooks run after a test times out too.
  test.afterEach(async () => {
    const pool = await testDatabase();
    try {
      await raiseStored(pool, appContract, null);
    } finally {
      await pool.end();
    }
  });

  test("a run plan with a repeat saves every rep as steps", async ({
    page,
  }) => {
    // Only tests lower the stored contract: with its forward-only trigger
    // off, and with the floor the last raise set moved to match.
    await withTestDatabase(async (sql) => {
      const table = relationName(sql, "fitness_records_contract");
      const floor = relationName(sql, "fitness_contract_floor");
      await sql.unsafe(
        `ALTER TABLE ${table} DISABLE TRIGGER fitness_contract_forward`,
      );
      await sql.unsafe(
        `CREATE OR REPLACE FUNCTION ${floor}() RETURNS integer LANGUAGE sql IMMUTABLE RETURN 11`,
      );
      await sql`UPDATE ${sql.unsafe(table)} SET contract = 11`;
      await sql.unsafe(
        `ALTER TABLE ${table} ENABLE TRIGGER fitness_contract_forward`,
      );
    });
    const status = page.locator("[data-slot=sync-state]");
    const date = "2027-03-16";
    const url = `/run?date=${date}&editPlan=true`;
    await page.goto(url);
    await expect(status).toHaveText("Saved");
    await page.getByLabel("Run name", { exact: true }).fill("Synthetic reps");
    await page.getByRole("button", { name: "Add Repeat", exact: true }).click();
    await expect(page.locator("[data-slot=run-plan-formula]")).toHaveText(
      "4 × Fast 1 min, recovery 1 min between",
    );
    await page
      .getByRole("button", { name: "Save run plan", exact: true })
      .click();
    // Fitness accepts the plan, so nothing waits or is refused.
    await expect(status).toHaveText("Saved", { timeout: 20000 });
    const settings = (await records(page)).flatMap((r) =>
      r.data.kind === "settings" ? [r.data] : [],
    )[0];
    const run = settings?.dayPlans?.[date]?.run;
    expect(run?.steps.map((step) => step.name)).toEqual([
      "Fast",
      "Recovery",
      "Fast",
      "Recovery",
      "Fast",
      "Recovery",
      "Fast",
    ]);
    expect(run?.repeats).toBeUndefined();
    // Opened again, the plan plays the same steps, each on its own.
    await page.goto(url);
    await expect(page.locator("[data-slot=run-plan-formula]")).toHaveText(
      /^Fast 1 min → Recovery 1 min → Fast 1 min/,
    );
    await expect(page.getByRole("group", { name: /^Repeat, / })).toHaveCount(0);
  });
});

test("history corrects, removes and restores workouts without changing the original, and edits runs", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const sets = page.getByRole("button", { name: / set \d+ complete$/ });
  while ((await sets.count()) > 0) await sets.first().click();
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 20000,
  });
  const original = await workoutData(page, workoutId);
  const label = "Strength A on Mon 5 Jan 2026";
  await page.getByRole("button", { name: `Correct ${label}` }).click();
  await expect(
    page.getByRole("heading", { name: "Correct Strength A" }),
  ).toBeVisible();
  await page
    .getByRole("spinbutton", { name: /^Goblet squat set 1 weight(,|$)/ })
    .fill("4");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByText("Enter a short reason for the correction."),
  ).toBeVisible();
  await page
    .getByLabel("Reason for correction")
    .fill("Entered the wrong weight");
  // Leaving with unsaved correction changes asks first.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(/\/history/);
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const selected = page.locator(
    "[data-slot=history-entry] button[aria-expanded=true]",
  );
  await expect(selected).toHaveAttribute("aria-label", /, corrected$/);
  await expect(page.locator("[data-slot=history-detail]")).toContainText(
    "4 kg × 8 reps",
  );
  let all = await records(page);
  expect(all.find((record) => record.id === workoutId)?.data).toEqual(original);
  expect(
    all.filter((record) => record.data.kind === "workoutCorrection"),
  ).toHaveLength(1);
  // Restore the original.
  await page
    .getByRole("button", { name: `Restore original results for ${label}` })
    .click();
  await answer(page, "Restore");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(selected).not.toHaveAttribute("aria-label", /corrected/);
  // Remove, then restore from Removed workouts.
  await page.getByRole("button", { name: `Remove ${label}` }).click();
  await answer(page, "Cancel");
  await expect(
    page.getByRole("list", { name: "Removed workouts" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: `Remove ${label}` }).click();
  await answer(page, "Remove");
  await expect(
    page.getByRole("list", { name: "Removed workouts" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.goto("/?date=2026-01-05");
  await expect(
    page.getByRole("link", {
      name: "Mon 5 Jan 2026, Strength A, not recorded",
    }),
  ).toBeVisible();
  await page.goto("/history");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.getByRole("button", { name: `Restore ${label}` }).click();
  await answer(page, "Restore");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  all = await records(page);
  expect(all.find((record) => record.id === workoutId)?.data).toEqual(original);
  expect(all.some((record) => record.data.kind === "workoutCorrection")).toBe(
    false,
  );
  await page.goto("/?date=2026-01-05");
  await page
    .getByRole("link", { name: /^Mon 5 Jan 2026, Strength A, done(, |$)/ })
    .click();
  await page
    .getByRole("link", { name: "View results for Strength A", exact: true })
    .click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-05/);
  // Runs can be edited and removed.
  await page.goto("/run?date=2026-01-06");
  await page.getByLabel("Duration · minutes").fill("25");
  await page.getByLabel("Distance · km").fill("4");
  await page.getByRole("button", { name: "Save run", exact: true }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  const run = "Easy run on Tue 6 Jan 2026";
  await page.getByRole("link", { name: `Edit ${run}` }).click();
  // Editing from History goes back to History, not the week.
  await expect(
    page.getByRole("link", { name: "Back to History", exact: true }),
  ).toHaveAttribute("href", /^\/history\?date=2026-01-06#result-/);
  await page.getByLabel("Duration · minutes").fill("30");
  await page.getByRole("button", { name: "Save run changes" }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06#result-/);
  const runDetail = page.locator("[data-slot=history-detail]", {
    hasText: "Easy run",
  });
  await expect(runDetail).toContainText("30:00");
  await expect(runDetail).toContainText("4 km");
  await page.getByRole("button", { name: `Remove ${run}` }).click();
  await answer(page, "Remove");
  await expect(runDetail).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect((await records(page)).some((r) => r.data.kind === "run")).toBe(false);
});

test("history's Tab order goes from the selected session into its detail and Shift+Tab comes back", async ({
  page,
}) => {
  await startPastWorkout(page);
  const sets = page.getByRole("button", { name: / set \d+ complete$/ });
  while ((await sets.count()) > 0) await sets.first().click();
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-05/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 20000,
  });
  await page.goto("/run?date=2026-01-06");
  await page.getByLabel("Duration · minutes").fill("25");
  await page.getByLabel("Distance · km").fill("4");
  await page.getByRole("button", { name: "Save run", exact: true }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const rows = page.locator("[data-slot=history-entry] > button");
  await expect(rows).toHaveCount(2);
  const detail = page.locator("[data-slot=history-detail]");
  const inDetail = () =>
    detail.evaluate((element) => element.contains(document.activeElement));
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // From 1024px the detail is drawn beside the list.
    const list = await page.locator("[data-slot=history-list]").boundingBox();
    const pane = await detail.boundingBox();
    if (!list || !pane) throw Error("Missing layout");
    expect(pane.x).toBeGreaterThanOrEqual(list.x + list.width);
  }
  for (const index of [0, 1]) {
    const row = rows.nth(index);
    await row.focus();
    if ((await row.getAttribute("aria-expanded")) !== "true")
      await page.keyboard.press("Enter");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(row).toBeFocused();
    await page.keyboard.press("Tab");
    await expect.poll(inDetail).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await expect(row).toBeFocused();
    if (index > 0) continue;
    // After the detail's last action, Tab reaches the next session.
    await page.keyboard.press("Tab");
    for (let step = 0; step < 10 && (await inDetail()); step++)
      await page.keyboard.press("Tab");
    await expect(rows.nth(1)).toBeFocused();
  }
});

test("settings confirm saves, explain errors, warn before losing edits and export completely", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveTitle("Settings · byo.fitness");
  await expect(
    page.getByRole("link", { name: /Repeating week and routines/ }),
  ).toBeVisible();
  const goal = page.getByLabel("Goal", { exact: true });
  await goal.fill("Synthetic stronger goal");
  const save = page.getByRole("button", { name: "Save settings", exact: true });
  await save.click();
  await expect(
    page.locator("[data-slot=save-settings] [role=status]"),
  ).toHaveText("Settings saved.");
  await expect(save).toBeFocused();
  await page.getByLabel(/Dumbbell sizes/).fill("5, abc");
  await save.click();
  await expect(page.locator("#dumbbell-error")).toContainText(
    "Enter dumbbell sizes as positive numbers separated by commas",
  );
  await expect(page.locator("[data-slot=settings-error]")).toBeFocused();
  await page.getByRole("button", { name: "Go to this setting" }).click();
  await expect(page.getByLabel(/Dumbbell sizes/)).toBeFocused();
  await page.getByLabel(/Dumbbell sizes/).fill("5, 7.5");
  // Unsaved changes ask before leaving.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByLabel(/Dumbbell sizes/)).toHaveValue("5, 7.5");
  await save.click();
  await expect(
    page.locator("[data-slot=save-settings] [role=status]"),
  ).toHaveText("Settings saved.");
  await page.getByRole("link", { name: /Repeating week and routines/ }).click();
  await expect(page).toHaveTitle("Repeating week · byo.fitness");
  await expect(page.getByText(/Strength days take turns/)).toBeVisible();
  await page
    .locator(
      "[data-slot=routine-editor] > .bent-disclosure > .bent-disclosure-trigger",
    )
    .first()
    .click();
  const routine = page.locator("[data-slot=routine-editor]").first();
  await routine.getByRole("button", { name: /^Add an exercise/ }).click();
  await expect(
    page.getByRole("menuitem", {
      name: /Goblet squat · already in this routine/,
    }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await routine
    .getByRole("button", {
      name: "Move up (2. Flat dumbbell bench press, Strength A, routine 1)",
    })
    .click();
  await expect(routine.locator("legend").first()).toHaveText(
    "1. Flat dumbbell bench press",
  );
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(page).toHaveURL(/\/food/);
  // A failed export does not save a partial file.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  // The reply keeps its headers, which name the account, and loses the end
  // of its body.
  await page.route("**/api/export", async (route) =>
    route.fulfill({
      response: await withoutDetails(route.fetch()),
      contentType: "application/json",
      body: '{"records":[',
    }),
  );
  let downloaded = false;
  page.on("download", () => {
    downloaded = true;
  });
  await page
    .getByRole("button", { name: "Export account data and photos" })
    .click();
  await expect(page.locator("[data-slot=settings-error]")).toContainText(
    "Export did not finish. No file was saved.",
  );
  expect(downloaded).toBe(false);
  await page.unroute("**/api/export");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export account data and photos" })
    .click();
  expect((await download).suggestedFilename()).toBe("fitness-export.json");
});

test("food entries can be edited and removed, and the body chart labels recorded values", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Food", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  await chooseDate(page, "2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await expect(
    page.getByText("No food recorded for this date.", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Meal or snack").fill("Synthetic oats");
  await page.getByLabel("Calories · kcal").fill("350.5");
  await page.getByLabel("Protein · g", { exact: true }).fill("12");
  await page.getByLabel("Add to Saved meals").check();
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(
    page.getByText("Added Synthetic oats for Mon 5 Jan 2026."),
  ).toBeVisible();
  await expect(page.locator("[data-slot=list-row]")).toContainText("351 kcal");
  await expect(page.locator("[data-slot=list-row]")).toContainText(
    "12 g protein",
  );
  // Hovering a day of the seven-day chart shows its totals, and each day's
  // link describes them for screen readers.
  await expect(
    page.getByRole("link", { name: "Mon 5 Jan 2026: 351 kcal" }),
  ).toHaveAccessibleDescription(
    /^Mon 5 Jan 2026: Calories 351 kcal, Target \d+ kcal, (Left|Over) \d+ kcal, Protein 12 g\.$/,
  );
  // The totals show below the days, for the day shown until another is
  // hovered or focused, so they never cover a day.
  const dayCard = page.locator("[data-slot=food-side] [data-slot=chart-card]");
  await expect(dayCard).toContainText("Mon 5 Jan 2026");
  await expect(dayCard).toContainText("351 kcal");
  await expect(dayCard).toContainText("12 g");
  const firstDay = page.locator("[data-slot=day-strip] li").first();
  await firstDay.hover();
  await expect(dayCard).toContainText("Tue 30 Dec 2025");
  const strip = await page.locator("[data-slot=day-strip]").boundingBox();
  const card = await dayCard.boundingBox();
  expect(card && strip && card.y >= strip.y + strip.height).toBe(true);
  // The totals stay while the pointer moves onto them; Escape returns to the
  // day shown, and so does moving the pointer off the days.
  await dayCard.hover();
  await expect(dayCard).toContainText("Tue 30 Dec 2025");
  await page.keyboard.press("Escape");
  await expect(dayCard).toContainText("Mon 5 Jan 2026");
  await firstDay.hover();
  await expect(dayCard).toContainText("Tue 30 Dec 2025");
  await page.getByLabel("Meal or snack").hover();
  await expect(dayCard).toContainText("Mon 5 Jan 2026");
  await page.getByLabel("Meal or snack").fill("synthetic oats");
  await page.getByLabel("Calories · kcal").fill("350.5");
  await page.getByLabel("Protein · g", { exact: true }).fill("12");
  await page.getByLabel("Add to Saved meals").check();
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(
    page.getByText("It is already in Saved meals.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /^Add saved meal \d+: Synthetic oats to /,
    }),
  ).toHaveCount(1);
  // Meals whose names read the same carry their place in their actions.
  // Their order follows the save, so the test finds each meal by its row.
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(
    page.getByRole("button", { name: /^Edit synthetic oats, [12] of 2$/i }),
  ).toHaveCount(2);
  const lowercase = page.locator("[data-slot=list-row]", {
    hasText: /synthetic oats/,
  });
  await lowercase
    .getByRole("button", { name: /^Edit synthetic oats, [12] of 2$/ })
    .click();
  await expect(page.getByLabel("Meal or snack")).toBeFocused();
  await page.getByLabel("Calories · kcal").fill("300");
  await page.getByRole("button", { name: "Save food changes" }).click();
  await expect(
    page.locator("[data-slot=list-row]", { hasText: /synthetic oats/ }),
  ).toContainText("300 kcal");
  await lowercase
    .getByRole("button", { name: /^Remove synthetic oats, [12] of 2$/ })
    .click();
  await answer(page, "Cancel");
  await expect(
    page.locator("[data-slot=list-row]", { hasText: /synthetic oats/ }),
  ).toHaveCount(1);
  await lowercase
    .getByRole("button", { name: /^Remove synthetic oats, [12] of 2$/ })
    .click();
  await answer(page, "Remove");
  await expect(
    page.locator("[data-slot=list-row]", { hasText: /synthetic oats/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Remove Synthetic oats", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await openBodyweight(page);
  for (const [date, kg] of [
    ["2026-01-05", "70.25"],
    ["2026-01-06", "71.2"],
  ]) {
    await page.getByLabel("Date (weigh-in)", { exact: true }).fill(date);
    await page.getByLabel("Weight · kg", { exact: true }).fill(kg);
    await page.getByRole("button", { name: "Save weigh-in" }).click();
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  }
  await expect(page.locator("[data-slot=big-number]")).toHaveText("70.7 kg");
  const chart = page.locator("[data-slot=weight-chart]");
  await expect(chart).toContainText("High 71.2 kg");
  await expect(chart).toContainText("Low 70.3 kg");
  await expect(chart).toContainText("Mon 5 Jan");
  await expect(chart).toContainText("Tue 6 Jan");
  // Hovering shows the nearest weigh-in, and Escape hides it with focus
  // elsewhere.
  const weightCard = page.locator(
    "[data-slot=chart-frame] [data-slot=chart-card]",
  );
  await chart.hover({ position: { x: 2, y: 100 } });
  await expect(weightCard).toContainText("Mon 5 Jan 2026");
  await expect(weightCard).toContainText("70.3 kg");
  await expect(weightCard).toContainText("Average of 1");
  await page.keyboard.press("Escape");
  await expect(weightCard).toHaveCount(0);
  // The chart's slider moves between weigh-ins and reads each one.
  const weighIns = page.getByRole("slider", { name: "Weigh-in chart" });
  await expect(weighIns).toHaveAttribute("aria-valuetext", "No point selected");
  await weighIns.focus();
  await page.keyboard.press("End");
  await expect(weightCard).toContainText("Tue 6 Jan 2026");
  await expect(weightCard).toContainText("Average of 2");
  await expect(weightCard).toContainText("70.7 kg");
  await expect(weightCard).toContainText("Since Mon 5 Jan");
  await expect(weightCard).toContainText("+1.0 kg");
  await expect(weighIns).toHaveAttribute(
    "aria-valuetext",
    "Tue 6 Jan 2026: Weigh-in 71.2 kg, Average of 2 70.7 kg, Since Mon 5 Jan +1.0 kg.",
  );
  await expect(weighIns).toHaveAttribute("aria-valuenow", "2");
  await page.keyboard.press("Home");
  await expect(weightCard).toContainText("Mon 5 Jan 2026");
  await page.keyboard.press("Escape");
  await expect(weightCard).toHaveCount(0);
  await page.getByText("All weigh-ins", { exact: true }).click();
  await expect(
    page.locator("[data-slot=list-row]").getByText("70.25 kg", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Remove weigh-in Tue 6 Jan 2026" })
    .click();
  await answer(page, "Remove");
  await expect(chart).not.toContainText("High 71.2 kg");
});

test("recovered weights keep the units they were typed in when units change elsewhere", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const first = page.getByRole("spinbutton", {
    name: /^Goblet squat set 1 weight(,|$)/,
  });
  const second = page.getByRole("spinbutton", {
    name: /^Goblet squat set 2 weight(,|$)/,
  });
  // Both sets start from a saved weight of zero.
  await first.fill("0");
  await second.fill("0");
  await page.locator("h1").click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const zero = await workoutData(page, workoutId);
  expect(zero.exercises[0]?.sets[0]?.loadKg).toBe(0);
  expect(zero.exercises[0]?.sets[1]?.loadKg).toBe(0);
  // 10 kg was typed before the tab closed. The units then change to lb.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await keepTypedValues(page, key, {
    "0:0:loadKg": { text: "10", base: "0", units: "kg" },
  });
  await setUnits(page, "Pounds");
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await workoutData(page, workoutId)).exercises[0]?.sets[0]?.loadKg,
    )
    .toBe(10);
  await expect(first).toHaveValue("22.05");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // 22 lb was typed before the tab closed. The units then change to kg.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await keepTypedValues(page, key, {
    "0:1:loadKg": { text: "22", base: "0", units: "lb" },
  });
  await setUnits(page, "Kilograms");
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await workoutData(page, workoutId)).exercises[0]?.sets[1]?.loadKg,
    )
    .toBeCloseTo(9.979, 3);
  await expect(second).toHaveValue("9.98");
  await expect(first).toHaveValue("10");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // Values kept without units save other fields and hold the weight.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  const before = await workoutData(page, workoutId);
  const legacy = `bent:fitness:inputs:v1:${owner}:${workoutId}`;
  await keepTypedValues(page, legacy, {
    "0:0:value": {
      text: "7",
      base: String(before.exercises[0]?.sets[0]?.value),
    },
    "0:1:loadKg": { text: "12", base: "9.98" },
  });
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await expect(
    page.getByText("Confirm it is in kg, then leave the set to save it.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(second).toHaveValue("12");
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect
    .poll(
      async () =>
        (await workoutData(page, workoutId)).exercises[0]?.sets[0]?.value,
    )
    .toBe(7);
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[1]?.loadKg,
  ).toBeCloseTo(9.979, 3);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), legacy),
  ).toBeNull();
  expect(await storedTypedValues(page, key)).toEqual({
    "0:1:loadKg": { text: "12", base: null, units: null },
  });
  // Leaving the set confirms the weight in the units shown beside it.
  await second.focus();
  await page.locator("h1").click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[1]?.loadKg,
  ).toBe(12);
});

test("sections open offline on their first visit and typed workout values save after reconnecting", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const status = page.locator("[data-slot=sync-state]");
  // A value kept only in this page shows the app was not reloaded.
  await page.evaluate(() => Reflect.set(window, "fitnessVisit", "open"));
  const weight = page.getByRole("spinbutton", {
    name: /^Goblet squat set 1 weight(,|$)/,
  });
  await weight.fill("9");
  await expect(status).toHaveText("Unsaved input on device");
  await page.context().setOffline(true);
  await expect(status).toHaveText("Offline · pending on device");
  // The longest save status fits without widening the page.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  const sections = [
    { nav: "Main navigation", name: "Progress", heading: "Progress" },
    { nav: "Page sections", name: "Strength", heading: "Progress" },
    { nav: "Page sections", name: "Bodyweight", heading: "Bodyweight" },
    { nav: "Main navigation", name: "Exercises", heading: "Exercises" },
    { nav: "Main navigation", name: "Food", heading: "Food" },
    { nav: "Main navigation", name: "Week", heading: "Week" },
  ];
  // The workout takes over the top bar, so leave it through its back link.
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  for (const { nav, name, heading } of sections) {
    await page
      .getByRole("navigation", { name: nav })
      .getByRole("link", { name, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: heading, exact: true }),
    ).toBeVisible();
  }
  expect(await page.evaluate(() => Reflect.get(window, "fitnessVisit"))).toBe(
    "open",
  );
  for (let step = 0; step <= sections.length; step++) await page.goBack();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  await expect(weight).toHaveValue("9");
  expect(await page.evaluate(() => Reflect.get(window, "fitnessVisit"))).toBe(
    "open",
  );
  await page.context().setOffline(false);
  await expect(status).toHaveText("Saved");
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[0]?.loadKg,
  ).toBe(9);
});

test("food edits keep typed changes when another tab changes or removes the entry", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await page.goto("/food?date=2026-01-05");
  await page.getByLabel("Meal or snack").fill("Synthetic breakfast");
  await page.getByLabel("Calories · kcal").fill("550");
  await page.getByLabel("Protein · g", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(status).toHaveText("Saved");
  const meals = async () =>
    (await records(page)).flatMap((record) =>
      record.data.kind === "meal" ? [{ ...record.data, id: record.id }] : [],
    );
  const originalId = (await meals())[0]?.id;
  if (!originalId) throw Error("Missing synthetic meal");
  const other = await openSecondTab(page, "/food?date=2026-01-05");
  // This tab changes only the name.
  await page
    .getByRole("button", { name: "Edit Synthetic breakfast", exact: true })
    .click();
  await page.getByLabel("Meal or snack").fill("Local breakfast edit");
  // The other tab changes the calories.
  await other
    .getByRole("button", { name: "Edit Synthetic breakfast", exact: true })
    .click();
  await other.getByLabel("Calories · kcal").fill("777");
  await other.getByRole("button", { name: "Save food changes" }).click();
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const conflict = page.locator("[data-slot=edit-conflict]");
  await expect(conflict).toContainText("changed on another device");
  await expect(conflict).toContainText(
    "Synthetic breakfast · 777 kcal · 30g protein",
  );
  await expect(page.getByLabel("Meal or snack")).toHaveValue(
    "Local breakfast edit",
  );
  await expect(page.getByLabel("Calories · kcal")).toHaveValue("550");
  await expect(
    page.getByRole("button", { name: "Save food changes" }),
  ).toBeDisabled();
  expect((await meals())[0]).toMatchObject({
    name: "Synthetic breakfast",
    calories: 777,
  });
  // Loading the saved version replaces the typed values.
  await page.getByRole("button", { name: "Load saved version" }).click();
  await expect(conflict).toHaveCount(0);
  await expect(page.getByLabel("Meal or snack")).toHaveValue(
    "Synthetic breakfast",
  );
  await expect(page.getByLabel("Calories · kcal")).toHaveValue("777");
  // Keeping typed changes over a newer version is a deliberate choice.
  await page.getByLabel("Meal or snack").fill("Local breakfast edit");
  await other
    .getByRole("button", { name: "Edit Synthetic breakfast", exact: true })
    .click();
  await other.getByLabel("Protein · g", { exact: true }).fill("31");
  await other.getByRole("button", { name: "Save food changes" }).click();
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(conflict).toContainText("777 kcal · 31g protein");
  await page.getByRole("button", { name: "Save my changes instead" }).click();
  await expect(
    page.getByText("Updated Local breakfast edit for Mon 5 Jan 2026."),
  ).toBeVisible();
  await expect(status).toHaveText("Saved");
  expect(await meals()).toEqual([
    expect.objectContaining({
      id: originalId,
      name: "Local breakfast edit",
      calories: 777,
      protein: 30,
    }),
  ]);
  // A removed entry stays removed unless its changes are saved as new food.
  await page
    .getByRole("button", { name: "Edit Local breakfast edit", exact: true })
    .click();
  await page.getByLabel("Calories · kcal").fill("600");
  await other
    .getByRole("button", { name: "Remove Local breakfast edit", exact: true })
    .click();
  await answer(other, "Remove");
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(conflict).toContainText("was removed on another device");
  await expect(page.getByLabel("Calories · kcal")).toHaveValue("600");
  await expect(
    page.getByRole("button", { name: "Save food changes" }),
  ).toBeDisabled();
  expect(await meals()).toEqual([]);
  await page
    .getByRole("button", { name: "Save my changes as a new food" })
    .click();
  await expect(
    page.getByText("Added Local breakfast edit for Mon 5 Jan 2026."),
  ).toBeVisible();
  await expect(status).toHaveText("Saved");
  const saved = await meals();
  expect(saved).toEqual([
    expect.objectContaining({ name: "Local breakfast edit", calories: 600 }),
  ]);
  expect(saved[0]?.id).not.toBe(originalId);
  const [removed] = await withDatabase(
    (sql, t) => sql`SELECT deleted FROM ${t.records} WHERE id=${originalId}`,
  );
  expect(removed?.deleted).toBe(true);
  await other.close();
});

test("loading the cloud version preserves an open food edit and an unreadable draft", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await page.goto("/food?date=2026-01-05");
  await page.getByLabel("Meal or snack").fill("Synthetic lunch");
  await page.getByLabel("Calories · kcal").fill("500");
  await page.getByLabel("Protein · g", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(status).toHaveText("Saved");
  const meal = (await records(page)).find((r) => r.data.kind === "meal");
  if (!meal) throw Error("Missing synthetic meal");
  const owner = await ownerId(page);
  // A change queued offline, then the entry is opened again.
  await page.context().setOffline(true);
  await expect(status).toHaveText("Offline · pending on device");
  const edit = page.getByRole("button", {
    name: "Edit Synthetic lunch",
    exact: true,
  });
  await edit.click();
  await page.getByLabel("Calories · kcal").fill("510");
  await page.getByRole("button", { name: "Save food changes" }).click();
  await expect(page.locator("[data-slot=list-row]")).toContainText("510 kcal");
  await page.getByLabel("Meal or snack").fill("Pending snack");
  await page.getByLabel("Calories · kcal").fill("200");
  await page.getByLabel("Protein · g", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByText("Pending snack", { exact: true })).toBeVisible();
  await edit.click();
  await page.getByLabel("Meal or snack").fill("Offline lunch");
  // Another device saves the same entry first.
  await withDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{calories}', '999'), updated_at=now() WHERE owner_id=${owner} AND id=${meal.id}`,
  );
  await page.context().setOffline(false);
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toBeVisible();
  await page.evaluate(
    (prefix) => {
      const key = Object.keys(localStorage).find(
        (key) =>
          key.startsWith(prefix) &&
          localStorage.getItem(key)?.includes('"name":"Pending snack"'),
      );
      if (!key) throw Error("Missing synthetic snack draft.");
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, requested) {
        if (this === localStorage && requested === key)
          throw new DOMException(
            "Synthetic draft read failure",
            "InvalidStateError",
          );
        return getItem.call(this, requested);
      };
      window.addEventListener(
        "restore-draft-reads",
        () => {
          Storage.prototype.getItem = getItem;
        },
        { once: true },
      );
    },
    pendingPrefix(owner, 2),
  );
  const otherTab = await page.context().newPage();
  await otherTab.goto("/privacy");
  const hiddenDraftKey = await otherTab.evaluate(
    ({ prefix, meal }) => {
      const operationId = crypto.randomUUID();
      const key = prefix + operationId;
      localStorage.setItem(
        key,
        JSON.stringify({
          request: {
            operationId,
            id: meal.id,
            revision: meal.revision + 1,
            data: { ...meal.data, name: "Change in another tab" },
          },
          at: Date.now(),
        }),
      );
      return key;
    },
    { prefix: pendingPrefix(owner, 2), meal },
  );
  await otherTab.close();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "A saved draft could not be read." }),
  ).toBeVisible();
  const emptyDraftKey = await page.evaluate(
    (prefix) => {
      const key = prefix + crypto.randomUUID();
      localStorage.setItem(key, "");
      return key;
    },
    pendingPrefix(owner, 1),
  );
  await page
    .getByRole("button", { name: "Use cloud version for this record" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), hiddenDraftKey),
  ).toContain("Change in another tab");
  await page.evaluate((key) => localStorage.removeItem(key), emptyDraftKey);
  await page
    .getByRole("button", { name: "Use cloud version for this record" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "A saved draft could not be read." }),
  ).toBeVisible();
  await expect(page.getByText("Pending snack", { exact: true })).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), hiddenDraftKey),
  ).toBeNull();
  expect(
    (await records(page)).filter((r) => r.data.kind === "meal"),
  ).toHaveLength(1);
  const conflict = page.locator("[data-slot=edit-conflict]");
  await expect(conflict).toContainText("Synthetic lunch · 999 kcal");
  await expect(page.getByLabel("Meal or snack")).toHaveValue("Offline lunch");
  await expect(
    page.getByRole("button", { name: "Save food changes" }),
  ).toBeDisabled();
  await conflict.getByRole("button", { name: "Load saved version" }).click();
  await expect(page.getByLabel("Calories · kcal")).toHaveValue("999");
  await page
    .getByLabel("Meal or snack")
    .fill("Edit while storage is unreadable");
  await page.getByRole("button", { name: "Save food changes" }).click();
  await expect(page.getByLabel("Meal or snack")).toHaveValue(
    "Edit while storage is unreadable",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("restore-draft-reads")),
  );
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(status).toHaveText("Saved");
  const saved = await records(page);
  const stored = saved.find((r) => r.id === meal.id);
  expect(stored?.data).toMatchObject({
    name: "Synthetic lunch",
    calories: 999,
  });
  expect(saved.filter((r) => r.data.kind === "meal")).toHaveLength(2);
  expect(saved.map((r) => r.data)).toContainEqual(
    expect.objectContaining({ kind: "meal", name: "Pending snack" }),
  );
});

test("run edits keep typed changes when another tab changes or removes the run", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await page.goto("/run?date=2026-01-06");
  await page.getByLabel("Duration · minutes").fill("25");
  await page.getByLabel("Distance · km").fill("4");
  await page.getByRole("button", { name: "Save run", exact: true }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  await expect(status).toHaveText("Saved");
  const label = "Easy run on Tue 6 Jan 2026";
  await page.getByRole("link", { name: `Edit ${label}` }).click();
  await expect(page).toHaveURL(/runId=/);
  const runId = new URL(page.url()).searchParams.get("runId");
  await page.getByLabel("Notes").fill("Local note");
  const other = await openSecondTab(
    page,
    new URL(page.url()).pathname + new URL(page.url()).search,
  );
  await other.getByLabel("Duration · minutes").fill("40");
  await other.getByRole("button", { name: "Save run changes" }).click();
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const conflict = page.locator("[data-slot=edit-conflict]");
  await expect(conflict).toContainText("changed on another device");
  await expect(conflict).toContainText("Tue 6 Jan 2026 · 40 min · 4 km");
  await expect(page.getByLabel("Notes")).toHaveValue("Local note");
  await expect(page.getByLabel("Duration · minutes")).toHaveValue("25");
  await expect(
    page.getByRole("button", { name: "Save run changes" }),
  ).toBeDisabled();
  // The other tab removes the run.
  await other.getByRole("button", { name: `Remove ${label}` }).click();
  await answer(other, "Remove");
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(conflict).toContainText("was removed on another device");
  await expect(page.getByLabel("Notes")).toHaveValue("Local note");
  expect((await records(page)).some((r) => r.data.kind === "run")).toBe(false);
  await page
    .getByRole("button", { name: "Save my changes as a new run" })
    .click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  await expect(status).toHaveText("Saved");
  const runs = (await records(page)).filter((r) => r.data.kind === "run");
  expect(runs).toHaveLength(1);
  expect(runs[0]?.id).not.toBe(runId);
  expect(runs[0]?.data).toMatchObject({ minutes: 25, notes: "Local note" });
  await other.close();
});

test("correction saves explain unhandled sets and keep typed changes when the cloud version wins", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const status = page.locator("[data-slot=sync-state]");
  const workoutId = await startPastWorkout(page);
  const sets = page.getByRole("button", { name: / set \d+ complete$/ });
  while ((await sets.count()) > 0) await sets.first().click();
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await expect(status).toHaveText("Saved", { timeout: 20000 });
  const original = await workoutData(page, workoutId);
  const label = "Strength A on Mon 5 Jan 2026";
  const corrections = async () =>
    (await records(page)).flatMap((record) =>
      record.data.kind === "workoutCorrection"
        ? [{ ...record, data: record.data }]
        : [],
    );
  // A set with neither Done nor Skip explains the fix instead of saving.
  await page.getByRole("button", { name: `Correct ${label}` }).click();
  await page
    .getByRole("button", { name: "Goblet squat set 1 completed", exact: true })
    .click();
  await page
    .getByLabel("Reason for correction")
    .fill("Entered the wrong weight");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "Mark Goblet squat set 1 Done or Skip it before saving the correction.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Correct Strength A" }),
  ).toBeVisible();
  expect(await corrections()).toEqual([]);
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByText(`Saved corrected results for ${label}.`),
  ).toBeVisible();
  await expect(status).toHaveText("Saved");
  const [first] = await corrections();
  if (!first) throw Error("Missing synthetic correction");
  expect(first.revision).toBe(1);
  // The correction is edited offline, then opened again.
  await page.context().setOffline(true);
  await expect(status).toHaveText("Offline · pending on device");
  await page.getByRole("button", { name: `Correct ${label}` }).click();
  const weight = (set: number) =>
    page.getByRole("spinbutton", {
      name: new RegExp(`^Goblet squat set ${set} weight(,|$)`),
    });
  await weight(2).fill("5");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByText(`Saved corrected results for ${label}.`),
  ).toBeVisible();
  await page.getByRole("button", { name: `Correct ${label}` }).click();
  await expect(weight(2)).toHaveValue("5");
  await weight(1).fill("4.5");
  // Another device saves the same correction first.
  await withDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{reason}', '"Cloud reason"'), updated_at=now() WHERE id=${first.id}`,
  );
  await page.context().setOffline(false);
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Use cloud version for this record" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review the conflict" }),
  ).toHaveCount(0);
  const conflict = page.locator("[data-slot=edit-conflict]");
  await expect(conflict).toContainText("changed on another device");
  await expect(conflict).toContainText("Mon 5 Jan 2026 · Cloud reason");
  await expect(weight(1)).toHaveValue("4.5");
  await expect(
    page.getByRole("button", { name: "Save correction" }),
  ).toBeDisabled();
  await expect(status).toHaveText("Saved");
  let [stored] = await corrections();
  expect(stored?.revision).toBe(2);
  expect(stored?.data.reason).toBe("Cloud reason");
  expect(stored?.data.replacement?.exercises[0]?.sets[1]?.loadKg).toBe(0);
  // Loading the saved version replaces the typed values, then saving keeps
  // the cloud fields that were not edited.
  await page.getByRole("button", { name: "Load saved version" }).click();
  await expect(conflict).toHaveCount(0);
  await expect(weight(1)).toHaveValue("0");
  await expect(weight(2)).toHaveValue("0");
  await expect(page.getByLabel("Reason for correction")).toHaveValue(
    "Cloud reason",
  );
  await weight(1).fill("4.5");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByText(`Saved corrected results for ${label}.`),
  ).toBeVisible();
  await expect(status).toHaveText("Saved");
  [stored] = await corrections();
  expect(stored?.revision).toBe(3);
  expect(stored?.data.reason).toBe("Cloud reason");
  expect(stored?.data.replacement?.exercises[0]?.sets[0]?.loadKg).toBe(4.5);
  expect(stored?.data.replacement?.exercises[0]?.sets[1]?.loadKg).toBe(0);
  expect(await workoutData(page, workoutId)).toEqual(original);
  expect(failures).toEqual([]);
});

test("returning to invalid text after a cleanup failure never saves the abandoned number", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const before = await workoutData(page, workoutId);
  const reps = page.getByRole("spinbutton", {
    name: "Goblet squat set 1 reps",
    exact: true,
  });
  await reps.fill("");
  await page.evaluate((prefix) => {
    const original = Storage.prototype.removeItem;
    let failed = false;
    Storage.prototype.removeItem = function (key) {
      if (!failed && key.startsWith(`${prefix}:entry:`)) {
        failed = true;
        throw new DOMException("Storage is unavailable", "SecurityError");
      }
      return original.call(this, key);
    };
  }, key);
  await reps.fill("13");
  await expect(
    page.getByText("Typed values could not be kept on this device.", {
      exact: false,
    }),
  ).toBeVisible();
  // Return to the earlier invalid value without blurring or saving 13.
  await reps.fill("");
  await expect(
    page.getByText("Typed values could not be kept on this device.", {
      exact: false,
    }),
  ).toBeHidden();
  await page.reload();
  await expect(reps).toHaveValue("");
  await expect(reps).toHaveAttribute("aria-invalid", "true");
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[0]?.value,
  ).toBe(before.exercises[0]?.sets[0]?.value);
});

test("a partial migration failure cannot restore input after Skip", async ({
  page,
}, info) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const before = await workoutData(page, workoutId);
  await page.getByRole("link", { name: "Back to week", exact: true }).click();
  await keepTypedValues(page, key, {
    "0:0:value": {
      text: "",
      base: String(before.exercises[0]?.sets[0]?.value),
      units: "kg",
    },
    "0:1:value": {
      text: "",
      base: String(before.exercises[0]?.sets[1]?.value),
      units: "kg",
    },
  });
  await page.evaluate((prefix) => {
    const original = Storage.prototype.setItem;
    let appends = 0;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith(`${prefix}:entry:`) && ++appends === 2)
        throw new DOMException("Storage is full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  }, key);
  await page.getByRole("link", { name: "Resume workout", exact: true }).click();
  await page.getByLabel("Session notes").fill("Partial recovery");
  await expect(
    page.getByText("Typed values could not be kept on this device.", {
      exact: false,
    }),
  ).toBeVisible();
  for (const set of [1, 2])
    await page
      .getByRole("button", {
        name: `Goblet squat set ${set} skip`,
        exact: true,
      })
      .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(await storedTypedValues(page, key)).toEqual({});
  await page.screenshot({
    path: `../../private/fitness-redesign/sol04-after-${info.project.name}.png`,
  });
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // Both sets are handled, so Goblet squat shows as a closed row.
  await openExercise(page, "Goblet squat");
  for (const set of [1, 2]) {
    await expect(
      page.getByRole("spinbutton", {
        name: `Goblet squat set ${set} reps`,
        exact: true,
      }),
    ).not.toHaveValue("");
    await expect(
      page.getByRole("button", {
        name: `Goblet squat set ${set}, skipped`,
        exact: true,
      }),
    ).toBeVisible();
  }
});

test("overlapping tab writes retain both invalid fields after reload", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const path = new URL(page.url()).pathname + new URL(page.url()).search;
  const other = await openSecondTab(page, path);
  const reps = (tab: Page, set: number) =>
    tab.getByRole("spinbutton", {
      name: `Goblet squat set ${set} reps`,
      exact: true,
    });
  const debuggerSession = await page.context().newCDPSession(page);
  await debuggerSession.send("Debugger.enable");
  await page.evaluate((prefix) => {
    const original = Storage.prototype.setItem;
    function writeInput(storage: Storage, key: string, value: string) {
      return original.call(storage, key, value);
    }
    Reflect.set(window, "fitnessPauseWrite", writeInput);
    Storage.prototype.setItem = function (key, value) {
      return key.startsWith(prefix)
        ? writeInput(this, key, value)
        : original.call(this, key, value);
    };
  }, key);
  const target = await debuggerSession.send("Runtime.evaluate", {
    expression: "window.fitnessPauseWrite",
  });
  const objectId = z.string().parse(target.result.objectId);
  const breakpoint = await debuggerSession.send(
    "Debugger.setBreakpointOnFunctionCall",
    { objectId },
  );
  const paused = new Promise<void>((resolve) =>
    debuggerSession.once("Debugger.paused", () => resolve()),
  );
  // A stops immediately before its storage write, after any shared reads.
  const firstWrite = reps(page, 1).fill("");
  try {
    await paused;
    await reps(other, 2).fill("");
    await debuggerSession.send("Debugger.removeBreakpoint", {
      breakpointId: breakpoint.breakpointId,
    });
    await debuggerSession.send("Debugger.resume");
    await firstWrite;
  } finally {
    await debuggerSession.detach();
  }
  await other.close();
  await page.reload();
  await expect(reps(page, 1)).toHaveValue("");
  await expect(reps(page, 2)).toHaveValue("");
  await expect(reps(page, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(reps(page, 2)).toHaveAttribute("aria-invalid", "true");
});

test("two tabs on one workout keep each other's typed values through reloads", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const owner = await ownerId(page);
  const key = `bent:fitness:inputs:v2:${owner}:${workoutId}`;
  const stored = () => storedTypedValues(page, key);
  const path = new URL(page.url()).pathname + new URL(page.url()).search;
  const other = await openSecondTab(page, path);
  const reps = (tab: Page, set: number) =>
    tab.getByRole("spinbutton", {
      name: `Goblet squat set ${set} reps`,
      exact: true,
    });
  // Tab A keeps invalid text in set 1.
  await reps(page, 1).fill("");
  await page.locator("h1").click();
  await expect(reps(page, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText(
    "Unsaved input on device",
  );
  // Tab B types in set 2. Both typed values stay on the device.
  await reps(other, 2).fill("11");
  expect(await stored()).toEqual({
    "0:0:value": expect.objectContaining({ text: "" }),
    "0:1:value": expect.objectContaining({ text: "11" }),
  });
  // Tab B saves its set. Tab A's value stays.
  await other.locator("h1").click();
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(await stored()).toEqual({
    "0:0:value": expect.objectContaining({ text: "" }),
  });
  await other.close();
  // Another device then saves set 1.
  await withDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{exercises,0,sets,0,value}', '10'), updated_at=now() WHERE id=${workoutId}`,
  );
  await page.reload();
  await expect(reps(page, 1)).toHaveValue("");
  await expect(reps(page, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByText("A highlighted value changed on another device.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(reps(page, 2)).toHaveValue("11");
  let saved = await workoutData(page, workoutId);
  expect(saved.exercises[0]?.sets[0]?.value).toBe(10);
  expect(saved.exercises[0]?.sets[1]?.value).toBe(11);
  // Saving the held field is a deliberate choice.
  await reps(page, 1).fill("9");
  await page.locator("h1").click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  saved = await workoutData(page, workoutId);
  expect(saved.exercises[0]?.sets[0]?.value).toBe(9);
  expect(saved.exercises[0]?.sets[1]?.value).toBe(11);
  expect(await stored()).toEqual({});
});

test("the phone week opens on the selected plan and expands to all seven days", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const board = page.getByRole("navigation", { name: "Training week" });
  const days = board.getByRole("link");
  await expect(days).toHaveCount(7);
  for (const day of await days.all())
    await expect(day).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    }),
  ).toBeInViewport();
  const toggle = page.getByRole("button", { name: "Full week", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(board.getByText("Strength B", { exact: true })).toBeVisible();
  await days.nth(2).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(days.nth(2)).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { name: "Strength B", exact: true }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(board.getByText("Strength B", { exact: true })).toBeVisible();
});

test("the week board selects days in place, keeps date context and starts today's workout", async ({
  page,
}) => {
  const before = await records(page);
  const week = page.getByRole("navigation", { name: "Training week" });
  await expect(page.locator("[data-slot=week-totals]")).toContainText(
    "0 of 3 planned",
  );
  // A rest day explains what comes next without starting anything.
  await week.getByRole("link", { name: "Thu 8 Jan 2026, Rest" }).click();
  await expect(page).toHaveURL(/\/\?date=2026-01-08$/);
  await expect(page.locator("[data-slot=date-label]")).toContainText(
    "Thu 8 Jan",
  );
  const panel = page.locator("[data-slot=now-panel]");
  await expect(panel.getByRole("heading", { name: "Rest" })).toBeVisible();
  await expect(panel).toContainText("Next: Fri 9 Jan 2026 · Strength A");
  // A planned strength day lists its exercises with guides.
  await week
    .getByRole("link", { name: "Fri 9 Jan 2026, Strength A, not recorded" })
    .click();
  await expect(page).toHaveURL(/\/\?date=2026-01-09$/);
  const agenda = page.getByRole("region", { name: "Strength A exercises" });
  await expect(agenda.getByRole("listitem")).toHaveCount(6);
  await agenda
    .getByRole("button", { name: "How to do Goblet squat", exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Goblet squat" });
  await expect(sheet).toContainText("Strength A · 3 × 8–12 reps · 2:00 rest");
  // The sheet renders outside the screen. A catalogue guide's details,
  // which include your last results, keep their own privacy marks.
  await expect(sheet.locator("[data-slot=exercise-detail]")).toHaveAttribute(
    "data-feedback-redact",
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/\?date=2026-01-09$/);
  await page.goBack();
  await expect(panel.getByRole("heading", { name: "Rest" })).toBeVisible();
  await page.goForward();
  await expect(agenda.getByRole("listitem")).toHaveCount(6);
  // Browsing days changes nothing in the account.
  expect(await records(page)).toEqual(before);
  // Today offers Start workout directly from the week.
  await page.getByRole("link", { name: /^Back to today/ }).click();
  await expect(page).toHaveURL(/\/$/);
  const start = page.getByRole("button", {
    name: "Start workout",
    exact: true,
  });
  const settings = before.find((record) => record.data.kind === "settings");
  if (settings?.data.kind !== "settings") throw Error("Missing settings");
  const today = localDate(settings.data.timezone);
  const weekday = new Date(today + "T12:00:00Z").getUTCDay();
  // The default plan trains on Monday, Wednesday and Friday.
  if (![1, 3, 5].includes(weekday)) {
    await expect(start).toHaveCount(0);
    return;
  }
  await start.click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const workoutId = new URL(page.url()).searchParams.get("workoutId") ?? "";
  expect((await workoutData(page, workoutId)).date).toBe(today);
});

test("plan actions stay in reach and exercise guides keep session values", async ({
  page,
}, info) => {
  const log = page.getByRole("button", {
    name: "Log workout for Mon 5 Jan 2026",
    exact: true,
  });
  const box = await log.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw Error("Missing layout");
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await page.screenshot({
    path: `private/screenshots/plan-actions-${info.project.name}.png`,
  });
  // The library and detail pages.
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Exercises", exact: true })
    .click();
  await expect(page.locator("[data-slot=exercise-tile]")).toHaveCount(
    catalogue.length,
  );
  const rowTile = page.getByRole("link", {
    name: /^How to do Supported one-arm row,/,
  });
  const guideTitle = page.locator("[data-slot=guide-title]");
  // Routine filters end in "routine", so none shares a fixed filter's name.
  const filters = page.getByRole("group", { name: "Show exercises" });
  for (const name of ["All", "Strength A routine", "Not in your routines"])
    await expect(
      filters.getByRole("button", { name, exact: true }),
    ).toHaveCount(1);
  const phone = (page.viewportSize()?.width ?? 0) < 1024;
  if (phone) {
    // On phones, a tile moves focus to the guide's title, which shows the
    // focus outline in both themes. Tab reaches the guide before the
    // header, and closing it returns focus to the tile.
    await rowTile.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=row$/);
    await expect(
      page.getByRole("group", { name: "Supported one-arm row" }),
    ).toBeVisible();
    await expect(guideTitle).toBeFocused();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      expect(
        await guideTitle.evaluate((title) => {
          const style = getComputedStyle(title);
          return [
            title.matches(":focus-visible"),
            style.outlineStyle,
            style.outlineWidth,
          ];
        }),
      ).toEqual([true, "solid", "2px"]);
    }
    await page.emulateMedia({ colorScheme: null });
    await page.keyboard.press("Tab");
    const focused = page.locator(":focus");
    await expect(focused).toHaveAccessibleName("Close guide");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
    await expect(rowTile).toBeFocused();
    // A tile opened in another tab leaves this one as it was, and Back to
    // the earlier guide leaves focus where it is.
    const [other] = await Promise.all([
      page.context().waitForEvent("page"),
      page
        .getByRole("link", { name: /^How to do Goblet squat,/ })
        .click({ modifiers: ["ControlOrMeta"] }),
    ]);
    await other.close();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=row$/);
    await expect(guideTitle).toBeVisible();
    await expect(guideTitle).not.toBeFocused();
    await page.goForward();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
  } else {
    // Clicking the tile of a guide that's already open, such as one opened
    // from a link, adds no history entry.
    await page.goto("/guides?date=2026-01-05&exercise=row");
    const entries = await page.evaluate(() => history.length);
    await rowTile.click();
    await expect(rowTile).toBeFocused();
    expect(await page.evaluate(() => history.length)).toBe(entries);
    await page.getByRole("link", { name: "Close guide" }).click();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
    // The guide takes the planner’s place and the selected tile stays in view.
    const tiles = page.locator("[data-slot=exercise-tile] a");
    const low = tiles.nth(Math.floor(catalogue.length / 2) + 2);
    await low.evaluate((tile) => tile.scrollIntoView({ block: "end" }));
    await low.click();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=/);
    await expect(low).toBeInViewport({ ratio: 1 });
    await expect(low).toBeFocused();
    // Clicking the open tile again, then narrowing the window, leaves
    // focus on the tile.
    await low.click();
    const viewport = page.viewportSize();
    if (!viewport) throw Error("Missing viewport");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(guideTitle).toBeVisible();
    await expect(guideTitle).not.toBeFocused();
    await page.setViewportSize(viewport);
    await page.getByRole("link", { name: "Close guide" }).click();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
  }
  await rowTile.click();
  await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=row$/);
  if (phone) {
    // Back to a guide keeps the reading position the router restores and
    // leaves focus where it is.
    await expect(guideTitle).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Week", exact: true })
      .click();
    await expect(page).not.toHaveURL(/\/guides/);
    await page.goBack();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=row$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    await expect(guideTitle).not.toBeFocused();
    // So does Forward to it after a reload.
    await page.goBack();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05$/);
    await page.reload();
    // The catalogue finishes opening first, so the router restores the
    // position against the full list rather than its placeholder.
    await expect(rowTile).toBeVisible();
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
    await page.goForward();
    await expect(page).toHaveURL(/\/guides\?date=2026-01-05&exercise=row$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    await expect(guideTitle).not.toBeFocused();
  }
  // The How to opens beside the list on wide screens and in its place on phones.
  const howTo = page.getByRole("group", { name: "Supported one-arm row" });
  await expect(howTo).toBeVisible();
  await expect(howTo.locator("[data-slot=fact-list]")).toContainText(
    "Log the reps for your left and right side separately.",
  );
  await expect(howTo.locator("[data-slot=fact-list]")).toContainText(
    "Strength A · 3 × 10–15 reps each side · 2:00 rest",
  );
  await expect(
    howTo.getByRole("link", { name: /Watch tutorial/ }),
  ).toHaveAttribute("href", "https://www.youtube.com/watch?v=KRN38chlkds");
  await page.goBack();
  await expect(howTo).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: "Exercises" }),
  ).toBeVisible();
  // A guide opened mid-session leaves typed values and timers in place.
  await page.goto("/?date=2026-01-05");
  const workoutId = await startPastWorkout(page);
  const weight = page.getByRole("spinbutton", {
    name: /^Goblet squat set 1 weight(,|$)/,
  });
  await weight.fill("7");
  const help = page.getByRole("button", {
    name: "How to do Goblet squat",
    exact: true,
  });
  const before = await help.boundingBox();
  // Leaving the field saves it without moving the controls.
  await page.locator("h1").click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect((await help.boundingBox())?.y).toBe(before?.y);
  await weight.fill("7.5");
  await help.click();
  const sheet = page.getByRole("dialog", { name: "Goblet squat" });
  await expect(
    sheet.locator("[data-slot=exercise-illustration] img"),
  ).toHaveAttribute("src", guideImagePath("squat") ?? "");
  await sheet.getByRole("button", { name: "Close guide" }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`workoutId=${workoutId}`));
  await expect(weight).toHaveValue("7.5");
  await expect(
    page.getByRole("timer", { name: "Workout elapsed time" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(
    (await workoutData(page, workoutId)).exercises[0]?.sets[0]?.loadKg,
  ).toBe(7.5);
});

test("food rings lap past the target and the legend says how far over", async ({
  page,
}) => {
  await page.goto("/food?date=2026-01-08");
  await page.getByLabel("Meal or snack").fill("Synthetic feast");
  await page.getByLabel("Calories · kcal").fill("6000");
  await page.getByLabel("Protein · g", { exact: true }).fill("300");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  const rings = page.locator("[data-slot=food-rings]");
  await expect(rings).not.toContainText(/\d/);
  await expect(page.locator("[data-slot=food-calories-note]")).toHaveText(
    /^\d+ kcal over · \d+(\.\d)?× target$/,
  );
  await expect(page.locator("[data-slot=food-protein-note]")).toHaveText(
    /^Target reached, \d+ g over · \d+(\.\d)?× target$/,
  );
  await expect(
    page.getByRole("meter", { name: "Calories toward the daily target" }),
  ).toHaveAttribute(
    "aria-valuetext",
    /^6000 of \d+ kcal\. \d+ kcal over · \d+(\.\d)?× target\.$/,
  );
  // Each ring draws as short arcs that fade along each lap and blend where
  // laps overlap, with a round end on each lap short of a full one. Both
  // rings are past twice their targets, so the third lap's end is the last.
  await expectRingColours(page, { calories: 6000, protein: 300 });
  // A day under both targets draws one lap of each, in the colours up to
  // the target, from a round start.
  await page.goto("/food?date=2026-01-09");
  await page.getByLabel("Meal or snack").fill("Synthetic snack");
  await page.getByLabel("Calories · kcal").fill("600");
  await page.getByLabel("Protein · g", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.locator("[data-slot=food-calories-note]")).toHaveText(
    /^\d+ kcal left$/,
  );
  await expect(page.locator("[data-slot=food-protein-note]")).toHaveText(
    /^\d+ g to go$/,
  );
  await expectRingColours(page, { calories: 600, protein: 20 });
});

/** A #rrggbb colour as the browser computes it. */
function rgb(hex: string) {
  const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

type RingColour = "kcal" | "kcalOver" | "protein" | "proteinReached";

/** The pieces `ringLaps` gives a ring for `ratio` in `colour` and `mode`. */
function lapColours(ratio: number, colour: RingColour, mode: RingMode) {
  const theme = mode === "light" ? "Light" : "Dark";
  const laps = ringLaps(ratio, {
    colour: designTokens[`${colour}${theme}`],
    fade: designTokens[`ringFade${theme}`],
    mode,
  });
  return {
    start: laps.start ? rgb(laps.start.colour) : null,
    arcs: laps.arcs.map((arc) => rgb(arc.colour)),
    ends: laps.ends.map((end) => rgb(end.colour)),
  };
}

/**
 * The Food rings as drawn, outer (calories) then inner (protein): each
 * ring's round start, its arcs' stroke colours and its round ends' fill
 * colours, as the browser computes them.
 */
function drawnRings(page: Page) {
  return page.locator("[data-slot=food-rings] svg").evaluate((svg) => {
    const rings: { start: string | null; arcs: string[]; ends: string[] }[] =
      [];
    for (const piece of Array.from(svg.children)) {
      // Each ring starts with its faint track.
      if (piece.classList.contains("stroke-muted")) {
        rings.push({ start: null, arcs: [], ends: [] });
        continue;
      }
      const ring = rings.at(-1);
      if (!ring) continue;
      const style = getComputedStyle(piece);
      if (piece.tagName === "path") ring.arcs.push(style.stroke);
      else if (ring.arcs.length) ring.ends.push(style.fill);
      else ring.start = style.fill;
    }
    return rings;
  });
}

/**
 * Checks that the Food rings, once filled, draw the colours `ringLaps`
 * gives for the day's totals in light mode and then in dark mode: the
 * calorie ring in `kcal` up to its target and `kcal-over` past it, and the
 * protein ring in `protein` until it reaches its target and
 * `protein-reached` from then on.
 */
async function expectRingColours(
  page: Page,
  total: { calories: number; protein: number },
) {
  const target = async (name: string, pattern: RegExp) => {
    const text = await page
      .getByRole("meter", { name: `${name} toward the daily target` })
      .getAttribute("aria-valuetext");
    return Number(pattern.exec(text ?? "")?.[1]);
  };
  const calories = targetStatus(
    total.calories,
    await target("Calories", /^\d+ of (\d+(?:\.\d+)?) kcal\./),
    "calories",
  );
  const protein = targetStatus(
    total.protein,
    await target("Protein", /^\d+g of (\d+(?:\.\d+)?)g\./),
    "protein",
  );
  const kcal = calories.state === "over" ? "kcalOver" : "kcal";
  const green = protein.state === "under" ? "protein" : "proteinReached";
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode });
    const expected = [
      lapColours(calories.ratio, kcal, mode),
      lapColours(protein.ratio, green, mode),
    ];
    // The other calorie colour draws differently, so the check tells them apart.
    expect(
      lapColours(calories.ratio, kcal === "kcal" ? "kcalOver" : "kcal", mode),
    ).not.toEqual(expected[0]);
    // The rings fill over about two seconds.
    await expect.poll(() => drawnRings(page)).toEqual(expected);
  }
  await page.emulateMedia({ colorScheme: null });
}

test("food steps between days, adds saved meals in one tap and compares the week", async ({
  page,
}) => {
  await page.goto("/food?date=2026-01-05");
  await page.getByLabel("Meal or snack").fill("Synthetic oats");
  await page.getByLabel("Calories · kcal").fill("350");
  await page.getByLabel("Protein · g", { exact: true }).fill("12");
  await page.getByLabel("Add to Saved meals").check();
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.locator("[data-slot=food-totals]")).toContainText("350");
  await expect(
    page.getByRole("meter", { name: "Calories toward the daily target" }),
  ).toHaveAttribute("aria-valuetext", /^350 of \d+ kcal\. \d+ kcal left\.$/);
  await page
    .getByRole("link", { name: /^Next day, Tuesday 6 January/ })
    .click();
  await expect(page).toHaveURL(/\/food\?date=2026-01-06$/);
  await expect(
    page.locator("[data-slot=entries] [data-slot=list-row]"),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Add saved meal 1: Synthetic oats to Tue 6 Jan 2026",
    })
    .click();
  await expect(
    page.getByText("Added Synthetic oats for Tue 6 Jan 2026."),
  ).toBeVisible();
  await expect(
    page.locator("[data-slot=entries] [data-slot=list-row]"),
  ).toHaveCount(1);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const strip = page.getByRole("list", {
    name: "Calories for the last 7 days",
  });
  await expect(
    strip.getByRole("link", { name: "Mon 5 Jan 2026: 350 kcal" }),
  ).toBeVisible();
  await strip.getByRole("link", { name: "Mon 5 Jan 2026: 350 kcal" }).click();
  await expect(page).toHaveURL(/\/food\?date=2026-01-05$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/food\?date=2026-01-06$/);
  const meals = (await records(page)).filter((r) => r.data.kind === "meal");
  expect(
    meals.map((r) => r.data.kind === "meal" && r.data.date).sort(),
  ).toEqual(["2026-01-05", "2026-01-06"]);
});

test("progress starts empty, then compares sessions, strength and bodyweight from records", async ({
  page,
}) => {
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Progress", exact: true })
    .click();
  await expect(page).toHaveTitle("Progress · byo.fitness");
  await expect(
    page.getByText(
      "Finish a workout or an easy run with a distance to see your trends here.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("No weigh-ins yet.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "History", exact: true }),
  ).toBeVisible();
  // One finished workout.
  await page.goto("/?date=2026-01-05");
  const workoutId = await startPastWorkout(page);
  const sets = page.getByRole("button", { name: / set \d+ complete$/ });
  while ((await sets.count()) > 0) await sets.first().click();
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 20000,
  });
  await page.goto("/progress");
  await page
    .getByRole("navigation", { name: "Page sections" })
    .getByRole("link", { name: "Strength", exact: true })
    .click();
  await expect(page).toHaveURL(/\/progress\?view=strength$/);
  const squat = page.locator("[data-slot=strength-card]", {
    hasText: "Goblet squat",
  });
  await expect(squat).toContainText("One session so far: 0 kg × 8");
  await expect(page.locator("[data-slot=strength-card]")).toHaveCount(6);
  // A later session with a heavier squat, as saved by another device.
  const first = await workoutData(page, workoutId);
  const later = structuredClone(first);
  later.date = "2026-01-07";
  for (const set of later.exercises[0]?.sets ?? []) set.loadKg = 2;
  const owner = await ownerId(page);
  await withDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.records}(owner_id,id,revision,data,deleted) VALUES(${owner},${crypto.randomUUID()},1,${sql.json(later)},false)`,
  );
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(squat).toContainText("+2 kg since Mon 5 Jan");
  await expect(squat).toContainText("Heaviest completed set, kg per dumbbell");
  await expect(squat.getByRole("img")).toHaveAttribute(
    "aria-label",
    /2 sessions from 0 kg × 8 to 2 kg × 8/,
  );
  // Each session's popover shows its best set and the change from the last.
  const squatChart = squat.getByRole("img");
  const squatCard = squat.locator("[data-slot=chart-card]");
  await squatChart.hover({ position: { x: 1, y: 1 } });
  await expect(squatCard).toContainText("Mon 5 Jan 2026");
  await expect(squatCard).toContainText("0 kg × 8");
  await expect(squatCard).toContainText("First in this chart");
  await squat.getByRole("slider", { name: "Goblet squat sessions" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(squatCard).toContainText("Wed 7 Jan 2026");
  await expect(squatCard).toContainText("2 kg × 8");
  await expect(squatCard).toContainText("+2 kg");
  // A press on the open card selects the point beneath it, so the card
  // never blocks another point.
  const box = await squatChart.boundingBox();
  if (!box) throw new Error("The squat chart has no box.");
  await page.mouse.click(box.x + 2, box.y + box.height / 2);
  await expect(squatCard).toContainText("Mon 5 Jan 2026");
  await page.keyboard.press("Escape");
  await expect(squatCard).toHaveCount(0);
  // Timed and sided exercises stay separate and show the weaker side.
  await expect(
    page.locator("[data-slot=strength-card]", {
      hasText: "Supported one-arm row",
    }),
  ).toContainText("each side");
  // Bodyweight compares averages only with enough weigh-ins.
  await openBodyweight(page);
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("navigation", { name: "Page sections" })
    .getByRole("link", { name: "Overview", exact: true })
    .click();
  await expect(page.locator("[data-slot=weight-summary]")).toContainText(
    "70.0kg · 1-weigh-in average",
  );
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .locator("[aria-current=page]"),
  ).toHaveText("Progress");
});

async function storedTypedValues(page: Page, key: string) {
  const raw = await page.evaluate(
    (prefix) =>
      Object.entries(localStorage).filter(
        ([key]) => key === prefix || key.startsWith(`${prefix}:entry:`),
      ),
    key,
  );
  const fields: Record<
    string,
    { text: string; base: string | null; units: "kg" | "lb" | null }
  > = {};
  const entry = z.object({
    text: z.string(),
    base: z.string().nullable(),
    units: z.enum(["kg", "lb"]).nullable(),
  });
  for (const [recordKey, value] of raw) {
    if (recordKey === key)
      Object.assign(
        fields,
        z.record(z.string(), entry).parse(JSON.parse(value)),
      );
    else {
      const parsed = z
        .object({ field: z.string(), entry })
        .parse(JSON.parse(value));
      fields[parsed.field] = parsed.entry;
    }
  }
  return fields;
}

/** Ask the page to reload records through the same event as another tab's save. */
async function requestReloadFromTab(page: Page, owner: string) {
  const other = await page.context().newPage();
  await other.goto("/privacy");
  // An empty entry fires the storage event and holds no change.
  await other.evaluate(
    (key) => {
      localStorage.setItem(key, "");
      localStorage.removeItem(key);
    },
    pendingPrefix(owner, 2) + "probe",
  );
  await other.close();
}

for (const destination of ["Structured run", "Edit the repeating schedule"]) {
  test(`Save and continue keeps the draft when activity syncs before opening ${destination}`, async ({
    page,
  }) => {
    const plan = (await records(page)).find((r) => r.data.kind === "settings");
    if (plan?.data.kind !== "settings") throw Error("Missing settings");
    const today = localDate(plan.data.timezone);
    await chooseDate(page, today);
    const editor = await editWeek(page);
    const add = async (name: string) => {
      await editor.getByRole("button", { name: "Add session" }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    };
    await add("Easy run");
    if (destination === "Structured run") await add(destination);
    else await editor.getByRole("button", { name: destination }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();

    // Another tab's save triggers a reload while the question stays open.
    await storeHealthRun(page, today);
    await requestReloadFromTab(page, await ownerId(page));
    await expect(
      editor.locator(`[data-day="${today}"] [data-session-locked]`).first(),
    ).toBeAttached();
    await answer(page, "Save and continue");
    await expect(editor.getByRole("alert")).toContainText("now locked");
    await editor.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(editor.getByRole("alert")).toHaveCount(0);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();
    expect((await records(page)).find((r) => r.id === plan.id)).toEqual(plan);
  });
}

test("week changes stay in one draft until Save, Cancel or Escape", async ({
  page,
}) => {
  const before = exportSchema.parse(await (await accountExport(page)).json());
  const original = before.records.find((r) => r.data.kind === "settings");
  if (original?.data.kind !== "settings") throw Error("Missing settings");
  const monday = addDays(mondayOf(localDate(original.data.timezone)), 7);
  const destination = addDays(monday, 10);
  const routine = scheduled(original.data, monday).routine;
  if (!routine) throw Error("Missing Monday routine");
  await chooseDate(page, monday);
  const editor = await editWeek(page);
  const mondaySessions = editor.locator(
    `[data-day="${monday}"] [data-session]`,
  );
  const target = editor.locator(`[data-day="${destination}"]`);
  const move = async () => {
    await mondaySessions.first().click();
    await editor.getByRole("button", { name: /^Next week/ }).click();
    await target.getByRole("button", { name: /^Move here/ }).click();
    await expect(target.locator("[data-session]")).toHaveText([routine.name]);
    await editor.getByRole("button", { name: /^Previous week/ }).click();
    await expect(mondaySessions).toHaveCount(0);
  };
  await move();
  await editor.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(target).toContainText("Rest");
  await editor.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(target.locator("[data-session]")).toHaveText([routine.name]);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await editWeek(page);
  await move();
  // The first Escape cancels only the drag. The second cancels the draft.
  const rows = editor.getByRole("listitem");
  const handle = rows.nth(1).locator("[data-drag-handle]").first();
  const source = await handle.boundingBox();
  const rest = await rows.nth(3).boundingBox();
  if (!source || !rest) throw Error("Missing week editor rows");
  const x = source.x + source.width / 2;
  await page.mouse.move(x, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, rest.y + rest.height / 2, { steps: 8 });
  await expect(rows.nth(3)).toHaveAttribute("data-over");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(handle).toBeVisible();
  await expect(rows.nth(3)).toContainText("Rest");
  await expect(mondaySessions).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await editWeek(page);
  await move();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const saved = exportSchema
    .parse(await (await accountExport(page)).json())
    .records.find((r) => r.data.kind === "settings");
  if (saved?.data.kind !== "settings") throw Error("Missing saved plan");
  expect(scheduledSessions(saved.data, monday)).toEqual([]);
  expect(scheduled(saved.data, destination).routine?.id).toBe(routine.id);
});

test("editing the week moves, duplicates, deletes and adds sessions", async ({
  page,
  isMobile,
}) => {
  const before = exportSchema.parse(await (await accountExport(page)).json());
  const original = before.records.find((r) => r.data.kind === "settings");
  if (original?.data.kind !== "settings") throw Error("Missing settings");
  const monday = addDays(mondayOf(localDate(original.data.timezone)), 7);
  const wednesday = addDays(monday, 2);
  const sunday = addDays(monday, 6);
  const routine = scheduled(original.data, monday).routine;
  const second = scheduled(original.data, wednesday).routine;
  if (!routine || !second) throw Error("Missing routines");
  await chooseDate(page, monday);
  const editor = await editWeek(page);
  await expect(
    editor.getByRole("button", { name: "Save", exact: true }),
  ).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Edit week" })).toBeVisible();
  const tabs = page.getByRole("navigation", {
    name: "Main navigation",
    includeHidden: true,
  });
  expect(
    await tabs.first().evaluate((node) => Boolean(node.closest("[inert]"))),
  ).toBe(true);
  const rows = editor.getByRole("listitem");
  const sessions = (day: number) => rows.nth(day).locator("[data-session]");
  const handles = (day: number) => rows.nth(day).locator("[data-drag-handle]");
  // The Rest label itself moves the whole selection in a single edit.
  await sessions(0).first().click();
  await sessions(1).first().click();
  const thursday = rows.nth(3);
  await thursday.getByText("Rest", { exact: true }).click();
  await expect(sessions(3)).toHaveText([routine.name, "Easy run"]);
  await expect(sessions(0)).toHaveCount(0);
  await expect(sessions(1)).toHaveCount(0);
  await editor.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(thursday).toContainText("Rest");
  await expect(sessions(0)).toHaveText([routine.name]);
  await expect(sessions(1)).toHaveText(["Easy run"]);
  // A mouse drag by the handle moves Monday's session onto Thursday's rest.
  const source = await handles(0).first().boundingBox();
  const target = await rows.nth(3).boundingBox();
  if (!source || !target) throw Error("Missing week editor rows");
  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    source.x + source.width / 2,
    target.y + target.height / 2,
    { steps: 8 },
  );
  await expect(rows.nth(3)).toHaveAttribute("data-over");
  await page.mouse.up();
  await expect(sessions(3)).toHaveText([routine.name]);
  await expect(rows.nth(0)).toContainText("Rest");
  // The arrow keys move a focused handle's session a day at a time, and focus follows it.
  await handles(3).first().focus();
  await page.keyboard.press("ArrowUp");
  await expect(sessions(2)).toHaveText([second.name, routine.name]);
  await expect(handles(2).nth(1)).toBeFocused();
  // Selected sessions are duplicated or deleted together from the sticky header toolbar.
  await sessions(2).nth(1).click();
  await expect(sessions(2).nth(1)).toHaveAttribute("aria-pressed", "true");
  const toolbar = editor.getByRole("toolbar");
  await expect(toolbar).toContainText("1 session selected");
  await toolbar.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(sessions(2)).toHaveText([
    second.name,
    `${routine.name} (1 of 2)`,
    `${routine.name} (2 of 2)`,
  ]);
  await expect(
    toolbar.getByRole("button", { name: "Duplicate", exact: true }),
  ).toBeDisabled();
  await expect(
    toolbar.getByRole("button", { name: "Clear selection", exact: true }),
  ).toHaveCount(0);
  await sessions(2).nth(1).click();
  await sessions(2).nth(2).click();
  await expect(toolbar).toContainText("2 sessions selected");
  await toolbar.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(sessions(2)).toHaveText([second.name]);
  // Undo and Redo step back and forward through this session's changes.
  const undo = editor.getByRole("button", { name: "Undo", exact: true });
  const redo = editor.getByRole("button", { name: "Redo", exact: true });
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(sessions(2)).toHaveText([
    second.name,
    `${routine.name} (1 of 2)`,
    `${routine.name} (2 of 2)`,
  ]);
  await expect(
    editor.locator("[data-slot=week-editor-announcement]"),
  ).toContainText("Change undone.");
  await redo.click();
  await expect(sessions(2)).toHaveText([second.name]);
  await expect(redo).toBeDisabled();
  // The header add menu adds a session to any open day in the week.
  await toolbar
    .getByRole("button", { name: "Add session", exact: true })
    .click();
  await page
    .getByRole("menuitem", {
      name: `Add a session to ${formatDate(sunday)}`,
      exact: true,
    })
    .click();
  await page
    .locator("[role=menu][data-nested]")
    .getByRole("menuitem", { name: "Easy run", exact: true })
    .click();
  await expect(sessions(6)).toHaveText(["Easy run"]);
  if (isMobile) {
    // A held touch on the handle picks Sunday's run up and drops it on Saturday.
    await expect(handles(6).first()).toBeInViewport({ ratio: 1 });
    const run = await handles(6).first().boundingBox();
    const saturday = await rows.nth(5).boundingBox();
    if (!run || !saturday) throw Error("Missing week editor rows");
    const touch = await page.context().newCDPSession(page);
    const x = run.x + run.width / 2;
    const at = (y: number) => [{ x, y }];
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: at(run.y + run.height / 2),
    });
    await page.waitForTimeout(500);
    for (
      let y = run.y + run.height / 2;
      y > saturday.y + saturday.height / 2;
      y -= 8
    )
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: at(y),
      });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(sessions(5)).toHaveText([
      "Easy run (1 of 2)",
      "Easy run (2 of 2)",
    ]);
  }
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit week", exact: true }),
  ).toBeFocused();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const exported = exportSchema.parse(await (await accountExport(page)).json());
  const record = exported.records.find((r) => r.data.kind === "settings");
  if (record?.data.kind !== "settings") throw Error("Missing updated settings");
  expect(
    scheduledSessions(record.data, isMobile ? addDays(monday, 5) : sunday).map(
      ({ type }) => type,
    ),
  ).toEqual(isMobile ? ["run", "run"] : ["run"]);
  expect(scheduled(record.data, monday).type).toBe("rest");
  expect(
    scheduledSessions(record.data, wednesday).map(({ routine }) => routine?.id),
  ).toEqual([second.id]);
  expect(scheduled(record.data, addDays(monday, 3)).type).toBe("rest");
  expect(scheduledSessions(record.data, addDays(monday, 7))).toEqual(
    scheduledSessions(original.data, addDays(monday, 7)),
  );
  expect(record.data.schedule).toEqual(original.data.schedule);
  expect(exported.records.filter((r) => r.data.kind !== "settings")).toEqual(
    before.records.filter((r) => r.data.kind !== "settings"),
  );
  await weekAction(page, "Reset week to repeating plan");
  await answer(page, "Reset week");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const reset = exportSchema
    .parse(await (await accountExport(page)).json())
    .records.find((r) => r.data.kind === "settings");
  if (reset?.data.kind !== "settings") throw Error("Missing reset settings");
  expect(reset.data.dayPlans).toEqual({});
  expect(reset.data.extraSessions).toBeUndefined();
});

test("long fixed and editable session names fit the phone week editor", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Checks the phone layout.");
  const name = "Hill repeats with a steady warmup and an easy cooldown";
  const owner = await ownerId(page);
  const past = await withDatabase(async (sql, t) => {
    const [row] =
      await sql`SELECT data FROM ${t.records} WHERE owner_id=${owner} AND id=${settingsId}`;
    const settings = settingsSchema.parse(row?.data);
    const monday = mondayOf(localDate(settings.timezone));
    const plan = {
      type: "run",
      routine: null,
      run: { name, steps: [{ name: "Climb", metric: "time", target: 120 }] },
    };
    const previous = addDays(monday, -7);
    const next = settingsSchema.parse({
      ...settings,
      dayPlans: {
        ...settings.dayPlans,
        [previous]: plan,
        [addDays(monday, 7)]: plan,
      },
    });
    await sql`UPDATE ${t.records} SET data=${sql.json(next)}, revision=revision+1, updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`;
    return previous;
  });
  await page.setViewportSize({ width: 375, height: 690 });
  await page.goto(`/?date=${past}`);
  await expect(page.locator("[data-slot=now-panel]")).toContainText(name);
  const editor = await editWeek(page);
  const dialog = page.getByRole("dialog", { name: "Edit week" });
  const nextWeek = editor.getByRole("button", { name: /^Next week/ });
  const checkWidth = async () => {
    const label = editor.getByText(name, { exact: true });
    await expect(label).toBeVisible();
    for (const element of [dialog, label]) {
      expect(
        await element.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBe(0);
    }
    await expect(editor.locator("[data-week-save]")).toBeInViewport({
      ratio: 1,
    });
    await expect(nextWeek).toBeInViewport({ ratio: 1 });
  };
  await checkWidth();
  await nextWeek.click();
  await nextWeek.click();
  await editor.getByText(name, { exact: true }).click();
  await checkWidth();
});

test("a touch drag in the week editor scrolls to reach days off screen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Touch drags run on phones.");
  const before = exportSchema.parse(await (await accountExport(page)).json());
  const original = before.records.find((r) => r.data.kind === "settings");
  if (original?.data.kind !== "settings") throw Error("Missing settings");
  const monday = addDays(mondayOf(localDate(original.data.timezone)), 7);
  const routine = scheduled(original.data, monday).routine;
  if (!routine) throw Error("Missing routine");
  await page.setViewportSize({ width: 390, height: 480 });
  await chooseDate(page, monday);
  const editor = await editWeek(page);
  const rows = editor.getByRole("listitem");
  const sunday = rows.nth(6);
  const handle = rows.nth(0).locator("[data-drag-handle]").first();
  await handle.scrollIntoViewIfNeeded();
  const start = await handle.boundingBox();
  if (!start) throw Error("Missing week editor rows");
  await expect(sunday).not.toBeInViewport();
  const touch = await page.context().newCDPSession(page);
  const x = start.x + start.width / 2;
  const at = (y: number) => [{ x, y }];
  const send = (type: "touchStart" | "touchMove", y: number) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: at(y) });
  await send("touchStart", start.y + start.height / 2);
  await page.waitForTimeout(500);
  // Held near the bottom edge, the drag scrolls the page until Sunday shows.
  const edge = 480 - 20;
  for (let y = start.y + start.height / 2; y < edge; y += 20)
    await send("touchMove", y);
  await expect
    .poll(async () => {
      await send("touchMove", edge);
      const box = await sunday.boundingBox();
      return box !== null && box.y + box.height < 480 - 56;
    })
    .toBe(true);
  const target = await sunday.boundingBox();
  if (!target) throw Error("Missing Sunday");
  await send("touchMove", target.y + target.height / 2);
  await expect(sunday).toHaveAttribute("data-over");
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(sunday.locator("[data-session]")).toHaveText([routine.name]);
  await expect(rows.nth(0)).toContainText("Rest");
  await editor
    .getByRole("button", { name: "Reset week to repeating plan", exact: true })
    .click();
  await answer(page, "Reset week");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
});

test("the date card keeps its height when the date changes", async ({
  page,
}) => {
  // Five widths, three pages and several dates each.
  test.setTimeout(300000);
  for (const width of [320, 380, 420, 430, 900]) {
    await page.setViewportSize({ width, height: 800 });
    let week: number | undefined;
    for (const path of ["/", "/food", "/body"]) {
      await page.goto(path);
      await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
      const today = await page.locator("[data-slot=date-nav]").boundingBox();
      await page.goto(`${path}?date=2026-01-06`);
      await expect(
        page.getByRole("link", { name: /^Back to today/ }),
      ).toBeVisible();
      const other = await page.locator("[data-slot=date-nav]").boundingBox();
      expect(other?.height, `${path} at ${width} px`).toBe(today?.height);
      if (path === "/") week = today?.height;
    }
    // Week names a chosen day from another year in full on its own line.
    await page.goto("/?date=2025-12-31");
    const card = page.locator("[data-slot=date-nav]");
    const chosen = card.getByText("Wed 31 Dec 2025 chosen", { exact: true });
    await expect(chosen).toBeVisible();
    expect(
      await chosen.evaluate((line) => line.scrollWidth <= line.clientWidth),
      `the chosen day at ${width} px`,
    ).toBe(true);
    expect((await card.boundingBox())?.height).toBe(week);
    // A range across two other years shrinks to fit rather than lose its end.
    await page.goto("/?date=2020-12-30");
    const range = card.locator("[data-slot=date-label] strong");
    await expect(range).toHaveText("28 Dec 2020 – 3 Jan 2021");
    expect(
      await range.evaluate((title) => title.scrollWidth <= title.clientWidth),
      `the range at ${width} px`,
    ).toBe(true);
    expect((await card.boundingBox())?.height).toBe(week);
  }
});

const highRow: CustomExercise = {
  id: "custom-cable-high-row",
  name: "Cable high row",
  equipment: ["cable-station"],
  load: "cable",
  pattern: "horizontal-pull",
  muscles: ["shoulders", "back"],
  mode: "reps",
  side: false,
  sets: 3,
  min: 12,
  max: 15,
  rest: 75,
  setup: "Set a rope at upper chest height and hold one end in each hand.",
  steps: ["Pull the rope toward your upper chest.", "Return slowly."],
  avoid: "Avoid leaning back.",
};
/** Stores `custom` in the synthetic account's settings and first routine. */
async function writeCustomExercises(page: Page, custom: CustomExercise[]) {
  const owner = await ownerId(page);
  await withDatabase(async (sql, t) => {
    const [row] =
      await sql`SELECT data FROM ${t.records} WHERE owner_id=${owner} AND id=${settingsId}`;
    const settings = settingsSchema.parse(row?.data);
    const [first, ...rest] = settings.routines;
    if (!first) throw Error("Missing routine");
    const next = settingsSchema.parse({
      ...settings,
      customExercises: custom,
      routines: [
        {
          ...first,
          exercises: [...first.exercises, ...custom.map(customPrescription)],
        },
        ...rest,
      ],
    });
    await sql`UPDATE ${t.records} SET data=${sql.json(next)}, revision=revision+1, updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`;
  });
}

test("exercises an assistant wrote show their own guide, even named like a catalogue exercise", async ({
  page,
}) => {
  const sideRaise: CustomExercise = {
    ...highRow,
    id: "custom-side-raise",
    name: "Side raise",
    equipment: ["dumbbells"],
    load: "dumbbell",
    pattern: "isolation",
  };
  await writeCustomExercises(page, [highRow, sideRaise]);
  await page.goto("/guides");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const tile = page.getByRole("link", { name: /^How to do Cable high row,/ });
  await expect(tile).toContainText("Written by your assistant");
  await tile.click();
  await expect(page).toHaveURL(/exercise=custom-cable-high-row/);
  await expect(
    page.getByRole("group", { name: "Cable high row" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Find a demonstration/ }),
  ).toHaveAttribute(
    "href",
    "https://www.youtube.com/results?search_query=Cable%20high%20row%20exercise%20demonstration",
  );
  await expect(
    page.getByText("Pull the rope toward your upper chest."),
  ).toBeVisible();
  await expect(page.getByText("3 × 12–15 reps · Stack weight")).toBeVisible();
  await expect(
    page.getByText("A guide with pictures is available"),
  ).toHaveCount(0);

  // A custom exercise named like a catalogue exercise keeps its own guide.
  await page.goto("/guides?exercise=custom-side-raise");
  const own = page.getByRole("group", { name: "Side raise" });
  await expect(own).toBeVisible();
  await expect(own.getByText("Written by your assistant")).toBeVisible();
  await expect(page.locator("[data-slot=exercise-illustration]")).toHaveCount(
    0,
  );
  const saved = (await records(page)).find((r) => r.id === settingsId)?.data;
  if (saved?.kind !== "settings") throw Error("Missing settings");
  expect(saved.customExercises?.map((e) => e.id)).toEqual([
    highRow.id,
    sideRaise.id,
  ]);
  expect(saved.exerciseLinks).toBeUndefined();
});

const reportsSchema = z.object({
  illustrationReports: z.array(
    z.object({
      exercise: z.string(),
      revision: z.string(),
      reason: z.string(),
      note: z.string(),
      status: z.string(),
    }),
  ),
});
async function illustrationReports(page: Page) {
  return reportsSchema.parse(await (await accountExport(page)).json())
    .illustrationReports;
}

test("an illustration takes one problem report per sheet, from its page or a guide sheet", async ({
  page,
}, info) => {
  const squat = guides.find((guide) => guide.id === "squat");
  if (!squat) throw Error("Missing squat guide");
  try {
    await page.goto("/guides?exercise=squat");
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
    await page.screenshot({
      path: `private/screenshots/report-guide-${info.project.name}.png`,
      fullPage: true,
    });
    const open = page.getByRole("button", {
      name: "Report a problem with this illustration",
    });
    await open.click();
    const form = page.getByRole("dialog", { name: "Report a problem" });
    await expect(form).toContainText("Goblet squat");
    await expect(form.getByRole("radio")).toHaveCount(5);
    await expect(form.locator(".bent-radio-option")).toHaveText([
      "Doesn't match the video",
      "Body position looks wrong",
      "Equipment looks wrong",
      "Labels are wrong",
      "Other",
    ]);
    await form.getByRole("button", { name: "Send report" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "Choose what looks wrong.",
    );
    await form.getByRole("radio", { name: "Other" }).click();
    await form.getByRole("button", { name: "Send report" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "Add a note that says what looks wrong.",
    );
    // Other needs a note, so its label drops "(optional)".
    await form
      .getByRole("textbox", { name: "Note", exact: true })
      .fill("  The dumbbell has no handle  ");
    await page.screenshot({
      path: `private/screenshots/report-form-${info.project.name}.png`,
    });
    await form.getByRole("button", { name: "Send report" }).click();
    await expect(form.getByRole("status")).toContainText("Report sent");
    await expect(form.getByRole("button", { name: "Done" })).toBeFocused();
    await page.screenshot({
      path: `private/screenshots/report-sent-${info.project.name}.png`,
    });
    await form.getByRole("button", { name: "Done" }).click();
    await expect(form).toBeHidden();
    await expect(open).toBeFocused();
    expect(await illustrationReports(page)).toEqual([
      {
        exercise: "squat",
        revision: squat.revision,
        reason: "other",
        note: "The dumbbell has no handle",
        status: "open",
      },
    ]);

    // Reporting the same sheet from a guide sheet replaces the reason and note.
    await page.goto("/?date=2026-01-05");
    await page
      .getByRole("button", { name: "How to do Goblet squat", exact: true })
      .first()
      .click();
    const guide = page.getByRole("dialog", { name: "Goblet squat" });
    await guide
      .getByRole("button", { name: "Report a problem with this illustration" })
      .click();
    await form.getByRole("radio", { name: "Labels are wrong" }).click();
    await form.getByRole("button", { name: "Send report" }).click();
    await expect(form.getByRole("status")).toContainText("Report updated");
    await expect(form.getByRole("status")).toContainText(
      "You'd already reported this illustration",
    );
    await form.getByRole("button", { name: "Done" }).click();
    await expect(form).toBeHidden();
    await expect(guide).toBeVisible();
    expect(
      (await illustrationReports(page)).map(({ reason, note }) => ({
        reason,
        note,
      })),
    ).toEqual([{ reason: "labels", note: "" }]);

    // A report sent after the sheet closed and opened again waits for the
    // earlier one, so Fitness saves the later reason last, and the earlier
    // reply doesn't change the reopened sheet.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let sends = 0;
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() === "POST") sends += 1;
      if (sends === 1) await held;
      await route.continue();
    });
    await guide
      .getByRole("button", { name: "Report a problem with this illustration" })
      .click();
    await form.getByRole("radio", { name: "Equipment looks wrong" }).click();
    await form.getByRole("button", { name: "Send report" }).click();
    await expect.poll(() => sends).toBe(1);
    await form.getByRole("button", { name: "Close report" }).click();
    await guide
      .getByRole("button", { name: "Report a problem with this illustration" })
      .click();
    await form
      .getByRole("radio", { name: "Body position looks wrong" })
      .click();
    await form.getByRole("button", { name: "Send report" }).click();
    // The form keeps the values it's sending until Fitness replies.
    await expect(form.getByRole("button", { name: "Sending…" })).toBeDisabled();
    await expect(
      form.getByRole("radio", { name: "Other", exact: true }),
    ).toBeDisabled();
    await expect(form.getByRole("textbox")).toBeDisabled();
    expect(sends).toBe(1);
    release();
    await expect(form.getByRole("status")).toContainText("Report updated");
    expect(sends).toBe(2);
    await page.unroute("**/_serverFn/**");
    await form.getByRole("button", { name: "Done" }).click();
    expect(
      (await illustrationReports(page)).map(({ reason }) => reason),
    ).toEqual(["body"]);

    // Cancel leaves the report as it was.
    await guide
      .getByRole("button", { name: "Report a problem with this illustration" })
      .click();
    await expect(form.getByRole("radio", { name: "Other" })).not.toBeChecked();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toBeHidden();
    expect(await illustrationReports(page)).toHaveLength(1);
  } finally {
    await removeIllustrationReports();
  }
});

test("a current page sends the changes an older page queued", async ({
  page,
  context,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const owner = await ownerId(page);
  // Pages from releases before records contract 5 queue under v1.
  const legacy = `fitness:pending:v1:${owner}:`;
  // Fitness keeps one weigh-in a day.
  const weighIn = (date: string, at: number) => ({
    request: {
      id: crypto.randomUUID(),
      revision: 0,
      operationId: crypto.randomUUID(),
      data: { kind: "weight", date, kg: 81.5 },
    },
    at,
  });
  const queue = (target: Page, item: ReturnType<typeof weighIn>) =>
    target.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: legacy + item.request.operationId,
      value: JSON.stringify(item),
    });
  const saved = async (id: string) =>
    (await records(page)).some((r) => r.id === id);
  const pendingKeys = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:"),
      ),
    );

  // Queued before this page opened.
  const before = weighIn("2026-01-05", Date.now());
  await queue(page, before);
  await page.reload();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect.poll(() => saved(before.request.id)).toBe(true);
  await expect.poll(pendingKeys).toEqual([]);

  // Queued by another tab while this page is open.
  const other = await context.newPage();
  await other.goto("/privacy");
  const during = weighIn("2026-01-04", Date.now() + 1);
  await queue(other, during);
  await expect.poll(() => saved(during.request.id)).toBe(true);
  await expect.poll(pendingKeys).toEqual([]);
  await other.close();
});

test("a replayed save keeps the newer version this page loaded", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const owner = await ownerId(page);
  const prefix = `fitness:pending:v2:${owner}:`;
  const id = crypto.randomUUID();
  const change = (revision: number, kg: number, at: number) => ({
    request: {
      id,
      revision,
      operationId: crypto.randomUUID(),
      data: { kind: "weight", date: "2026-01-05", kg },
    },
    at,
  });
  const queue = (item: ReturnType<typeof change>) =>
    page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: prefix + item.request.operationId,
      value: JSON.stringify(item),
    });
  const revision = async () =>
    (await records(page)).find((r) => r.id === id)?.revision;
  const pendingKeys = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:"),
      ),
    );
  await openBodyweight(page);
  const first = change(0, 81.5, Date.now());
  await queue(first);
  await page.reload();
  await expect.poll(revision).toBe(1);
  await queue(change(1, 82.4, Date.now() + 1));
  await page.reload();
  await expect.poll(revision).toBe(2);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("82.4 kg");

  // The first change again, as a page does when Fitness saved it but the
  // reply was lost. Fitness answers with its original receipt, and the
  // page keeps the newer weigh-in it loaded.
  await queue(first);
  await page.reload();
  await expect.poll(pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(page.locator("[data-slot=big-number]")).toHaveText("82.4 kg");
  expect(await revision()).toBe(2);
});

test("a replayed save of a weigh-in removed elsewhere stays removed when the next load fails", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const owner = await ownerId(page);
  const prefix = `fitness:pending:v2:${owner}:`;
  const id = crypto.randomUUID();
  const change = (revision: number, kg: number | null, at: number) => ({
    request: {
      id,
      revision,
      operationId: crypto.randomUUID(),
      data: kg === null ? null : { kind: "weight", date: "2026-01-05", kg },
    },
    at,
  });
  const queue = (item: ReturnType<typeof change>) =>
    page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: prefix + item.request.operationId,
      value: JSON.stringify(item),
    });
  const saved = async () => (await records(page)).some((r) => r.id === id);
  const pendingKeys = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:"),
      ),
    );
  await openBodyweight(page);
  const first = change(0, 81.5, Date.now());
  await queue(first);
  await page.reload();
  await expect.poll(saved).toBe(true);
  // Another device removes the weigh-in.
  await queue(change(1, null, Date.now() + 1));
  await page.reload();
  await expect.poll(saved).toBe(false);
  await expect.poll(pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");

  // The page sends the first change again, as when Fitness saved it but
  // the reply was lost, then can't load the account afterwards.
  let sent = false;
  let refused = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() === "POST") {
      const response = await withoutDetails(route.fetch());
      sent = true;
      return route.fulfill({ response });
    }
    if (!sent) return route.continue();
    const response = await withoutDetails(route.fetch());
    const text = await response.text();
    if (text.includes('"records"') && text.includes('"owner"')) {
      refused += 1;
      return route.abort();
    }
    return route.fulfill({ response, body: text });
  });
  await queue(first);
  await page.reload();
  await expect.poll(pendingKeys).toEqual([]);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");
  await page.unroute("**/_serverFn/**");
  expect(await saved()).toBe(false);
});

/**
 * A serialized server function reply without the `keys` fields of any
 * object in it, as releases before the reply markers send it.
 */
function withoutFields(text: string, fields: readonly string[]) {
  let removed = 0;
  const strip = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(strip);
    if (!node || typeof node !== "object") return;
    const keys: unknown = Reflect.get(node, "k");
    const values: unknown = Reflect.get(node, "v");
    if (Array.isArray(keys) && Array.isArray(values))
      for (const field of fields) {
        const at = keys.indexOf(field);
        if (at === -1) continue;
        keys.splice(at, 1);
        values.splice(at, 1);
        if (typeof Reflect.get(node, "s") === "number")
          Reflect.set(node, "s", keys.length);
        removed += 1;
      }
    Object.values(node).forEach(strip);
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { text, removed };
  }
  strip(parsed);
  return { text: JSON.stringify(parsed), removed };
}

type QueuedWeighIn = {
  request: {
    id: string;
    revision: number;
    operationId: string;
    data: { kind: string; date: string; kg: number } | null;
  };
  at: number;
  acknowledgedAt?: number;
};
/** Queues weigh-in changes on the page, as a page of this release or an older one does. */
async function weighInQueue(page: Page) {
  const owner = await ownerId(page);
  const id = crypto.randomUUID();
  const change = (revision: number, kg: number | null, at = Date.now()) =>
    ({
      request: {
        id,
        revision,
        operationId: crypto.randomUUID(),
        data: kg === null ? null : { kind: "weight", date: "2026-01-05", kg },
      },
      at,
    }) satisfies QueuedWeighIn;
  const key = (item: QueuedWeighIn, version: "v1" | "v2") =>
    `fitness:pending:${version}:${owner}:${item.request.operationId}`;
  const queue = (item: QueuedWeighIn, version: "v1" | "v2" = "v2") =>
    page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: key(item, version),
      value: JSON.stringify(item),
    });
  const stored = (item: QueuedWeighIn, version: "v1" | "v2") =>
    page.evaluate(
      (key) => {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as QueuedWeighIn) : null;
      },
      key(item, version),
    );
  const saved = async () => (await records(page)).some((r) => r.id === id);
  const pendingKeys = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("fitness:pending:"),
      ),
    );
  return { change, queue, stored, saved, pendingKeys };
}
/**
 * Routes server functions as an earlier Fitness release answers them,
 * without `fields` in save replies, and drops every load after the first
 * save. Returns how many replies lost a field and how many loads dropped.
 */
async function olderReplies(page: Page, fields: readonly string[]) {
  const counts = { stripped: 0, refused: 0 };
  let sent = false;
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() === "POST") {
      const response = await withoutDetails(route.fetch());
      sent = true;
      const reply = withoutFields(await response.text(), fields);
      if (reply.removed) counts.stripped += 1;
      return route.fulfill({ response, body: reply.text });
    }
    if (!sent) return route.continue();
    const response = await withoutDetails(route.fetch());
    const text = await response.text();
    if (text.includes('"records"') && text.includes('"owner"')) {
      counts.refused += 1;
      return route.abort();
    }
    return route.fulfill({ response, body: text });
  });
  return counts;
}
const markers = ["replayed", "first"] as const;

test("a first reply repeated without markers, as earlier releases send it, can't bring back a weigh-in removed elsewhere", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const first = q.change(0, 81.5);
  await q.queue(first);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  // Another device removes the weigh-in.
  await q.queue(q.change(1, null, Date.now() + 1));
  await page.reload();
  await expect.poll(q.saved).toBe(false);
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");

  // The page sends the first change again, as when Fitness saved it but
  // the reply was lost, then can't load the account afterwards.
  const counts = await olderReplies(page, markers);
  await q.queue(first);
  await page.reload();
  // The reply doesn't say whether it was a first save, so the change
  // waits, out of view, for a load.
  await expect
    .poll(() => q.stored(first, "v2"))
    .toMatchObject({
      acknowledgedAt: expect.any(Number),
    });
  await expect.poll(() => counts.refused).toBeGreaterThan(0);
  expect(counts.stripped).toBe(1);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");
  // Once a load succeeds, it settles the change as Fitness has it.
  await page.unroute("**/_serverFn/**");
  await page.reload();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");
  expect(await q.saved()).toBe(false);
});

test("a change an older page queued can't bring back a weigh-in removed elsewhere", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const first = q.change(0, 81.5);
  await q.queue(first);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  await q.queue(q.change(1, null, Date.now() + 1));
  await page.reload();
  await expect.poll(q.saved).toBe(false);
  await expect.poll(q.pendingKeys).toEqual([]);

  // An older page sent the change, lost the reply and kept it in its own
  // queue.
  const counts = await olderReplies(page, markers);
  await q.queue(first, "v1");
  await page.reload();
  await expect
    .poll(() => q.stored(first, "v1"))
    .toMatchObject({
      acknowledgedAt: expect.any(Number),
    });
  await expect.poll(() => counts.refused).toBeGreaterThan(0);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");
  await page.unroute("**/_serverFn/**");
  await page.reload();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("— kg");
  expect(await q.saved()).toBe(false);
});

test("an unsent change an older page queued shows once Fitness marks its first save, even when the next load fails", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // Drop the loads after the save, and keep the reply as Fitness sends it.
  const counts = await olderReplies(page, []);
  await q.queue(q.change(0, 81.5), "v1");
  await page.reload();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect.poll(() => counts.refused).toBeGreaterThan(0);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("81.5 kg");
  await page.unroute("**/_serverFn/**");
  expect(await q.saved()).toBe(true);
});

test("an unsent change an older page queued is kept until a load shows it when Fitness doesn't mark its first save", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const counts = await olderReplies(page, markers);
  const unsent = q.change(0, 81.5);
  await q.queue(unsent, "v1");
  await page.reload();
  await expect
    .poll(() => q.stored(unsent, "v1"))
    .toMatchObject({
      acknowledgedAt: expect.any(Number),
    });
  await expect.poll(() => counts.refused).toBeGreaterThan(0);
  expect(counts.stripped).toBe(1);
  expect(await q.saved()).toBe(true);
  // It isn't sent again; the next load that succeeds settles and shows it.
  await page.unroute("**/_serverFn/**");
  await page.reload();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("81.5 kg");
});

test("a change waiting for a load settles by itself once the page is back online", async ({
  page,
  context,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // Fitness answers without markers, then the load after the save fails.
  const counts = await olderReplies(page, markers);
  const waiting = q.change(0, 81.5);
  await q.queue(waiting);
  await page.reload();
  await expect
    .poll(() => q.stored(waiting, "v2"))
    .toMatchObject({
      acknowledgedAt: expect.any(Number),
    });
  await expect.poll(() => counts.refused).toBeGreaterThan(0);
  await page.unroute("**/_serverFn/**");
  // The connection drops and comes back; nothing else is done on the page.
  await context.setOffline(true);
  await context.setOffline(false);
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("81.5 kg");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
});

test("a page whose first load failed loads again by itself once back online, and settles a waiting change", async ({
  page,
  context,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // A change Fitness saved and answered without markers waits for a load.
  const saved = q.change(0, 81.5);
  await q.queue(saved);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  await q.queue({ ...saved, acknowledgedAt: Date.now() });
  // The page opens while Fitness can't be reached.
  let refused = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await withoutDetails(route.fetch());
    const text = await response.text();
    if (text.includes('"records"') && text.includes('"owner"')) {
      refused += 1;
      return route.abort();
    }
    return route.fulfill({ response, body: text });
  });
  // Opened from outside the app, the page reads the account itself.
  await openFromOutside(page);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect.poll(q.pendingKeys).toHaveLength(1);
  // The connection comes back; nothing else is done on the page.
  await page.unroute("**/_serverFn/**");
  await context.setOffline(true);
  await context.setOffline(false);
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("81.5 kg");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
});

test("a save that fails after the page came back online is sent again by itself", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // Saves that start before the test releases them hang, then fail.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let releasing = false;
  let held = 0;
  let failed = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (releasing || route.request().method() !== "POST")
      return route.continue();
    held += 1;
    await released;
    await route.abort();
    failed += 1;
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect.poll(() => held).toBe(1);
  // The connection drops and comes back while the save is still going
  // (Chromium's offline mode would fail it at once), then it fails.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  releasing = true;
  release();
  await expect.poll(() => failed).toBe(1);
  await page.unroute("**/_serverFn/**");
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // Fitness has the weigh-in.
  await expect
    .poll(async () => JSON.stringify(await records(page)))
    .toContain('"date":"2026-01-05","kg":70');
});

test("the load after a save, when it fails for want of a connection, runs once the page is back online", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // The save goes through; the load after it hangs, then fails.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let saved = false;
  let held = 0;
  let loadsAfter = 0;
  let failing = true;
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      saved = true;
      return route.continue();
    }
    if (!saved || !isLoad(request.url())) return route.continue();
    if (!failing) {
      loadsAfter += 1;
      return route.continue();
    }
    held += 1;
    await released;
    await route.abort();
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect.poll(() => held).toBe(1);
  release();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect.poll(q.pendingKeys).toEqual([]);
  // Back online, the load runs again by itself.
  failing = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => loadsAfter).toBeGreaterThan(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.unroute("**/_serverFn/**");
});

test("Retry connection runs the load a failed pass left due once, and again when another tab asks during it", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const owner = await ownerId(page);
  await openBodyweight(page);
  // The save goes through; the load after it fails. The retry's load
  // hangs until the test releases it.
  let saved = false;
  let failing = true;
  let holding = false;
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let loadsAfter = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      saved = true;
      return route.continue();
    }
    if (!saved || !isLoad(request.url())) return route.continue();
    if (failing) return route.abort();
    loadsAfter += 1;
    if (holding && loadsAfter === 1) await released;
    return route.continue();
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect.poll(() => loadsAfter).toBe(1);
  // No second load follows it.
  await page.waitForTimeout(1500);
  expect(loadsAfter).toBe(1);

  // Again, but another tab changes this account's queue while the
  // retry's load is still going, so one more load follows it.
  failing = true;
  holding = true;
  saved = false;
  loadsAfter = 0;
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-06");
  await page.getByLabel("Weight · kg", { exact: true }).fill("71");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect.poll(() => loadsAfter).toBe(1);
  // Counts the storage events this tab receives for the probe; the page's
  // own listener, added first, has run by the time one is counted.
  await page.evaluate(() => {
    window.addEventListener("storage", (event) => {
      if (event.key?.endsWith(":probe"))
        document.body.dataset.probes = String(
          Number(document.body.dataset.probes ?? "0") + 1,
        );
    });
  });
  await requestReloadFromTab(page, owner);
  await expect(page.locator("body")).toHaveAttribute("data-probes", "2");
  release();
  await expect.poll(() => loadsAfter).toBe(2);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.unroute("**/_serverFn/**");
});

/** `text`, a server function's body, with its `field` string set to `value`. */
function withString(text: string, field: string, value: string) {
  let changed = 0;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const keys: unknown = Reflect.get(node, "k");
    const values: unknown = Reflect.get(node, "v");
    if (Array.isArray(keys) && Array.isArray(values)) {
      const at = keys.indexOf(field);
      const current: unknown = values[at];
      if (at !== -1 && current && typeof current === "object") {
        Reflect.set(current, "s", value);
        changed += 1;
      }
    }
    Object.values(node).forEach(visit);
  };
  const parsed: unknown = JSON.parse(text);
  visit(parsed);
  return { text: JSON.stringify(parsed), changed };
}

test("Fitness refuses a save queued for another account and the change stays in the browser", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // The save names an account other than the one signed in.
  let renamed = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (!isSave(request.url())) return route.continue();
    const body = withString(
      request.postData() ?? "",
      "owner",
      "user_someone_else",
    );
    renamed += body.changed;
    return route.continue({ postData: body.text });
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "This change was made in another account, so it wasn't saved. It stays in this browser until that account signs in here.",
  );
  expect(renamed).toBeGreaterThan(0);
  await expect.poll(q.pendingKeys).toHaveLength(1);
  // Sent for the right account, it saves.
  await page.unroute("**/_serverFn/**");
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect
    .poll(async () => JSON.stringify(await records(page)))
    .toContain('"date":"2026-01-05","kg":70');
});

test("a load Fitness doesn't answer fails after its deadline, and the next one runs", async ({
  page,
}) => {
  test.setTimeout(120000);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // The first load hangs and never gets an answer.
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  let hung = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!isLoad(route.request().url()) || hung > 0) return route.continue();
    hung += 1;
    await stopped;
    await route.abort().catch(() => undefined);
  });
  await openFromOutside(page);
  await expect.poll(() => hung).toBe(1);
  await expect(page.getByRole("alert")).toContainText(
    "byo.fitness didn't answer in time. Your changes stay in this browser.",
    { timeout: 45000 },
  );
  // The lane moves on: Retry connection's load runs and answers.
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  stop();
  await page.unroute("**/_serverFn/**");
});

test("the account opens, saves and retries without AbortSignal.any or AbortSignal.timeout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, "any");
    Reflect.deleteProperty(AbortSignal, "timeout");
  });
  // The first load fails once, so Retry connection shows.
  let failed = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!isLoad(route.request().url()) || failed > 0) return route.fallback();
    failed += 1;
    await route.abort();
  });
  await openFromOutside(page);
  await expect(
    page.getByRole("button", { name: "Retry connection" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      ["any", "timeout"].some((name) => name in AbortSignal),
    ),
  ).toBe(false);
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.unroute("**/_serverFn/**");
  await openBodyweight(page);
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect
    .poll(async () => JSON.stringify(await records(page)))
    .toContain('"date":"2026-01-05","kg":70');
  expect(errors).toEqual([]);
});

test("a save Fitness kept but whose reply was lost is sent again with its operation and keeps a newer edit", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // Fitness saves the weigh-in, and its reply never arrives.
  const sent: string[] = [];
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (!isSave(request.url())) return route.fallback();
    sent.push(request.postData() ?? "");
    if (sent.length > 1) return route.continue();
    await withoutDetails(route.fetch());
    await route.abort();
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(
    page.getByRole("button", { name: "Retry connection" }),
  ).toBeVisible();
  const [key] = await q.pendingKeys();
  const operationId = key?.split(":").at(-1) ?? "";
  expect(operationId).toMatch(/^[0-9a-f-]{36}$/);
  const saved = (await records(page)).filter(
    (r) => r.data?.kind === "weight" && r.data.date === "2026-01-05",
  );
  expect(saved).toHaveLength(1);
  // Another device changes it to 82 kg before the page tries again.
  await changeElsewhere(saved[0]?.id ?? "", 82);
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText(
    /^82(\.0)? kg$/,
  );
  // The same operation went out twice, and Fitness kept one weigh-in.
  expect(sent).toHaveLength(2);
  for (const body of sent) expect(body).toContain(operationId);
  expect(
    (await records(page)).filter(
      (r) => r.data?.kind === "weight" && r.data.date === "2026-01-05",
    ),
  ).toHaveLength(1);
  await page.unroute("**/_serverFn/**");
});

const outdated =
  "byo.fitness has been updated. Reload this page to keep syncing. Your changes stay in this browser until then.";

test("a page answered by a deployment from before records contract 5 asks to be reloaded", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // That deployment's load leaves out the records contract.
  let stripped = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!isLoad(route.request().url())) return route.continue();
    const response = await withoutDetails(route.fetch());
    const reply = withoutFields(await response.text(), ["contract"]);
    stripped += reply.removed;
    return route.fulfill({ response, body: reply.text });
  });
  await openFromOutside(page);
  await expect(page.getByRole("alert")).toContainText(outdated);
  expect(stripped).toBeGreaterThan(0);
});

test("a save answered by a deployment from before records contract 5 asks to reload and keeps the change", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  // That deployment reads a save as the change alone, so it refuses this
  // page's, and its load leaves out the records contract.
  const counts = { saves: 0, loads: 0 };
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = withoutFields(request.postData() ?? "", ["request"]);
      counts.saves += body.removed;
      return route.continue({ postData: body.text });
    }
    if (!isLoad(request.url())) return route.continue();
    const response = await withoutDetails(route.fetch());
    const reply = withoutFields(await response.text(), ["contract"]);
    counts.loads += reply.removed;
    return route.fulfill({ response, body: reply.text });
  });
  await page.getByLabel("Date (weigh-in)", { exact: true }).fill("2026-01-05");
  await page.getByLabel("Weight · kg", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(page.getByRole("alert")).toContainText(outdated);
  expect(counts.saves).toBeGreaterThan(0);
  expect(counts.loads).toBeGreaterThan(0);
  await expect.poll(q.pendingKeys).toHaveLength(1);
});

/** Whether `url` calls the server function that loads an account's records. */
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
const isLoad = (url: string) => serverFn(url)?.startsWith("load_") ?? false;
const isSave = (url: string) => serverFn(url)?.startsWith("save_") ?? false;

/**
 * Holds the reply to the next save until `release`, as Fitness answered it
 * then. `loads` counts the loads that start once it is held: the first goes
 * through and the rest fail, so the load after the pass that sent it fails.
 */
async function holdSaveReply(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const state = { held: 0, loads: 0 };
  await page.route("**/_serverFn/**", async (route) => {
    const url = route.request().url();
    if (isSave(url) && state.held === 0) {
      const response = await withoutDetails(route.fetch());
      const body = await response.text();
      state.held += 1;
      await released;
      return route.fulfill({ response, body });
    }
    if (state.held === 0 || !isLoad(url)) return route.fallback();
    state.loads += 1;
    return state.loads === 1 ? route.continue() : route.abort();
  });
  return { state, release };
}
/** Changes the weigh-in `id` as another device does, to `kg`, or removes it with null. */
async function changeElsewhere(id: string, kg: number | null) {
  await withDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, deleted=${kg === null}, data=${kg === null ? null : sql.json({ kind: "weight", date: "2026-01-05", kg })} WHERE id=${id}`,
  );
}
/**
 * Loads again while a save is in flight: another tab writes a queue entry
 * this page can't read, the page offers Retry connection, and Retry runs a
 * load. The other tab then removes the entry, and the page carries on.
 */
async function retryWhileSaving(page: Page) {
  const owner = await ownerId(page);
  const other = await page.context().newPage();
  await other.goto("/privacy");
  const key = `fitness:pending:v2:${owner}:unreadable`;
  await other.evaluate((key) => localStorage.setItem(key, "{"), key);
  await page.getByRole("button", { name: "Retry connection" }).click();
  await other.evaluate((key) => localStorage.removeItem(key), key);
  await other.close();
  // Once the entry is gone the warning clears without another retry.
  await expect(
    page.getByRole("button", { name: "Retry connection" }),
  ).toHaveCount(0);
}

test("a load requested during a replayed save waits for its reply, then shows the newer weigh-in", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const first = q.change(0, 81.5);
  await q.queue(first);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  // The page sends the change again, as when the reply was lost. Fitness
  // answers with the weigh-in as it has it then, 81.5 kg.
  const hold = await holdSaveReply(page);
  await q.queue(first);
  await page.reload();
  await expect.poll(() => hold.state.held).toBe(1);
  // Another device changes it to 82 kg, and the page loads again.
  await changeElsewhere(first.request.id, 82);
  await retryWhileSaving(page);
  // The sync lane runs the load after the save's reply, never alongside it.
  await page.waitForTimeout(1000);
  expect(hold.state.loads).toBe(0);
  hold.release();
  // The load after that pass fails, so nothing corrects a stale reply.
  await expect.poll(() => hold.state.loads).toBeGreaterThan(1);
  await expect(page.locator("[data-slot=big-number]")).toHaveText(
    /^82(\.0)? kg$/,
  );
  await page.unroute("**/_serverFn/**");
});

test("a load requested during a replayed removal waits for its reply, then shows the weigh-in added back", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const first = q.change(0, 81.5);
  await q.queue(first);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  const removal = q.change(1, null, Date.now() + 1);
  await q.queue(removal);
  await page.reload();
  await expect.poll(q.saved).toBe(false);
  await expect.poll(q.pendingKeys).toEqual([]);
  // The removal is sent again; Fitness answers that the weigh-in is gone.
  const hold = await holdSaveReply(page);
  await q.queue(removal);
  await page.reload();
  await expect.poll(() => hold.state.held).toBe(1);
  // Another device adds it back, at 83 kg, and the page loads again.
  await changeElsewhere(first.request.id, 83);
  await retryWhileSaving(page);
  // The sync lane runs the load after the save's reply, never alongside it.
  await page.waitForTimeout(1000);
  expect(hold.state.loads).toBe(0);
  hold.release();
  await expect.poll(() => hold.state.loads).toBeGreaterThan(1);
  await expect(page.locator("[data-slot=big-number]")).toHaveText(
    /^83(\.0)? kg$/,
  );
  await page.unroute("**/_serverFn/**");
});

test("accepting a proposal while a replayed save is in flight shows the newer load", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const owner = await ownerId(page);
  const q = await weighInQueue(page);
  const first = q.change(0, 81.5);
  await q.queue(first);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  await withDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(
        storePlan({
          summary: "Two strength days.",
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
      )})`,
  );
  await page.goto("/proposal");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // The decision's reply waits until the test lets it through.
  let decide = () => {};
  const decided = new Promise<void>((resolve) => (decide = resolve));
  let deciding = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!serverFn(route.request().url())?.startsWith("decidePlanProposal_"))
      return route.fallback();
    const response = await withoutDetails(route.fetch());
    const body = await response.text();
    deciding += 1;
    await decided;
    return route.fulfill({ response, body });
  });
  const hold = await holdSaveReply(page);
  await page.getByRole("button", { name: "Accept plan" }).click();
  await expect.poll(() => deciding).toBe(1);
  // Meanwhile another tab sends the weigh-in change again, and Fitness
  // answers with it as it has it then, 81.5 kg.
  const other = await page.context().newPage();
  await other.goto("/privacy");
  await other.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: `fitness:pending:v2:${owner}:${first.request.operationId}`,
    value: JSON.stringify(first),
  });
  await other.close();
  await expect.poll(() => hold.state.held).toBe(1);
  // Another device changes it to 82 kg. Accepting then loads the account
  // while the save's reply is still held.
  await changeElsewhere(first.request.id, 82);
  decide();
  // Time for a load that doesn't wait for the save to finish first.
  await page.waitForTimeout(1000);
  hold.release();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => hold.state.loads).toBeGreaterThan(1);
  await page.unroute("**/_serverFn/**");
  await openBodyweight(page);
  await expect(page.locator("[data-slot=big-number]")).toHaveText(
    /^82(\.0)? kg$/,
  );
});

test("a page back online before its first load fails loads again by itself when the failure arrives", async ({
  page,
}) => {
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const q = await weighInQueue(page);
  await openBodyweight(page);
  const saved = q.change(0, 81.5);
  await q.queue(saved);
  await page.reload();
  await expect.poll(q.saved).toBe(true);
  await q.queue({ ...saved, acknowledgedAt: Date.now() });
  // Record loads that start before the test releases them hang, then fail.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let releasing = false;
  let held = 0;
  let failed = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (releasing || !isLoad(route.request().url())) return route.continue();
    held += 1;
    await released;
    await route.abort();
    failed += 1;
  });
  // Opened from outside the app, the page reads the account itself.
  await openFromOutside(page);
  await expect.poll(() => held).toBeGreaterThan(0);
  await expect.poll(q.pendingKeys).toHaveLength(1);
  // The connection drops and comes back while those loads are still
  // going (Chromium's offline mode would fail them at once), then they fail.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  releasing = true;
  release();
  await expect.poll(() => failed).toBe(held);
  await page.unroute("**/_serverFn/**");
  await expect.poll(q.pendingKeys).toEqual([]);
  await expect(page.locator("[data-slot=big-number]")).toHaveText("81.5 kg");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
});

/** `text`, a server function reply, with its records contract set to `contract`. */
function withContract(text: string, contract: number) {
  let changed = 0;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const keys: unknown = Reflect.get(node, "k");
    const values: unknown = Reflect.get(node, "v");
    if (Array.isArray(keys) && Array.isArray(values)) {
      const at = keys.indexOf("contract");
      const value: unknown = values[at];
      if (at !== -1 && value && typeof value === "object") {
        if (typeof Reflect.get(value, "s") === "number") {
          Reflect.set(value, "s", contract);
          changed += 1;
        }
      } else if (at !== -1 && typeof value === "number") {
        values[at] = contract;
        changed += 1;
      }
    }
    Object.values(node).forEach(visit);
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { text, changed };
  }
  visit(parsed);
  return { text: JSON.stringify(parsed), changed };
}

test("while Fitness stores contract 4, a guide says an exercise contract 5 added isn't available in routines yet", async ({
  page,
}) => {
  let changed = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (!isLoad(route.request().url())) return route.continue();
    const response = await withoutDetails(route.fetch());
    const reply = withContract(await response.text(), 4);
    changed += reply.changed;
    return route.fulfill({ response, body: reply.text });
  });
  await openFromOutside(page, "/guides?exercise=leg-press");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(
    page.getByRole("group", { name: "Seated leg press" }),
  ).toBeVisible();
  expect(changed).toBeGreaterThan(0);
  await expect(
    page.getByText(
      "Not in your routines. This exercise isn't available in routines yet.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Add it to a routine from Repeating week."),
  ).toHaveCount(0);
  await navigateInApp(page, "/guides?exercise=face-pull");
  await expect(
    page.getByText(
      "Not in your routines. This exercise isn't available in routines yet.",
    ),
  ).toBeVisible();
});

test("catalogue exercises without an illustration show their written guide and video", async ({
  page,
}) => {
  const legPress = guides.find((guide) => guide.id === "leg-press");
  if (!legPress) throw Error("Missing the leg press guide");
  const facePull: CustomExercise = {
    ...highRow,
    id: "custom-face-pull",
    name: "Face pull",
  };
  await writeCustomExercises(page, [facePull]);
  await page.goto("/guides");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const tile = page.getByRole("link", { name: /^How to do Seated leg press,/ });
  await expect(
    tile.locator("[data-slot=exercise-thumb][data-empty]"),
  ).toHaveCount(1);
  await expect(tile).not.toContainText("Written by your assistant");
  await tile.click();
  await expect(page).toHaveURL(/exercise=leg-press$/);
  await expect(
    page.getByRole("group", { name: "Seated leg press" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=page-eyebrow]")).toHaveCount(0);
  await expect(page.locator("[data-slot=exercise-illustration]")).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", {
      name: "Report a problem with this illustration",
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /Watch tutorial/ }),
  ).toHaveAttribute(
    "href",
    `https://www.youtube.com/watch?v=${legPress.video}`,
  );
  await expect(page.getByText(legPress.setup)).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Seated leg press" })
      .getByText("Written by your assistant"),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "Not in your routines. Add it to a routine from Repeating week.",
    ),
  ).toBeVisible();

  // A face pull switched to the catalogue earlier opens the catalogue's
  // face pull, which has no illustration yet.
  const owner = await ownerId(page);
  await withDatabase(async (sql, t) => {
    const [row] =
      await sql`SELECT data FROM ${t.records} WHERE owner_id=${owner} AND id=${settingsId}`;
    const settings = settingsSchema.parse(row?.data);
    const next = settingsSchema.parse({
      ...settings,
      customExercises: undefined,
      routines: settings.routines.map((routine) => ({
        ...routine,
        exercises: routine.exercises.filter((e) => e.id !== facePull.id),
      })),
      exerciseLinks: { [facePull.id]: "face-pull" },
    });
    await sql`UPDATE ${t.records} SET data=${sql.json(next)}, revision=revision+1, updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`;
  });
  await page.goto(`/guides?exercise=${facePull.id}`);
  await expect(
    page.getByRole("group", { name: "Cable face pull" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=exercise-illustration]")).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: /Watch tutorial/ }),
  ).toBeVisible();
});

test("a proposal shows the exercises an assistant wrote and accepting saves them", async ({
  page,
}) => {
  const owner = await ownerId(page);
  const plan = storePlan({
    summary: "Upper and lower sessions with a cable station.",
    schedule: ["strength", "rest", "rest", "rest", "strength", "rest", "rest"],
    customExercises: [highRow],
    routines: [
      {
        name: "Upper",
        exercises: [
          { id: "bench", sets: 3, min: 8, max: 12 },
          { id: highRow.id, sets: 3, min: 12, max: 15 },
        ],
      },
      { name: "Lower", exercises: [{ id: "squat", sets: 3, min: 8, max: 12 }] },
    ],
  });
  await withDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(plan)})`,
  );
  await page.goto("/proposal");
  await expect(
    page.getByRole("heading", { name: "New training plan" }),
  ).toBeVisible();
  const exercise = page.locator("[data-slot=proposal-exercise]", {
    hasText: "Cable high row",
  });
  await expect(exercise).toContainText("Written by your assistant");
  await expect(exercise).toContainText("3 × 12–15 reps · Stack weight");
  const written = page.locator("[data-slot=proposal-written]");
  await expect(
    written.getByRole("heading", { name: "Written by your assistant" }),
  ).toBeVisible();
  await written.getByText("Cable high row").click();
  await expect(
    written.getByText("Pull the rope toward your upper chest."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Accept plan" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const saved = (await records(page)).find((r) => r.id === settingsId)?.data;
  if (saved?.kind !== "settings") throw Error("Missing settings");
  expect(saved.customExercises).toEqual([highRow]);
  await page.goto(`/guides?exercise=${highRow.id}`);
  await expect(
    page
      .getByRole("group", { name: "Cable high row" })
      .getByText("Written by your assistant"),
  ).toBeVisible();
});

test("a running proposal separates dated blocks from ongoing weekly runs and renders interactive run timelines", async ({
  page,
  isMobile,
}) => {
  await page.setViewportSize({ width: 1120, height: 900 });
  const owner = await ownerId(page);
  const current = (await records(page)).find((r) => r.id === settingsId)?.data;
  if (current?.kind !== "settings") throw Error("Missing settings");
  const today = localDate(current.timezone);
  const weekStart = mondayOf(today);
  const firstUpcoming = (offset: number) => {
    const candidate = addDays(weekStart, offset);
    return candidate < today ? addDays(candidate, 7) : candidate;
  };
  const w1Tue = firstUpcoming(1);
  const w1Sat = firstUpcoming(5);
  const w2Tue = addDays(w1Tue, 7);
  const w2Sat = addDays(w1Sat, 7);
  const intervals = {
    name: "400m Speed Intro",
    steps: [
      {
        name: "Warm up",
        metric: "time" as const,
        target: 600,
        pace: { fast: 360, slow: 390 },
      },
      {
        name: "Fast",
        metric: "distance" as const,
        target: 400,
        pace: { fast: 250, slow: 260 },
      },
      {
        name: "Jog recovery",
        metric: "time" as const,
        target: 90,
        pace: { fast: 405, slow: 435 },
      },
      {
        name: "Fast",
        metric: "distance" as const,
        target: 400,
        pace: { fast: 250, slow: 260 },
      },
      {
        name: "Cool down",
        metric: "time" as const,
        target: 480,
        pace: { fast: 375, slow: 405 },
      },
    ],
  };
  const easyBase = {
    name: "Weekend Aerobic Base",
    steps: [
      {
        name: "Easy aerobic",
        metric: "time" as const,
        target: 1800,
        pace: { fast: 350, slow: 375 },
      },
    ],
  };
  const maintenanceTempo = {
    name: "Maintenance Tempo",
    steps: [
      {
        name: "Warm up",
        metric: "time" as const,
        target: 600,
        pace: { fast: 360, slow: 390 },
      },
      {
        name: "Steady tempo",
        metric: "time" as const,
        target: 1200,
        pace: { fast: 280, slow: 295 },
      },
      {
        name: "Cool down",
        metric: "time" as const,
        target: 480,
        pace: { fast: 375, slow: 405 },
      },
    ],
  };
  const plan = storePlan({
    summary: "Two-week 5K build followed by repeating maintenance runs.",
    goal: "Run a faster 5K this season",
    weeklyRuns: { Tuesday: maintenanceTempo, Saturday: easyBase },
    datedRuns: {
      [w1Tue]: intervals,
      [w1Sat]: intervals,
      [w2Tue]: intervals,
      [w2Sat]: easyBase,
    },
  });
  await withDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.proposals}(owner_id,id,plan) VALUES(${owner},${crypto.randomUUID()},${sql.json(plan)})`,
  );
  await page.goto("/proposal");
  await expect(
    page.getByRole("heading", { name: /[23]-week run block/i }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=proposal-handoff]")).toContainText(
    "nothing doubles up",
  );
  await expect(
    page.getByRole("heading", { name: "Ongoing repeating runs" }),
  ).toBeVisible();
  // Weekly runs are shown in the ongoing phase, not duplicated as walls of text in Also changes.
  await expect(page.locator("[data-slot=proposal-changes]")).toContainText(
    "Run a faster 5K this season",
  );
  await expect(page.locator("[data-slot=proposal-changes]")).not.toContainText(
    "Every Tuesday",
  );
  // Clicking a segment in the horizontal run timeline pins its step details.
  const firstSegment = page
    .locator(
      "[data-slot=proposal-week-stack] [data-slot=run-timeline-bar] button",
    )
    .nth(1);
  await firstSegment.click();
  await expect(
    page.locator(
      "[data-slot=proposal-week-stack] [data-slot=run-timeline-popover]",
    ),
  ).toContainText("4:10–4:20 /km");
  // Switching to the desktop Calendar view renders the matrix and inline inspector.
  await page.getByRole("button", { name: "Calendar" }).click();
  await expect(page.locator("[data-slot=proposal-calendar]")).toBeVisible();
  await expect(
    page.locator("[data-slot=proposal-calendar-inspector]"),
  ).toContainText("400m Speed Intro");
  await page.getByRole("button", { name: "Accept plan" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // Week DayPanel and RunScreen both display the shared RunTimeline bar.
  await page.goto(`/?date=${w1Tue}`);
  await expect(
    page.locator("[data-slot=day-run-preview] [data-slot=run-timeline-bar]"),
  ).toBeVisible();
  await page.goto(`/run?date=${w1Tue}`);
  await expect(
    page.locator("[data-slot=run-steps-block] [data-slot=run-timeline-bar]"),
  ).toBeVisible();
  await expect(page.locator("[data-slot=run-group-list]")).toContainText(
    "2 × Fast 400 m (Jog recovery 90 sec between)",
  );
  // A step's details float over the page, so pointing at it or tapping it
  // leaves the legend and step list where they were.
  const runSteps = page.locator("[data-slot=run-steps-block]");
  const groupList = runSteps.locator("[data-slot=run-group-list]");
  const listBefore = await groupList.boundingBox();
  const step = runSteps.locator("[data-slot=run-timeline-bar] button").nth(1);
  await step.hover();
  await expect(
    runSteps.locator("[data-slot=run-timeline-popover]"),
  ).toBeVisible();
  expect(await groupList.boundingBox()).toEqual(listBefore);
  await step.click();
  await expect(step).toHaveAttribute("aria-pressed", "true");
  await expect(
    runSteps.locator("[data-slot=run-timeline-popover]"),
  ).toBeVisible();
  await expect(runSteps.locator("[data-slot=run-timeline-status]")).toHaveText(
    /^Step 2 of /,
  );
  expect(await groupList.boundingBox()).toEqual(listBefore);
  // On a phone with the bar scrolled to just under the app header, a tapped
  // step's details open below the bar, inside the window and clear of the
  // header.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 480 });
  const header = page.getByRole("banner", { name: "App header" });
  const bar = runSteps.locator("[data-slot=run-timeline-bar]");
  const headerBottom = await header.evaluate(
    (element) => element.getBoundingClientRect().bottom,
  );
  await bar.evaluate((element, top) => {
    window.scrollBy(0, element.getBoundingClientRect().top - top - 4);
  }, headerBottom);
  const barBox = await bar.boundingBox();
  if (!barBox) throw Error("Missing run timeline");
  expect(barBox.y - headerBottom).toBeLessThan(40);
  if (isMobile) await step.tap();
  else await step.click();
  const popover = runSteps.locator("[data-slot=run-timeline-popover]");
  await expect(popover).toHaveAttribute("data-side", "below");
  const box = await popover.boundingBox();
  if (!box) throw Error("Missing step details");
  expect(box.y).toBeGreaterThanOrEqual(headerBottom);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(480);
});

test("a question about a record closes when another tab changes it", async ({
  page,
}) => {
  await page.goto("/food");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.getByLabel("Meal or snack").fill("Synthetic oats");
  await page.getByLabel("Calories · kcal").fill("350");
  await page.getByLabel("Protein · g", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const other = await openSecondTab(page, "/food");
  await page
    .getByRole("button", { name: "Remove Synthetic oats", exact: true })
    .click();
  const question = page.getByRole("alertdialog", {
    name: "Remove Synthetic oats?",
  });
  await expect(question).toBeVisible();
  // The other tab changes the meal while the person is being asked.
  await other
    .getByRole("button", { name: "Edit Synthetic oats", exact: true })
    .click();
  await other.getByLabel("Calories · kcal").fill("400");
  await other.getByRole("button", { name: "Save food changes" }).click();
  await expect(other.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // An answer can't remove a version the person didn't see.
  await expect(question).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Remove Synthetic oats", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=entries]")).toContainText("400");
  await other.close();
});

test("discarding a draft asks again when another tab types into it", async ({
  page,
}) => {
  const workoutId = await startPastWorkout(page);
  const other = await openSecondTab(page, `/workout?workoutId=${workoutId}`);
  await page.getByText("Discard this workout", { exact: true }).click();
  await page
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  const question = page.getByRole("alertdialog", {
    name: "Discard this workout?",
  });
  await expect(question).toBeVisible();
  // A value typed in the other tab stays on this device, unsaved.
  await other
    .getByRole("spinbutton", { name: "Goblet squat set 1 reps", exact: true })
    .fill("9");
  await expect(question).toBeHidden();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  await other.close();
});

test("the date card keeps focus as it steps, and Back to today moves focus to the date", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/");
  await expect(page.locator("[data-slot=now-panel]").first()).toBeVisible();
  const card = page.locator("[data-slot=date-nav]");
  await expect(card).toContainText("This week");
  const next = card.getByRole("link", { name: /^Next week, / });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?date=/);
  await expect(card).toContainText("Next week");
  await expect(card).toContainText("chosen");
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport();
  await expect(card.locator("p[aria-live]")).toHaveText(
    /^Next week, .+ chosen$/,
  );
  await card.getByRole("link", { name: /^Back to today, / }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(dateChooser(page)).toBeFocused();
  await expect(card.getByRole("link", { name: /^Back to today/ })).toHaveCount(
    0,
  );
});

test("the calendar picks a shortcut, a day or a far month", async ({
  page,
}) => {
  await page.goto("/food");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const card = page.locator("[data-slot=date-nav]");
  await expect(card.locator("[data-slot=date-label]")).toContainText("Today");
  await dateChooser(page).click();
  const sheet = page.getByRole("dialog", { name: "Choose date" });
  await expect(
    sheet.getByRole("button", { name: "Today", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.locator("[aria-current=date]")).toHaveCount(1);
  await sheet.getByRole("button", { name: "Yesterday", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/food\?date=/);
  await expect(card.locator("[data-slot=date-label]")).toContainText(
    "Yesterday",
  );
  await expect(card.locator("p[aria-live]")).toHaveText(/, yesterday$/);
  // A far date by keyboard: back a year, January, then the 16th.
  await dateChooser(page).click();
  await sheet.getByRole("button", { name: /^Choose month and year, / }).click();
  await sheet
    .getByRole("button", { name: "Previous year", exact: true })
    .click();
  await sheet.getByRole("button", { name: /^January \d{4}$/ }).focus();
  await page.keyboard.press("Enter");
  // The month's grid takes focus on its first day.
  await expect(
    sheet.getByRole("button", { name: /^\w+ 1 January/ }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(
    sheet.getByRole("button", { name: /^\w+ 16 January/ }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/date=\d{4}-01-16$/);
  await expect(card.locator("[data-slot=date-label]")).toContainText(
    "days ago",
  );
  // After a month jump, paging the month keeps focus on the paging button.
  await dateChooser(page).click();
  await sheet.getByRole("button", { name: /^Choose month and year, / }).click();
  await sheet.getByRole("button", { name: /^March \d{4}$/ }).focus();
  await page.keyboard.press("Enter");
  await expect(
    sheet.getByRole("button", { name: /^\w+ 1 March/ }),
  ).toBeFocused();
  const nextMonth = sheet.getByRole("button", {
    name: "Next month",
    exact: true,
  });
  await nextMonth.click();
  await expect(sheet.getByRole("grid")).toHaveAccessibleName(/^April /);
  await expect(nextMonth).toBeFocused();
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await card.getByRole("link", { name: /^Back to today/ }).click();
  await expect(page).toHaveURL(/\/food$/);
  // Typed dates keep the sheet open, the field focused and in view.
  await page.setViewportSize({ width: 390, height: 600 });
  await dateChooser(page).click();
  const typed = sheet.getByLabel("Type a date");
  for (const day of ["2025-03-14", "2025-03-15"]) {
    await typed.fill(day);
    await expect(page).toHaveURL(new RegExp(`date=${day}$`));
    await expect(typed).toHaveValue(day);
    await expect(typed).toBeFocused();
    await expect(typed).toBeInViewport();
  }
  await expect(card.locator("p[aria-live]")).toHaveText(
    /^Saturday 15 March 2025/,
  );
});

test("the date card's steps stop at the ends of the calendar and keep focus", async ({
  page,
}) => {
  const card = page.locator("[data-slot=date-nav]");
  // A step onto the last day stays focused and becomes unavailable, on a
  // remounted card (Food) and a lasting one (Week), at both ends.
  for (const [path, from, to, name, end] of [
    ["/food", "9999-12-30", "9999-12-31", /^Next day, /, "Next day"],
    ["/", "9999-12-23", "9999-12-30", /^Next week, /, "Next week"],
    ["/food", "0001-01-02", "0001-01-01", /^Previous day, /, "Previous day"],
  ] as const) {
    await page.goto(`${path}?date=${from}`);
    await card.getByRole("link", { name }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`date=${to}$`));
    const step = card.getByRole("link", { name: end, exact: true });
    await expect(step).toHaveAttribute("aria-disabled", "true");
    await expect(step).not.toHaveAttribute("href");
    await expect(step).toBeFocused();
    // It goes nowhere.
    await page.keyboard.press("Enter");
    await step.click({ force: true });
    await expect(page).toHaveURL(new RegExp(`date=${to}$`));
    await expect(step).toBeFocused();
  }
  await page.goto("/food?date=9999-12-31");
  await expect(
    card.getByRole("link", { name: "Previous day, Thursday 30 December 9999" }),
  ).toBeVisible();
  await dateChooser(page).click();
  const sheet = page.getByRole("dialog", { name: "Choose date" });
  await expect(
    sheet.getByRole("button", { name: "Next month", exact: true }),
  ).toBeDisabled();
  // Arrow keys stop at the calendar's first day.
  await page.goto("/food?date=0001-01-01");
  await dateChooser(page).click();
  const first = sheet.getByRole("button", { name: /^Monday 1 January 1/ });
  await first.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(first).toBeFocused();
  await expect(sheet.getByRole("grid")).toHaveAccessibleName("January 1");
});

test("a modified or middle click on the date card leaves focus in its own tab", async ({
  page,
  context,
}) => {
  // Each click opens a new tab, which the test closes.
  context.on("page", (opened) => void opened.close());
  const card = page.locator("[data-slot=date-nav]");
  for (const [date, name] of [
    ["2026-01-06", /^Back to today, /],
    ["9999-12-30", /^Next day, /],
  ] as const) {
    await page.goto(`/food?date=${date}`);
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
    const link = card.getByRole("link", { name });
    const clicks: Parameters<typeof link.click>[0][] = [
      { modifiers: ["ControlOrMeta"] },
      { button: "middle" },
    ];
    for (const click of clicks) {
      await link.focus();
      await link.click(click);
      await expect(link).toBeFocused();
      await expect(page).toHaveURL(new RegExp(`date=${date}$`));
    }
  }
});

test("the date card announces the day and keeps focus after the browser's Back and Forward", async ({
  page,
}) => {
  await page.goto("/food");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const card = page.locator("[data-slot=date-nav]");
  // The day already shown changes nothing, so no stale note is left behind.
  await dateChooser(page).click();
  const sheet = page.getByRole("dialog", { name: "Choose date" });
  await sheet.getByRole("button", { name: "Today", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/food$/);
  await card.getByRole("link", { name: /^Previous day, / }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/food\?date=/);
  await expect(card.locator("p[aria-live]")).toHaveText(/, yesterday$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/food$/);
  await expect(card.locator("[data-slot=date-label]")).toContainText("Today");
  await expect(card.locator("p[aria-live]")).toHaveText(/^Today, /);
  // Focus returns to the step it was on.
  const previous = card.getByRole("link", { name: /^Previous day, / });
  await expect(previous).toBeFocused();
  await page.goForward();
  await expect(card.locator("p[aria-live]")).toHaveText(/, yesterday$/);
  await expect(previous).toBeFocused();
});

test("the command bar opens with its shortcut, finds this week's sessions, opens pages and records a run", async ({
  page,
}) => {
  // The app and this test read today from one instant, so the expected
  // date holds across midnight.
  const now = new Date();
  await page.clock.setFixedTime(now);
  await page.reload();
  await expect(page.locator("[data-slot=now-panel]").first()).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const bar = page.getByRole("dialog", { name: "Command bar" });
  await expect(bar).toBeVisible();
  // Results name the account's own routines, so feedback redacts them.
  await expect(bar).toHaveAttribute("data-feedback-private");
  await expect(bar).toHaveAttribute("data-feedback-redact");
  const search = bar.getByRole("combobox", { name: "Search, start or go to" });
  await expect(search).toBeFocused();
  await search.fill("Strength B");
  // This week is the current week, so the session's date moves with the clock.
  // Month names vary in length, such as "Sept" for September.
  const session = bar
    .getByRole("option", { name: /^Strength B, \p{L}+ \d{1,2} \p{L}+\.?, /u })
    .first();
  const day = Number(
    /^Strength B, \p{L}+ (\d{1,2}) /u.exec(
      (await session.getAttribute("aria-label")) ?? "",
    )?.[1],
  );
  // The day of the month names one date in the account's current week.
  const settings = (await records(page)).find((r) => r.id === settingsId)?.data;
  if (settings?.kind !== "settings") throw Error("Missing settings");
  const today = localDate(settings.timezone, now);
  const week = Array.from({ length: 7 }, (_, offset) =>
    addDays(mondayOf(today), offset),
  );
  const dates = week.filter((date) => Number(date.slice(8)) === day);
  expect(dates).toHaveLength(1);
  const date = dates[0];
  await session.click();
  await expect(bar).toBeHidden();
  // Today's Week leaves the date out of the URL, as dateSearch does.
  await expect(page).toHaveURL(
    new URL(date === today ? "/" : `/?date=${date}`, page.url()).href,
  );
  await page
    .getByRole("button", { name: "Search, start or go to", exact: true })
    .click();
  await expect(bar).toBeVisible();
  await bar
    .getByRole("combobox", { name: "Search, start or go to" })
    .fill("exercises");
  await page.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(page).toHaveURL(/\/guides$/);
  // Record a run opens a Run form for today.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(bar).toBeVisible();
  await bar
    .getByRole("combobox", { name: "Search, start or go to" })
    .fill("run");
  await bar.getByRole("option", { name: "Record a run", exact: true }).click();
  await expect(bar).toBeHidden();
  await expect(page).toHaveURL(/\/run$/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
});

test("the repeating week sits under Settings in the app header", async ({
  page,
}) => {
  await openSchedule(page);
  await expect(page).toHaveURL(/\/schedule$/);
  const header = page.getByRole("banner", { name: "App header" });
  await expect(
    header.getByRole("link", { name: "Settings", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .locator("[aria-current=page]"),
  ).toHaveCount(0);
});

/** What Apple Health recorded during a synthetic 5 km run. */
const syntheticRunDetails: RunDetails = {
  movingSeconds: 1500,
  elapsedSeconds: 1560,
  heartRate: { average: 152, maximum: 181 },
  cadence: 172,
  ascentMetres: 42,
  splits: [
    { seconds: 300, metres: 1000, heartRate: 140 },
    { seconds: 295, metres: 1000, heartRate: 150 },
    { seconds: 300, metres: 1000, heartRate: 158 },
    { seconds: 305, metres: 1000, heartRate: 165 },
    { seconds: 300, metres: 1000, heartRate: 170 },
  ],
  series: [
    { t: 0, m: 0, hr: 120, el: 0, cad: 160 },
    { t: 750, m: 2500, hr: 155, el: 30, cad: 172 },
    { t: 1500, m: 5000, hr: 176, el: 12, cad: 178 },
  ],
};

/**
 * Stores details for the signed-in account's run `runId`, as an iPhone
 * sync stores them: under the Apple Health sample that started at
 * `start`, linked to the run, with the run's summary of them. `matched`
 * says whether the sample matched a run logged in Fitness.
 */
async function storeRunDetails(
  page: Page,
  { runId, start, matched }: { runId: string; start: string; matched: boolean },
) {
  const owner = await ownerId(page);
  const sample = `run:${start}`;
  const version = 1;
  await withDatabase(async (sql, t) => {
    const [run] = await sql`
      UPDATE ${t.records}
      SET data = jsonb_set(data, '{details}', ${sql.json(runDetailsSummary(syntheticRunDetails, version))})
      WHERE owner_id=${owner} AND id=${runId} AND NOT deleted
      RETURNING date(data->>'date') AS date, revision`;
    if (!run) throw Error("The run to add details to isn't stored.");
    await sql`
      INSERT INTO ${t.healthSamples}(owner_id,sample,record_id,record_date,matched,record_revision,distance_km,minutes)
      VALUES(${owner},${sample},${runId},${run.date},${matched},${run.revision},5,26)`;
    await sql`
      INSERT INTO ${t.runDetails}(owner_id,sample,version,details)
      VALUES(${owner},${sample},${version},${sql.json(syntheticRunDetails)})`;
  });
}

/**
 * Stores an Apple Health run on `date` for the signed-in account, as an
 * iPhone sync saves a run no planned session matches, last changed
 * `minutesAgo` minutes ago. Returns its ID.
 */
async function storeHealthRun(page: Page, date: string, minutesAgo = 0) {
  const owner = await ownerId(page);
  const id = crypto.randomUUID();
  const run = runSchema.parse({
    kind: "run",
    date,
    minutes: 26,
    distanceKm: 5,
    notes: "Apple Health",
  });
  await withDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.records}(owner_id,id,revision,data,deleted,updated_at) VALUES(${owner},${id},1,${sql.json(run)},false,now() - make_interval(mins => ${minutesAgo}))`,
  );
  return id;
}

test("Week's View results opens a run's results when it has details, and History when it doesn't", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  await page.goto("/run?date=2026-01-06");
  await expect(status).toHaveText("Saved");
  await page.getByLabel("Duration · minutes").fill("26");
  await page.getByLabel("Distance · km").fill("5");
  await page.getByRole("button", { name: "Save run", exact: true }).click();
  await expect(page).toHaveURL(/\/history\?date=2026-01-06/);
  await expect(status).toHaveText("Saved");
  const run = (await records(page)).find((r) => r.data.kind === "run");
  if (!run) throw Error("The run wasn't saved.");
  const openWeek = async () => {
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Week", exact: true })
      .click();
    await chooseDate(page, "2026-01-06");
    await expect(page).toHaveURL(/date=2026-01-06/);
  };
  const viewResults = page.getByRole("link", {
    name: "View results for Easy run",
    exact: true,
  });
  // Without details, View results opens the run in History.
  await openWeek();
  await viewResults.click();
  await expect(page).toHaveURL(
    new RegExp(`/history\\?date=2026-01-06#result-${run.id}$`),
  );
  // With details, it opens the run's results.
  await storeRunDetails(page, {
    runId: run.id,
    start: "2026-01-05T20:00:00.000Z",
    matched: true,
  });
  await page.reload();
  await expect(status).toHaveText("Saved");
  await openWeek();
  await viewResults.click();
  await expect(page).toHaveURL(
    new RegExp(`/run-results/${run.id}\\?from=week$`),
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Easy run", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: runResultsCopy.splits }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: runResultsCopy.paceAndHeartRate }),
  ).toBeVisible();
  // Back returns to the Week it came from.
  await page
    .getByRole("article")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await expect(page).toHaveURL(/\/\?date=2026-01-06$/);
});

test("Week shows runs no session matched apart from the day's session and opens their results", async ({
  page,
}) => {
  const status = page.locator("[data-slot=sync-state]");
  // An Apple Health run with details on a strength day.
  const withDetails = await storeHealthRun(page, "2026-01-05");
  await storeRunDetails(page, {
    runId: withDetails,
    start: "2026-01-04T20:00:00.000Z",
    matched: false,
  });
  // Two Apple Health runs without details on the next strength day. Fitness
  // loads the most recently changed record first.
  const older = await storeHealthRun(page, "2026-01-12", 1);
  const newer = await storeHealthRun(page, "2026-01-12");
  await page.reload();
  await expect(status).toHaveText("Saved");
  await chooseDate(page, "2026-01-05");
  const panel = page.locator("[data-slot=recorded-panel]");
  await expect(panel).toHaveCount(1);
  await expect(panel).toContainText("Run recorded on Mon 5 Jan 2026.");
  await panel
    .getByRole("link", {
      name: "View results: Run recorded on Mon 5 Jan 2026.",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/run-results/${withDetails}\\?from=week$`),
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Run", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: runResultsCopy.splits }),
  ).toBeVisible();
  await page
    .getByRole("article")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await expect(page).toHaveURL(/\/\?date=2026-01-05$/);
  // Two runs share one line, and View results opens the first in History.
  await chooseDate(page, "2026-01-12");
  await expect(panel).toHaveCount(1);
  await expect(panel.locator("p")).toHaveText([
    "Run recorded on Mon 12 Jan 2026.",
  ]);
  await panel
    .getByRole("link", {
      name: "View results: Run recorded on Mon 12 Jan 2026.",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/history\\?date=2026-01-12#result-${newer}$`),
  );
  // History lists both runs.
  await expect(page.locator(`[id="result-${newer}"]`)).toBeAttached();
  await expect(page.locator(`[id="result-${older}"]`)).toBeAttached();
});
