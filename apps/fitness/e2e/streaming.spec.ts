import { expect, test } from "./fixtures";
import type { Page, Request } from "@playwright/test";
import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { clerk, syntheticUserIds } from "./clerk-backend";
import { withoutDetails } from "./signed-in-request";
import { z } from "zod";
import { storePlan } from "@bent/fitness-contracts/proposal";
import {
  ownerId,
  removeAccounts,
  testDatabase,
  withTestDatabase,
} from "./test-database";
import { settleWrites, trackWrites } from "./quiescence";
import { hydrateOnNavigation } from "./hydration";
import { openSchedule } from "./week-edit";
import { serveGuidePictures } from "./guide-pictures";
import { setUpPlanIfAsked } from "./onboarding";

const email = "fitness-a+clerk_test@example.com";

test.beforeAll(async () => {
  await clerkSetup({ publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY });
});
test.beforeEach(async ({ page, context }) => {
  trackWrites(context);
  hydrateOnNavigation(context);
  await serveGuidePictures(context);
  // The configuration and marker checks run before any lookup or change.
  await (await testDatabase()).end();
  const ids = await syntheticUserIds(email);
  await removeAccounts(ids);
  await setupClerkTestingToken({ page });
});
test.afterEach(async ({ context }) => {
  await settleWrites(context);
});

/** Signs in the synthetic account and sets up its plan. */
async function signIn(page: Page) {
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.reload();
  // The account's first load can take longer on a busy CI runner.
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved", {
    timeout: 15000,
  });
  await setUpPlanIfAsked(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
}

/** Whether a request calls the server function that loads the account. */
function accountLoad(request: Request) {
  const [, id = ""] = request.url().split("/_serverFn/");
  const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
  return name.includes('"load_createServerFn_handler"');
}

/** Collects the page's hydration errors. */
function hydrationErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text()))
      errors.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (/hydrat/i.test(error.message)) errors.push(error.message);
  });
  return errors;
}

test("the first response is the frame and the page's skeleton, and the account's records follow in its stream", async ({
  page,
}) => {
  await signIn(page);
  // Data only this account holds, to look for in what the server sends.
  const goal = "A goal only this account holds";
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Goal", { exact: true }).fill(goal);
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.locator("[data-slot=save-settings] [role=status]"),
  ).toHaveText("Settings saved.");
  await addProposal(page);
  // Every signed-in page, including spellings the router also opens.
  for (const path of [
    "/",
    "/food",
    "/body",
    "/history",
    "/progress",
    "/guides",
    "/settings",
    "/schedule",
    "/proposal",
    "/setup-assistant",
    "/workout",
    "/run",
    "/plan",
    "/FOOD",
    "/Food/",
    "/history/",
    "/Workout/",
  ]) {
    const html = await (await withoutDetails(page.request.get(path))).text();
    const body = html.slice(html.indexOf("<body"));
    // What the page draws, without the router's data.
    const markup = await page.evaluate((source) => {
      const parsed = new DOMParser().parseFromString(source, "text/html");
      for (const script of parsed.querySelectorAll("script")) script.remove();
      return parsed.body.innerHTML;
    }, html);
    // A workout opens with its own bar in the header in place of the
    // navigation.
    if (path.toLowerCase().startsWith("/workout")) {
      expect(markup, path).toContain('data-takeover="true"');
      expect(markup, path).not.toContain('aria-label="Main navigation"');
    } else expect(markup, path).toContain('aria-label="Main navigation"');
    expect(markup.match(/data-skeleton/g), path).toHaveLength(1);
    expect(body, path).not.toContain('<div hidden id="S:');
    expect(body, path).not.toContain("Loading account");
    // The account's records follow in the router's data, and the page
    // draws none of them. Proposals load in the browser.
    expect(markup, path).not.toContain(goal);
    expect(body, path).toContain(goal);
    expect(html, path).not.toContain("Upper and lower sessions.");
  }
  // The browser shows them once Clerk confirms the session they were read
  // for.
  await page.goto("/");
  await expect(page.locator("[data-slot=proposal-notice]")).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByLabel("Goal", { exact: true })).toHaveValue(goal);
});

