import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import {
  clerk,
  clerkSetup,
  setupClerkTestingToken,
} from "@clerk/testing/playwright";
import { z } from "zod";
import { appContract } from "@bent/fitness-contracts";
import { raiseStored } from "../scripts/contract-raise";
import { relationName } from "../src/server/db";
import { removeAccounts, testDatabase } from "./test-database";
import { settleWrites, trackWrites } from "./quiescence";
import { hydrateOnNavigation } from "./hydration";
import { appOrigin } from "./origin";
import { serveGuidePictures } from "./guide-pictures";
import { setUpPlanIfAsked } from "./onboarding";
import { openSchedule } from "./week-edit";
import { chooseDate } from "./date-nav";

const email = "fitness-a+clerk_test@example.com";
const syncState = (page: Page) => page.locator("[data-slot=sync-state]");

test.beforeAll(async () => {
  // The configuration check runs before anything reads or changes a row.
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
test.beforeEach(async ({ page, context }) => {
  trackWrites(context);
  hydrateOnNavigation(context);
  await serveGuidePictures(context);
  page.setDefaultTimeout(10000);
  // The configuration and marker checks run before any lookup or change.
  await (await testDatabase()).end();
  const response = await fetch(
    "https://api.clerk.com/v1/users?email_address=" + encodeURIComponent(email),
    { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } },
  );
  if (!response.ok) throw Error("Synthetic account lookup failed");
  const users = z
    .array(z.object({ id: z.string() }))
    .parse(await response.json());
  await removeAccounts(users.map((user) => user.id));
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.reload();
  await expect(syncState(page)).toHaveText("Saved");
  await setUpPlanIfAsked(page);
  await expect(syncState(page)).toHaveText("Saved");
  await openSchedule(page);
  await page.getByLabel("Plan start date").fill("2026-01-05");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(syncState(page)).toHaveText("Saved");
});
test.afterEach(async ({ context }) => {
  await settleWrites(context);
});

/** Opens Monday 5 January 2026 on Week and starts its Strength A workout. */
async function startWorkout(page: Page) {
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await chooseDate(page, "2026-01-05");
  await expect(page).toHaveURL(/date=2026-01-05/);
  await page
    .getByRole("link", { name: "View workout plan", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Log workout for Mon 5 Jan 2026",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
  await expect(syncState(page)).toHaveText("Saved");
}

const headerSchema = z.object({
  samples: z.array(
    z.object({ height: z.number(), hydrated: z.boolean(), bar: z.boolean() }),
  ),
  shift: z.number(),
});

/**
 * Reloads the open workout with the page's scripts held, so the header the
 * server drew is measured, styled, before React hydrates it. Then releases
 * them and returns the header's height in every frame through hydration
 * and the account load, with the layout shift of the header and the content
 * below it.
 */
async function reloadThroughHydration(page: Page) {
  await page.addInitScript(() => {
    const header = () =>
      document.querySelector("header[aria-label='App header']");
    const content = () => document.querySelector("main[data-slot=content]");
    const seen = {
      samples: [] as { height: number; hydrated: boolean; bar: boolean }[],
      shift: 0,
    };
    const count = (entries: PerformanceEntryList) => {
      for (const entry of entries) {
        if (Reflect.get(entry, "hadRecentInput")) continue;
        const sources: unknown = Reflect.get(entry, "sources");
        const nodes = Array.isArray(sources)
          ? sources.map((source: unknown) =>
              source && typeof source === "object"
                ? Reflect.get(source, "node")
                : null,
            )
          : [];
        if (
          nodes.some(
            (node) =>
              node instanceof Node &&
              (header()?.contains(node) || content()?.contains(node)),
          )
        )
          seen.shift += Number(Reflect.get(entry, "value"));
      }
    };
    const observer = new PerformanceObserver((list) =>
      count(list.getEntries()),
    );
    observer.observe({ type: "layout-shift", buffered: true });
    let sampling = true;
    // The header's height in each frame from the first the browser draws
    // with the page's stylesheets, noting whether React has started on the
    // page and whether the workout's own bar fills the header. After that
    // first frame, a frame without the header counts as 0px tall.
    const sample = () => {
      if (!sampling) return;
      const shown = header();
      const styled = () =>
        [
          ...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]"),
        ].every((link) => link.sheet);
      if (seen.samples.length > 0 || (shown && styled()))
        seen.samples.push({
          height: shown?.getBoundingClientRect().height ?? 0,
          hydrated: Object.keys(document).some((key) =>
            key.startsWith("__reactContainer$"),
          ),
          bar: Boolean(document.querySelector("[data-slot=workout-bar]")),
        });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    Reflect.set(window, "__header", {
      seen,
      // Draws one more frame, collects the shifts the observer hasn't
      // delivered yet and stops.
      stop: () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              sampling = false;
              count(observer.takeRecords());
              observer.disconnect();
              resolve(seen);
            }),
          ),
        ),
    });
  });
  const origin = appOrigin();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const scripts = (url: URL) => url.origin === origin;
  await page.route(scripts, async (route) => {
    if (route.request().resourceType() === "script") await held;
    await route.fallback();
  });
  // Resolves once the page has loaded and hydrated, after the release.
  const reloaded = page.reload();
  await page.waitForFunction(() => {
    const state: unknown = Reflect.get(window, "__header");
    const seen: unknown =
      state && typeof state === "object" ? Reflect.get(state, "seen") : null;
    const samples: unknown =
      seen && typeof seen === "object" ? Reflect.get(seen, "samples") : null;
    return Array.isArray(samples) && samples.length > 0;
  });
  release();
  await reloaded;
  await page.unroute(scripts);
  await expect(
    page.getByRole("timer", { name: "Workout elapsed time", exact: true }),
  ).toBeVisible();
  await expect(syncState(page)).toHaveText("Saved");
  const seen = headerSchema.parse(
    await page.evaluate(() => {
      const state: unknown = Reflect.get(window, "__header");
      const stop: unknown =
        state && typeof state === "object" ? Reflect.get(state, "stop") : null;
      if (typeof stop !== "function") throw Error("Missing header sampler");
      return stop();
    }),
  );
  const opened = await page
    .locator("header[aria-label='App header']")
    .evaluate((header) => header.getBoundingClientRect().height);
  return { ...seen, opened };
}

/** Checks the header kept the workout bar's height in every sampled frame. */
function expectSteadyHeader(header: {
  samples: { height: number; hydrated: boolean; bar: boolean }[];
  shift: number;
  opened: number;
}) {
  const server = header.samples.filter((sample) => !sample.hydrated);
  // The first frames are the server's skeleton bar, before React ran.
  expect(server.length).toBeGreaterThan(0);
  expect(server.some((sample) => sample.bar)).toBe(false);
  expect(header.samples.some((sample) => sample.bar)).toBe(true);
  const moved = header.samples.filter(
    (sample) => Math.abs(sample.height - header.opened) >= 1,
  );
  expect(moved, `the header is ${header.opened}px tall once open`).toEqual([]);
  expect(header.shift).toBeLessThan(0.005);
}

test("a workout opened directly keeps its header's height from the server's first draw", async ({
  page,
}) => {
  await startWorkout(page);
  expectSteadyHeader(await reloadThroughHydration(page));
});