test("the skeleton gives way to the page without moving it", async ({
  page,
}) => {
  await signIn(page);
  await page.addInitScript(() => {
    const seen: { shift: number; skeleton: Record<string, number[]> | null } = {
      shift: 0,
      skeleton: null,
    };
    Reflect.set(window, "__streaming", seen);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (!Reflect.get(entry, "hadRecentInput"))
          seen.shift += Number(Reflect.get(entry, "value"));
    }).observe({ type: "layout-shift", buffered: true });
    // Where each part of the skeleton sits when the browser first draws it,
    // once its styles have loaded.
    let asked = false;
    new MutationObserver(() => {
      if (
        asked ||
        !document.querySelector("[data-skeleton] [data-slot=week-main]")
      )
        return;
      asked = true;
      requestAnimationFrame(() => {
        const parts: Record<string, number[]> = {};
        for (const [part, selector] of [
          ["heading", "[data-slot=page-title]"],
          ["week totals", "[data-slot=week-totals]"],
          ["date card", "[data-slot=date-nav]"],
          ["week main", "[data-slot=week-main]"],
        ]) {
          const box = document
            .querySelector(`[data-skeleton] ${selector}`)
            ?.getBoundingClientRect();
          if (part && box) parts[part] = [box.top, box.height];
        }
        seen.skeleton = parts;
      });
    }).observe(document, { subtree: true, childList: true });
  });
  const errors = hydrationErrors(page);
  const loads: Request[] = [];
  page.on("request", (request) => {
    if (accountLoad(request)) loads.push(request);
  });
  await page.goto("/");
  await expect(
    page.locator("[data-slot=week-board] li a").first(),
  ).toBeVisible();
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expectWeekWhereSkeletonWas(page);
  // The week opens from the records the server streamed for this session,
  // so the browser reads nothing, and moving between pages reads nothing
  // more.
  expect(loads).toEqual([]);
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const visit = async () => {
    const origin = await page.locator("h1").boundingBox();
    for (const [name, title] of [
      ["Food", "Food"],
      ["Progress", "Progress"],
      ["Exercises", "Exercises"],
      ["Week", "Week"],
    ] as const) {
      await navigation.getByRole("link", { name, exact: true }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      const heading = await page.locator("h1").boundingBox();
      expect([heading?.x, heading?.y], name).toEqual([origin?.x, origin?.y]);
      await expect(
        page.getByRole("button", { name: "Search, start or go to" }),
      ).toBeVisible();
    }
  };
  await visit();
  expect(loads).toEqual([]);
  // Opening the app on another page opens from its stream too.
  await page.goto("/progress");
  await expect(
    page.locator("[aria-labelledby=sessions-per-week]").first(),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await visit();
  expect(loads).toEqual([]);
  expect(errors).toEqual([]);

  // With a proposal waiting, its notice shows over the page, and the week
  // still opens where the skeleton showed it.
  await addProposal(page);
  await page.reload();
  await expect(
    page.locator("[data-slot=week-board] li a").first(),
  ).toBeVisible();
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  await expect(page.locator("[data-slot=proposal-notice]")).toBeVisible();
  await expectWeekWhereSkeletonWas(page);
});

test("the week shows one copy of its heading from the first paint until it opens", async ({
  page,
}) => {
  await signIn(page);
  await page.addInitScript(() => {
    const seen = { most: 0, skeletonSamples: 0, done: false };
    Reflect.set(window, "__headings", seen);
    const count = () => {
      if (seen.done) return;
      // Every copy counts, hidden ones included.
      const headings = [...document.querySelectorAll("h1")].filter(
        (heading) => heading.textContent?.trim() === "Week",
      );
      seen.most = Math.max(seen.most, headings.length);
      if (headings.length && document.querySelector("[data-skeleton]"))
        seen.skeletonSamples += 1;
      if (
        headings.length &&
        !document.querySelector("[data-skeleton]") &&
        document.querySelector("[data-slot=week-board]")
      )
        seen.done = true;
    };
    new MutationObserver(count).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    });
    const frame = () => {
      count();
      if (!seen.done) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  for (const path of ["/", "/?date=2026-11-30"]) {
    await page.goto(path);
    await expect(page.locator("[data-slot=week-board]")).toBeVisible();
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
    const seen = z
      .object({
        most: z.number(),
        skeletonSamples: z.number(),
        done: z.boolean(),
      })
      .parse(await page.evaluate(() => Reflect.get(window, "__headings")));
    // The skeleton was sampled before the week opened, and no sample from
    // then on held a second heading.
    expect(seen.skeletonSamples).toBeGreaterThan(0);
    expect(seen).toMatchObject({ done: true, most: 1 });
  }
});

test("the Food skeleton gives way to the page without moving it", async ({
  page,
}) => {
  await signIn(page);
  await page.addInitScript(() => {
    const seen: { skeleton: Record<string, number[]> | null } = {
      skeleton: null,
    };
    Reflect.set(window, "__food", seen);
    let asked = false;
    new MutationObserver(() => {
      if (
        asked ||
        !document.querySelector("[data-skeleton] [data-part=food-side]")
      )
        return;
      asked = true;
      requestAnimationFrame(() => {
        const parts: Record<string, number[]> = {};
        for (const [part, selector] of [
          ["heading", "[data-slot=page-header]"],
          ["date card", "[data-part=date-nav]"],
          ["totals", "[data-part=food-totals]"],
        ]) {
          const box = document
            .querySelector(`[data-skeleton] ${selector}`)
            ?.getBoundingClientRect();
          if (part && box) parts[part] = [box.top, box.height];
        }
        seen.skeleton = parts;
      });
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto("/food");
  await expect(page.locator("[data-slot=food-totals]").first()).toBeVisible();
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  const skeleton = z
    .object({
      skeleton: z.record(z.string(), z.tuple([z.number(), z.number()])),
    })
    .parse(await page.evaluate(() => Reflect.get(window, "__food"))).skeleton;
  const opened = await page.evaluate(() =>
    Object.fromEntries(
      [
        ["heading", "[data-slot=page-header]"],
        ["date card", "[data-slot=date-nav]"],
        ["totals", "[data-slot=food-totals]"],
      ].map(([part, selector]) => {
        const box = document
          .querySelector(`[data-slot=page]:not([data-skeleton]) ${selector}`)
          ?.getBoundingClientRect();
        return [part, box ? [box.top, box.height] : []];
      }),
    ),
  );
  expect(Object.keys(skeleton)).toEqual(["heading", "date card", "totals"]);
  for (const part of ["heading", "date card", "totals"]) {
    const [top = -1, height = -1] = skeleton[part] ?? [];
    const [openedTop = 0, openedHeight = 0] = opened[part] ?? [];
    expect(Math.abs(top - openedTop), `${part} top`).toBeLessThan(1);
    expect(Math.abs(height - openedHeight), `${part} height`).toBeLessThan(1);
  }
});

test("a proposal check that answers late still shows the proposal without moving the week", async ({
  page,
}) => {
  await signIn(page);
  await addProposal(page);
  await page.goto("/food");
  // The proposal check answers after its deadline.
  await page.route("**/_serverFn/**", async (route) => {
    const [, id = ""] = route.request().url().split("/_serverFn/");
    const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
    // The week reads a summary; earlier releases read the whole review.
    if (
      name.includes('"proposalNotice_createServerFn_handler"') ||
      name.includes('"planProposal_createServerFn_handler"')
    )
      await new Promise((resolve) => setTimeout(resolve, 4500));
    await route.continue().catch(() => undefined);
  });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Week", exact: true })
    .click();
  await expect(page.locator("[data-slot=week-board] li a").first()).toBeVisible(
    {
      timeout: 10000,
    },
  );
  // Where the week's parts sit before the late answer arrives, and any
  // shift after it.
  const positions = () =>
    page.evaluate(() =>
      [
        "[data-slot=date-nav]",
        "[data-slot=week-board]",
        "[data-slot=week-main]",
        "[data-slot=week-totals]",
      ].map(
        (selector) =>
          document.querySelector(selector)?.getBoundingClientRect().top ?? -1,
      ),
    );
  const before = await positions();
  await page.evaluate(() => {
    const seen = { shift: 0 };
    Reflect.set(window, "__late", seen);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (!Reflect.get(entry, "hadRecentInput"))
          seen.shift += Number(Reflect.get(entry, "value"));
    }).observe({ type: "layout-shift" });
  });
  // The late answer still shows the proposal, and nothing on the page
  // moves.
  const notice = page.locator("[data-slot=proposal-notice]");
  await expect(notice).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(500);
  expect(await positions()).toEqual(before);
  expect(
    z
      .object({ shift: z.number() })
      .parse(await page.evaluate(() => Reflect.get(window, "__late"))).shift,
  ).toBeLessThan(0.01);
  // The notice takes its own space after the week, so at the end of the
  // page every control on the week sits clear of it.
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const covered = await page.evaluate(() => {
    const box = document
      .querySelector("[data-slot=proposal-notice]")
      ?.getBoundingClientRect();
    if (!box) return ["no notice"];
    return [
      ...document.querySelectorAll(
        "[data-slot=content] :is(a, button, input, select, textarea)",
      ),
    ]
      .filter((control) => !control.closest("[data-slot=proposal-notice]"))
      .filter((control) => {
        const rect = control.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.bottom > box.top + 0.5 &&
          rect.top < box.bottom &&
          rect.right > box.left &&
          rect.left < box.right
        );
      })
      .map((control) => control.textContent ?? control.tagName);
  });
  expect(covered).toEqual([]);
  await notice.getByRole("button", { name: "Hide this notice" }).click();
  await expect(notice).toHaveCount(0);
});

for (const [width, height] of [
  [390, 600],
  [1280, 700],
] as const)
  test(`a control with focus when the proposal notice appears stays clear of it, and so does each one after it, ${width}px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await signIn(page);
    await addProposal(page);
    await page.goto("/food");
    // The proposal check waits until a week control has focus.
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/_serverFn/**", async (route) => {
      const [, id = ""] = route.request().url().split("/_serverFn/");
      const name = Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
      if (name.includes('"proposalNotice_createServerFn_handler"'))
        await released;
      await route.continue().catch(() => undefined);
    });
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Week", exact: true })
      .click();
    await expect(
      page.locator("[data-slot=week-board] li a").first(),
    ).toBeVisible({ timeout: 10000 });
    // The lowest week control on screen that takes focus, above the tab bar,
    // has focus.
    const focused = await page.evaluate(() => {
      // On phones the tab bar sits at the bottom of the screen.
      const nav = document
        .querySelector("[aria-label='Main navigation']")
        ?.getBoundingClientRect().top;
      const tabs =
        nav !== undefined && nav > window.innerHeight / 2
          ? nav
          : window.innerHeight;
      const controls = [
        ...document.querySelectorAll(
          "[data-slot=content] :is(a, button, input, select, textarea)",
        ),
      ]
        .filter((control) => control instanceof HTMLElement)
        .filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.width > 0 && rect.top >= 0 && rect.bottom <= tabs;
        })
        .sort(
          (a, b) =>
            b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom,
        );
      for (const control of controls) {
        control.focus();
        if (document.activeElement === control) return control.outerHTML;
      }
      return "";
    });
    expect(focused).not.toBe("");
    release();
    const notice = page.locator("[data-slot=proposal-notice]");
    await expect(notice).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(300);
    // The control keeps focus, sits clear of the notice, and a tap on it
    // reaches it.
    expect(
      await page.evaluate(() => document.activeElement?.outerHTML ?? ""),
    ).toBe(focused);
    const clear = () =>
      page.evaluate(() => {
        const box = document
          .querySelector("[data-slot=proposal-notice]")
          ?.getBoundingClientRect();
        const control = document.activeElement;
        if (!box || !(control instanceof HTMLElement)) return "no notice";
        if (
          control.closest("[data-slot=proposal-dock]") ||
          !control.closest("[data-slot=content]")
        )
          return "clear";
        const rect = control.getBoundingClientRect();
        if (
          rect.bottom > box.top + 0.5 &&
          rect.top < box.bottom &&
          rect.right > box.left &&
          rect.left < box.right
        )
          return `covered: ${control.textContent ?? control.tagName}`;
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        return hit && (hit === control || control.contains(hit))
          ? "clear"
          : `out of reach: ${control.textContent ?? control.tagName}`;
      });
    expect(await clear()).toBe("clear");
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press("Tab");
      await expect.poll(clear).toBe("clear");
    }
    // A short plan can end above the notice. Open all seven rows so a day
    // sits behind the notice regardless of which session is selected.
    if (width < 1024) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page
        .getByRole("button", { name: "Full week", exact: true })
        .click();
      await expect(notice).toBeInViewport({ ratio: 0.99 });
    }
    // A control under the notice, which the browser sees as on screen, moves
    // clear of it once it has focus.
    const under = await page.evaluate(() => {
      const box = document
        .querySelector("[data-slot=proposal-notice]")
        ?.getBoundingClientRect();
      if (!box) return "";
      for (const control of document.querySelectorAll(
        "[data-slot=content] :is(a, button, input, select, textarea)",
      )) {
        if (
          !(control instanceof HTMLElement) ||
          control.closest("[data-slot=proposal-dock]")
        )
          continue;
        const rect = control.getBoundingClientRect();
        if (
          rect.width === 0 ||
          rect.bottom <= box.top ||
          rect.top >= box.bottom ||
          rect.right <= box.left ||
          rect.left >= box.right
        )
          continue;
        control.focus();
        if (document.activeElement === control) return control.outerHTML;
      }
      return "";
    });
    // On phones the list runs under the notice; beside the list, the day
    // may end above it.
    if (width < 1024) expect(under).not.toBe("");
    await expect.poll(clear).toBe("clear");
    if (width < 1024) return;
    // Beside the day, the list scrolls on its own, and the notice docks under
    // the day, so it never covers a day in the list.
    const list = await page.evaluate(() => {
      const box = document
        .querySelector("[data-slot=proposal-notice]")
        ?.getBoundingClientRect();
      const pane = document
        .querySelector("[data-slot=week-list-pane]")
        ?.getBoundingClientRect();
      return box && pane ? box.right <= pane.left : false;
    });
    expect(list).toBe(true);
    const rows = page.locator("[data-slot=week-board] li a");
    await rows.last().focus();
    await expect.poll(clear).toBe("clear");
  });

test("someone who signs in on an open page sees the proposal waiting for them", async ({
  page,
}) => {
  await signIn(page);
  await addProposal(page);
  await clerk.signOut({ page });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  // The page loaded signed out, so its proposal check read nothing.
  await clerk.signIn({ page, emailAddress: email });
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=proposal-notice]")).toBeVisible();
});

test("signing in again on the same page reads the proposal again", async ({
  page,
}) => {
  await signIn(page);
  await clerk.signOut({ page });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await clerk.signIn({ page, emailAddress: email });
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const notice = page.locator("[data-slot=proposal-notice]");
  await page.waitForTimeout(1000);
  await expect(notice).toHaveCount(0);
  // A proposal arrives, and the account signs out and in on this page.
  await addProposal(page);
  await clerk.signOut({ page });
  await clerk.signIn({ page, emailAddress: email });
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(notice).toBeVisible();
});

test("going back after deciding a proposal never shows it again", async ({
  page,
}) => {
  await signIn(page);
  await addProposal(page);
  await page.reload();
  await page
    .locator("[data-slot=proposal-notice]")
    .getByRole("link", { name: "Review plan" })
    .click();
  await page.getByRole("button", { name: "Accept plan" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=proposal-notice]")).toHaveCount(0);
  await page.evaluate(() => {
    const seen = { decided: false };
    Reflect.set(window, "__decided", seen);
    new MutationObserver(() => {
      for (const button of document.querySelectorAll("button"))
        if (button.textContent?.trim() === "Accept plan") seen.decided = true;
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goBack();
  await expect(
    page.getByText("No plan is waiting for review.", { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "__decided")?.decided),
  ).toBe(false);
  await page.goForward();
  await expect(
    page.getByRole("heading", { level: 1, name: "Week" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=proposal-notice]")).toHaveCount(0);
});

/** Adds a plan proposal for the signed-in account. */
async function addProposal(page: Page) {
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
}

/**
 * Checks the week's heading, date card and board opened where the skeleton
 * drew them, the day's column starts where the skeleton's did, and nothing
 * shifted while the page loaded.
 */
async function expectWeekWhereSkeletonWas(page: Page) {
  const seen = z
    .object({
      skeleton: z.record(z.string(), z.tuple([z.number(), z.number()])),
      shift: z.number(),
    })
    .parse(await page.evaluate(() => Reflect.get(window, "__streaming")));
  // The heading, totals and date card open where the skeleton showed them,
  // and the day's column starts where the skeleton's did.
  const opened = await page.evaluate(() =>
    Object.fromEntries(
      [
        ["heading", "[data-slot=page-title]"],
        ["week totals", "[data-slot=week-totals]"],
        ["date card", "[data-slot=date-nav]"],
        ["week main", "[data-slot=week-main]"],
      ].map(([part, selector]) => {
        const box = document
          .querySelector(`[data-slot=page]:not([data-skeleton]) ${selector}`)
          ?.getBoundingClientRect();
        return [part, box ? [box.top, box.height] : []];
      }),
    ),
  );
  expect(Object.keys(seen.skeleton)).toEqual([
    "heading",
    "week totals",
    "date card",
    "week main",
  ]);
  for (const [part, sameHeight] of [
    ["heading", true],
    ["week totals", true],
    ["date card", true],
    ["week main", false],
  ] as const) {
    const [top = -1, height = -1] = seen.skeleton[part] ?? [];
    const [openedTop = 0, openedHeight = 0] = opened[part] ?? [];
    expect(Math.abs(top - openedTop), `${part} top`).toBeLessThan(1);
    if (sameHeight)
      expect(Math.abs(height - openedHeight), `${part} height`).toBeLessThan(1);
  }
  expect(seen.shift).toBeLessThan(0.05);
}

test("a page opened from outside the app shows its skeleton until the account loads", async ({
  page,
}) => {
  await signIn(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_serverFn/**", async (route) => {
    if (accountLoad(route.request())) await held;
    await route.continue();
  });
  await page.goto("/beta");
  // The page is interactive once Clerk has loaded in it.
  await page.waitForFunction(() => {
    const clerk: unknown = Reflect.get(window, "Clerk");
    return typeof clerk === "object" && clerk !== null
      ? Reflect.get(clerk, "loaded") === true
      : false;
  });
  await page.getByRole("link", { name: "Open byo.fitness" }).click();
  await expect(page.locator("[data-skeleton]")).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await expect(page.locator("[data-skeleton] h1")).toHaveText("Week");
  release();
  await expect(
    page.locator("[data-slot=week-board] li a").first(),
  ).toBeVisible();
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
});

test("every page hydrates without a mismatch", async ({ page }) => {
  await signIn(page);
  await openSchedule(page);
  await page.getByLabel("Plan start date").fill("2026-01-05");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  const errors = hydrationErrors(page);
  for (const [path, title] of [
    ["/", "Week"],
    ["/food", "Food"],
    ["/body", "Bodyweight"],
    ["/progress", "Progress"],
    ["/history", "History"],
    ["/guides", "Exercises"],
    ["/settings", "Settings"],
    ["/schedule", "Repeating week"],
  ] as const) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  }
  // A workout in progress, with its rest timer running, renders the same
  // time on the server and in the browser.
  await page.goto("/?date=2026-01-05");
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page
    .getByRole("button", { name: "Log workout for Mon 5 Jan 2026" })
    .click();
  await page
    .getByRole("button", { name: "Goblet squat set 1 complete", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // A saved value cleared on this device and not saved yet stays cleared
  // once the page opens again.
  const reps = page.getByRole("spinbutton", {
    name: "Goblet squat set 1 reps",
    exact: true,
  });
  await expect(reps).not.toHaveValue("");
  await reps.fill("");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Strength A" }),
  ).toBeVisible();
  await expect(reps).toHaveValue("");
  await page.waitForTimeout(1500);
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Resume workout", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);
});

test("History hydrates the state a finished workout leaves and a link to its result", async ({
  page,
}) => {
  await signIn(page);
  await openSchedule(page);
  await page.getByLabel("Plan start date").fill("2026-01-05");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await page.goto("/?date=2026-01-05");
  await page
    .getByRole("button", { name: "Log workout for Mon 5 Jan 2026" })
    .click();
  await expect(page).toHaveURL(/\/workout\?workoutId=/);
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
  const completion = page
    .getByRole("status")
    .filter({ hasText: "Workout completed" });
  await expect(completion).toBeVisible();
  const errors = hydrationErrors(page);
  // The browser keeps the finished workout in its history entry, which the
  // server never sees.
  await page.reload();
  await expect(completion).toBeVisible();
  const result = await page
    .locator('[id^="result-"][aria-label^="Mon 5 Jan 2026,"]')
    .getAttribute("id");
  if (!result) throw Error("Missing the workout's result");
  // A link to a result on another day opens it; the server never sees the
  // address's fragment.
  await page.goto(`/history?date=2026-01-12#${result}`);
  await expect(page.locator(`#${result}`)).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});

test("sign-in waits for the browser while the page loads, and links work from the start", async ({
  page,
}) => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await released;
    // Falls back to the context's routes, so the feedback service stays stubbed.
    await route.fallback();
  });
  // An inert button is absent from the accessibility tree until scripts load.
  const opening = page.goto("/");
  const signInButton = page.locator("button", { hasText: /^Sign in$/ });
  await expect(signInButton).toHaveAttribute("inert", "");
  release();
  await opening;
  await expect(signInButton).not.toHaveAttribute("inert");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.unroute("**/*");

  // Signed in, the page's skeleton shows, and the navigation's links
  // already lead to their pages.
  await signIn(page);
  let releaseAgain = () => {};
  const releasedAgain = new Promise<void>(
    (resolve) => (releaseAgain = resolve),
  );
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await releasedAgain;
    await route.fallback();
  });
  const reopening = page.goto("/");
  await expect(page.locator("[data-skeleton]")).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Food", exact: true }),
  ).toHaveAttribute("href", "/food");
  releaseAgain();
  await reopening;
  await expect(
    page.locator("[data-slot=week-board] li a").first(),
  ).toBeVisible();
});

test("a page that can't check the sign-in says so and shows none of the account", async ({
  page,
}) => {
  await signIn(page);
  await page.route(/\/clerk\.browser\.js/, (route) => route.abort());
  await page.goto("/");
  // Clerk gives its script 15 seconds before it reports a failed load.
  await expect(page.getByRole("alert")).toContainText(
    "byo.fitness couldn't check your sign-in.",
    { timeout: 30000 },
  );
  await expect(page.locator("[data-slot=week-board]")).toHaveCount(0);
});

test("signed out, a page that can't check the sign-in says so and the iPhone beta still opens", async ({
  page,
}) => {
  await page.route(/\/clerk\.browser\.js/, (route) => route.abort());
  await page.goto("/");
  // Clerk gives its script 15 seconds before it reports a failed load.
  await expect(page.getByRole("alert")).toContainText(
    "byo.fitness couldn't check your sign-in.",
    { timeout: 30000 },
  );
  await page
    .getByRole("link", { name: "Join the iPhone beta" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/beta$/);
});

test("signed out, the first response is the whole welcome page", async ({
  page,
}) => {
  const html = await (await withoutDetails(page.request.get("/"))).text();
  const body = html.slice(html.indexOf("<body"));
  expect(body).toContain('id="landing-title"');
  expect(body).toContain("Your fitness,");
  expect(body).toContain("in one place.</span></h1>");
  expect(body).toContain(">Sign in</button>");
  expect(body).not.toContain("Loading account");
  expect(body).not.toContain("data-skeleton");
});
