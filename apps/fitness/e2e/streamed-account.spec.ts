import { expect, test } from "./fixtures";
import type { Cookie, Page, Request } from "@playwright/test";
import {
  clerk,
  clerkSetup,
  setupClerkTestingToken,
} from "@clerk/testing/playwright";
import { z } from "zod";
import { settingsId } from "@bent/fitness-contracts/domain";
import {
  ownerId,
  removeAccounts,
  testDatabase,
  withTestDatabase,
} from "./test-database";
import { settleWrites, trackWrites } from "./quiescence";
import { hydrateOnNavigation } from "./hydration";
import { serveGuidePictures } from "./guide-pictures";
import { onboarding, setUpPlanIfAsked } from "./onboarding";
import { signedOutMessage } from "../src/account-guard";

// Playwright turns the back/forward cache off unless asked. Launch options
// apply to a whole file, and only the back/forward cache tests below go back
// to an earlier page.
test.use({
  launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] },
});

const syntheticEmails = [
  "fitness-a+clerk_test@example.com",
  "fitness-b+clerk_test@example.com",
] as const;
const [emailA, emailB] = syntheticEmails;
/** A goal only account A holds, to look for on the page. */
const secret = "A goal only account A holds";

/** Removes the synthetic accounts' rows and their photos' objects. */
async function removeSyntheticAccounts() {
  for (const email of syntheticEmails) {
    const response = await fetch(
      "https://api.clerk.com/v1/users?email_address=" +
        encodeURIComponent(email),
      {
        headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` },
      },
    );
    if (!response.ok) throw new Error("Could not load synthetic users.");
    const users = z
      .array(z.object({ id: z.string() }))
      .parse(await response.json());
    await removeAccounts(users.map((user) => user.id));
  }
}
test.beforeAll(async () => {
  await clerkSetup({ publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY });
});
test.beforeEach(async ({ page, context }) => {
  // The configuration and marker checks run before any lookup or change.
  await (await testDatabase()).end();
  await removeSyntheticAccounts();
  trackWrites(context);
  hydrateOnNavigation(context);
  await serveGuidePictures(context);
  await setupClerkTestingToken({ page });
});
test.afterEach(async ({ context }) => {
  await settleWrites(context);
  await removeSyntheticAccounts();
});

/** Signs in as `email` on the open page and waits for its account to load. */
async function signInAs(page: Page, email: string) {
  await clerk.signIn({ page, emailAddress: email });
  await page.reload();
  const state = page.locator("[data-slot=sync-state]");
  await expect(state).toHaveText("Saved", { timeout: 15000 });
  await setUpPlanIfAsked(page);
  await expect(state).toHaveText("Saved");
}
/** Gives `owner`'s plan the secret goal, as another device would. */
const giveSecretGoal = (owner: string) =>
  withTestDatabase(
    (sql, t) =>
      sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{goal}', to_jsonb(${secret}::text)), updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`,
  );
/** A meal only account A holds, on a day with nothing else logged. */
const secretMeal = "A meal only account A holds";
const mealDay = "2026-01-05";
/** Logs the secret meal on `mealDay` for `owner`, as another device would. */
const giveSecretMeal = (owner: string) =>
  withTestDatabase(
    (sql, t) =>
      sql`INSERT INTO ${t.records}(owner_id,id,revision,data,deleted) VALUES(${owner},${crypto.randomUUID()},1,${sql.json({ kind: "meal", date: mealDay, name: secretMeal, calories: 100, protein: 5 })},false)`,
  );
/** What a document draws: its body without its scripts, which carry the router's data. */
const drawnMarkup = (page: Page, html: string) =>
  page.evaluate((source) => {
    const parsed = new DOMParser().parseFromString(source, "text/html");
    for (const script of parsed.querySelectorAll("script")) script.remove();
    return parsed.body.innerHTML;
  }, html);
/** The goal another device saves after the server read the records. */
const changedGoal = "A goal saved on another device";
/** Collects the checks the page sends that streamed records are current. */
function streamChecks(page: Page) {
  const checks: string[] = [];
  page.on("request", (request) => {
    if (serverFunction(request).includes("streamedCurrent"))
      checks.push(request.url());
  });
  return checks;
}
/** The name of the server function a request calls, if any. */
function serverFunction(request: Request) {
  const [, id = ""] = request.url().split("/_serverFn/");
  return Buffer.from(id.split("?")[0] ?? "", "base64url").toString();
}
/** Whether a request calls the server function that loads the account. */
function isAccountLoad(request: Request) {
  return serverFunction(request).includes('"load_createServerFn_handler"');
}
/** Collects the account loads the page itself sends from now on. */
function accountLoads(page: Page) {
  const loads: string[] = [];
  page.on("request", (request) => {
    if (isAccountLoad(request)) loads.push(request.url());
  });
  return loads;
}
/** The next document the page receives for `path`, once it has all arrived. */
async function documentFor(page: Page, path: string) {
  const response = await page.waitForResponse(
    (response) =>
      response.request().isNavigationRequest() &&
      new URL(response.url()).pathname === path,
  );
  return response.text();
}
/**
 * Notes, in each document the page opens from now on, whether `text`, by
 * default A's goal, ever shows on it, as text or in a field.
 */
async function watchForSecret(page: Page, text: string = secret) {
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
  }, text);
}
const secretShown = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "__secret"));
/** One showing of a document: how it opened, and whether A's goal showed. */
type Showing = { restored: boolean; shown: boolean };
/**
 * Notes, for each document the page opens from now on, whether `text`, by
 * default A's goal, shows on it from the moment it opens, as text or in a
 * visible field. A document the back/forward cache brings back starts a new
 * note at its `pageshow`, and is checked there and on each frame after.
 */
async function watchEachShowing(page: Page, text: string = secret) {
  await page.addInitScript((text) => {
    const showings: Showing[] = [{ restored: false, shown: false }];
    Reflect.set(window, "__showings", showings);
    const check = () => {
      const current = showings.at(-1);
      if (!current || current.shown) return;
      if (document.body?.innerText.includes(text)) current.shown = true;
      for (const field of document.querySelectorAll("input, textarea"))
        if (
          (field instanceof HTMLInputElement ||
            field instanceof HTMLTextAreaElement) &&
          field.value.includes(text) &&
          field.checkVisibility()
        )
          current.shown = true;
    };
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) showings.push({ restored: true, shown: false });
      check();
    });
    new MutationObserver(check).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    const everyFrame = () => {
      check();
      requestAnimationFrame(everyFrame);
    };
    requestAnimationFrame(everyFrame);
  }, text);
}
const showings = (page: Page) =>
  page.evaluate((): unknown => Reflect.get(window, "__showings"));
/**
 * Whether the page's router still holds the records the server streamed,
 * which the page drops once Clerk has reported a session.
 */
const routerHoldsStream = (page: Page) =>
  page.evaluate(() => {
    const field = (value: unknown, key: string): unknown =>
      value && typeof value === "object" ? Reflect.get(value, key) : undefined;
    const matches = field(field(window, "__TSR_ROUTER__"), "state");
    const list = field(matches, "matches");
    if (!Array.isArray(list)) return "no router";
    const app: unknown = list.find(
      (match: unknown) => field(match, "routeId") === "/_app",
    );
    const data = field(app, "loaderData");
    return Boolean(data && typeof data === "object" && "records" in data);
  });
/** Holds Clerk's script, so the page opens with the session the server saw. */
async function holdClerk(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/clerk\.browser\.js/, async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}
/** Signs out and signs in `email` from another tab. */
async function switchInAnotherTab(page: Page, email: string) {
  const other = await page.context().newPage();
  await setupClerkTestingToken({ page: other });
  await other.goto("/beta");
  await clerk.signOut({ page: other });
  await clerk.signIn({ page: other, emailAddress: email });
  await other.close();
}
const skeleton = (page: Page) => page.locator("[data-skeleton]");
const goalField = (page: Page) => page.getByLabel("Goal", { exact: true });
const lockedMessage = (page: Page) =>
  page.getByText(
    "You're signed in as a different account in another tab. Reload to continue.",
  );

test("the server streams the account's records with the page, and the browser opens the account from them", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, emailA);
  const owner = await ownerId(page);
  await giveSecretGoal(owner);
  await giveSecretMeal(owner);
  const loads = accountLoads(page);
  const path = `/food?date=${mealDay}`;
  const sent = documentFor(page, "/food");
  const meal = page.getByText(secretMeal);
  // A records change holds the server's read, so the page's frame and
  // skeleton arrive while the records are still on their way.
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
    opening = page.goto(path);
    await expect(skeleton(page)).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main navigation" }),
    ).toBeVisible();
    await expect(meal).toHaveCount(0);
  } finally {
    release();
    await change;
  }
  await opening;
  const html = await sent;
  // The records follow the frame and the skeleton in the same response,
  // in the router's data. The page draws none of them as markup.
  const body = html.slice(html.indexOf("<body"));
  const markup = await drawnMarkup(page, html);
  expect(markup.match(/data-skeleton/g)).toHaveLength(1);
  expect(markup).not.toContain(secretMeal);
  expect(body).toContain(secretMeal);
  // Clerk reports the same session, and Fitness confirms the records are
  // still the account's, so the view opens with them, and the browser
  // doesn't read the account itself.
  await expect(meal).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  await expect(skeleton(page)).toHaveCount(0);
  expect(await routerHoldsStream(page)).toBe(false);
  // Every page opens from them, Settings too, and moving between pages
  // reads nothing.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(goalField(page)).toHaveValue(secret);
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Food", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Food" }),
  ).toBeVisible();
  expect(loads).toEqual([]);
});

test("records that change after the server read them leave the page to the browser's own read", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, emailA);
  const owner = await ownerId(page);
  await giveSecretGoal(owner);
  const loads = accountLoads(page);
  const checks = streamChecks(page);
  const releaseClerk = await holdClerk(page);
  const sent = documentFor(page, "/settings");
  const opening = page.goto("/settings");
  try {
    // The server streamed the goal with the page.
    expect(await sent).toContain(secret);
    await expect(skeleton(page)).toBeVisible();
    // Another device changes the goal before the page opens.
    await withTestDatabase(
      (sql, t) =>
        sql`UPDATE ${t.records} SET revision=revision+1, data=jsonb_set(data, '{goal}', to_jsonb(${changedGoal}::text)), updated_at=now() WHERE owner_id=${owner} AND id=${settingsId}`,
    );
  } finally {
    releaseClerk();
  }
  await opening;
  // Fitness finds the streamed records out of date, so the browser reads
  // the account, and the page opens with the change.
  await expect(goalField(page)).toHaveValue(changedGoal);
  expect(checks.length).toBeGreaterThan(0);
  expect(loads).toHaveLength(1);
});

test("a page streamed for one account shows none of it when another signs in from another tab while Clerk loads", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, emailA);
  await giveSecretGoal(await ownerId(page));
  await watchForSecret(page);
  const loads = accountLoads(page);
  const releaseClerk = await holdClerk(page);
  const sent = documentFor(page, "/settings");
  const opening = page.goto("/settings");
  try {
    // The server streamed A's records with the page.
    expect(await sent).toContain(secret);
    await expect(skeleton(page)).toBeVisible();
    // In another tab, A signs out and B signs in.
    await switchInAnotherTab(page, emailB);
    // Still waiting on Clerk, the page shows only its skeleton, and offers
    // nothing to type in.
    await page.waitForTimeout(1000);
    await expect(skeleton(page)).toBeVisible();
    await expect(goalField(page)).toHaveCount(0);
    expect(loads).toEqual([]);
  } finally {
    releaseClerk();
  }
  await opening;
  // Clerk opens with B, whose plan isn't set up yet. The page dropped A's
  // records and read B's account itself.
  await expect(onboarding(page)).toBeVisible();
  expect(loads.length).toBeGreaterThan(0);
  expect(await routerHoldsStream(page)).toBe(false);
  expect(await secretShown(page)).toEqual({ shown: false });
});

/**
 * Opens A's Food page while A's records are still on their way, and signs
 * A out and B in from another tab once Clerk on the page reports A. With
 * `staleWrite`, A's session cookies are then written back, as a tab that
 * missed the sign-out writes them. Returns the checks the page sends that
 * the streamed records are current.
 */
async function switchWhileRecordsArrive(
  page: Page,
  { staleWrite = false } = {},
) {
  await page.goto("/");
  await signInAs(page, emailA);
  await giveSecretMeal(await ownerId(page));
  await watchForSecret(page, secretMeal);
  const sent = documentFor(page, "/food");
  // Fitness checks the streamed records, and who is signed in, before
  // they show.
  const checks = streamChecks(page);
  // A records change holds the server's read, so the page opens, and Clerk
  // on it reports A, while A's records are still on their way.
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
  let sessionA: Cookie[] = [];
  try {
    opening = page.goto(`/food?date=${mealDay}`);
    await expect(skeleton(page)).toBeVisible();
    await page.waitForFunction(() => {
      const clerk: unknown = Reflect.get(window, "Clerk");
      return typeof clerk === "object" && clerk !== null
        ? Reflect.get(clerk, "loaded") === true
        : false;
    });
    // A fresh token for A, so it stays valid while the page sends it.
    if (staleWrite) expect(await refreshToken(page)).toBe("refreshed");
    sessionA = (await page.context().cookies()).filter(isSessionCookie);
    // In another tab, A signs out and B signs in.
    await switchInAnotherTab(page, emailB);
    if (staleWrite) await page.context().addCookies(sessionA);
  } finally {
    release();
    await change;
  }
  await opening;
  // The server read A's records, with the session the page was opened in.
  expect(await sent).toContain(secretMeal);
  return { checks, sessionA };
}
/**
 * Collects the session tokens sent with each server function call the
 * server refused because nobody is signed in, by cookie name.
 */
function refusalsForNobody(page: Page) {
  const refusals: { tokens: Map<string, string>; at: number }[] = [];
  page.on("response", async (response) => {
    if (!serverFunction(response.request())) return;
    const at = Date.now();
    if ((await response.headerValue("x-fitness-account")) !== "") return;
    const cookies = (await response.request().headerValue("cookie")) ?? "";
    const tokens = new Map<string, string>();
    for (const cookie of cookies.split(";")) {
      const [name = "", ...value] = cookie.trim().split("=");
      if (name.startsWith("__session")) tokens.set(name, value.join("="));
    }
    refusals.push({ tokens, at });
  });
  return refusals;
}
/** A session token's claims: its session, and when it expires. */
function tokenClaims(token: string) {
  const payload = token.split(".")[1] ?? "";
  return z
    .object({ sid: z.string(), exp: z.number() })
    .parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
}
/** When a session token expires, in milliseconds. */
const expiresAt = (token: string) => tokenClaims(token).exp * 1000;
/** A session's status, as Clerk's Backend API reports it. */
async function sessionStatus(sessionId: string) {
  const response = await fetch(
    `https://api.clerk.com/v1/sessions/${encodeURIComponent(sessionId)}`,
    { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } },
  );
  if (!response.ok) throw new Error("Could not load the session.");
  return z.object({ status: z.string() }).parse(await response.json()).status;
}
/** Asks Clerk on the page for a new session token, which it writes to its cookie. */
const refreshToken = (page: Page) =>
  page.evaluate(async () => {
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
/** Clerk's cookies that carry the session token and when it was issued. */
const isSessionCookie = ({ name }: { name: string }) =>
  name.startsWith("__session") || name.startsWith("__client_uat");
/** The signed-out landing page. */
const signedOutLanding = (page: Page) =>
  page.getByRole("button", { name: "Sign in" }).first();

test("records streamed for one account show none of it when another signs in from another tab before they arrive", async ({
  page,
}) => {
  const { checks } = await switchWhileRecordsArrive(page);
  // Fitness confirms who is signed in before A's records show, so the page
  // locks. It opens B's account if Clerk here has heard of B by then, or
  // the signed-out landing page if Clerk here has heard of A's sign-out.
  await expect(
    onboarding(page).or(lockedMessage(page)).or(signedOutLanding(page)),
  ).toBeVisible({ timeout: 20000 });
  expect(await secretShown(page)).toEqual({ shown: false });
  const outcome = (await lockedMessage(page).isVisible())
    ? `Fitness's check locked the page (${checks.length} sent)`
    : (await signedOutLanding(page).isVisible())
      ? "Clerk on the page heard of A's sign-out first"
      : "Clerk on the page heard of B first";
  test
    .info()
    .annotations.push({ type: "account switch", description: outcome });
  if (await lockedMessage(page).isVisible())
    expect(checks.length).toBeGreaterThan(0);
});

test("records streamed for one account show none of it when a page that misses the other tab's sign-out still sends A's session", async ({
  page,
}) => {
  // This page hears about the other tab's sign-out and sign-in only when
  // Clerk next checks, so Clerk on it still reports A, and writes A's
  // session token, still valid, back once B is signed in.
  await page.addInitScript(() =>
    Reflect.deleteProperty(window, "BroadcastChannel"),
  );
  const refusals = refusalsForNobody(page);
  const { checks, sessionA } = await switchWhileRecordsArrive(page, {
    staleWrite: true,
  });
  // Fitness confirms the session is still active, and who is signed in,
  // before A's records show. A's session has ended, so Fitness answers as
  // for nobody signed in, and the page shows that it couldn't confirm the
  // sign-in. It locks instead once a request carries B's session, and goes
  // to the signed-out landing page once Clerk here hears of A's sign-out.
  const refused = page.getByText(signedOutMessage);
  await expect(
    lockedMessage(page).or(refused).or(signedOutLanding(page)),
  ).toBeVisible({ timeout: 20000 });
  expect(checks.length).toBeGreaterThan(0);
  expect(await secretShown(page)).toEqual({ shown: false });
  // The server refused, as for nobody signed in, a request whose session
  // cookies all held A's token while it was still valid.
  const tokensA = new Map(
    sessionA
      .filter(({ name }) => name.startsWith("__session"))
      .map(({ name, value }) => [name, value]),
  );
  expect(tokensA.size).toBeGreaterThan(0);
  await expect
    .poll(() =>
      refusals.some(
        ({ tokens, at }) =>
          tokens.size > 0 &&
          [...tokens].every(
            ([name, token]) =>
              tokensA.get(name) === token && at < expiresAt(token),
          ),
      ),
    )
    .toBe(true);
  // Clerk reports A's session, which those tokens name, as over.
  const sessions = new Set(
    [...tokensA.values()].map((t) => tokenClaims(t).sid),
  );
  expect(sessions.size).toBe(1);
  for (const session of sessions)
    expect(["ended", "removed", "revoked"]).toContain(
      await sessionStatus(session),
    );
  // Trying again, while the page still sends A's session, shows nothing
  // of A either.
  const retry = page.getByRole("button", { name: "Retry connection" });
  if (await retry.isVisible()) {
    const answered = page.waitForResponse((response) =>
      isAccountLoad(response.request()),
    );
    await retry.click();
    await answered;
    await expect(
      lockedMessage(page).or(refused).or(signedOutLanding(page)),
    ).toBeVisible();
  }
  expect(await secretShown(page)).toEqual({ shown: false });
  test.info().annotations.push({
    type: "account switch",
    description: (await lockedMessage(page).isVisible())
      ? `Fitness's check locked the page (${checks.length} sent)`
      : (await signedOutLanding(page).isVisible())
        ? "Clerk on the page heard of A's sign-out"
        : "Fitness answered as for nobody signed in",
  });
});

test("a session refresh for the same account keeps the streamed view and what is typed in it", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, emailA);
  const loads = accountLoads(page);
  await page.goto("/settings");
  const goal = goalField(page);
  await expect(goal).toBeVisible();
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  // The view opened from the stream.
  expect(loads).toEqual([]);
  // An unsaved change, and a mark on the view that stays only while the
  // view does.
  await goal.fill("A goal not saved yet");
  await page.evaluate(() => {
    const shell = document.querySelector("[data-slot=app-shell]");
    if (shell) Reflect.set(shell, "__kept", true);
  });
  // Clerk refreshes the session's token.
  expect(await refreshToken(page)).toBe("refreshed");
  await page.waitForTimeout(1000);
  // The view and the unsaved change stay, and the page reads nothing.
  await expect(goal).toHaveValue("A goal not saved yet");
  expect(loads).toEqual([]);
  expect(
    await page.evaluate(() => {
      const shell = document.querySelector("[data-slot=app-shell]");
      return shell ? Reflect.get(shell, "__kept") : false;
    }),
  ).toBe(true);
  await expect(skeleton(page)).toHaveCount(0);
  // The change saves as usual.
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.locator("[data-slot=save-settings] [role=status]"),
  ).toHaveText("Settings saved.");
  await page.reload();
  await expect(goalField(page)).toHaveValue("A goal not saved yet");
});

test("signing in on a page opened signed out opens the account from the browser's own read", async ({
  page,
}) => {
  await page.goto("/");
  await signInAs(page, emailA);
  await giveSecretGoal(await ownerId(page));
  await clerk.signOut({ page });
  const loads = accountLoads(page);
  const sent = documentFor(page, "/settings");
  await page.goto("/settings");
  // Signed out, the server streams nothing of the account.
  expect(await sent).not.toContain(secret);
  await expect(
    page.getByRole("button", { name: "Sign in" }).first(),
  ).toBeVisible();
  // Signing in on the page opens the account, which the browser reads.
  await clerk.signIn({ page, emailAddress: emailA });
  await expect(goalField(page)).toHaveValue(secret);
  await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
  expect(loads).toHaveLength(1);
});

test.describe("with the back/forward cache", () => {
  test.beforeEach(async ({ page }) => {
    // The development server's live-reload connection keeps pages out of
    // the cache, so the page gets a stand-in that goes nowhere.
    await page.routeWebSocket(/.*/, () => {});
  });
  /** Whether the page came back from the cache, and if not, why not. */
  const cameBack = (page: Page) =>
    page.evaluate(() => {
      const [entry] = performance.getEntriesByType("navigation");
      return {
        restored: Reflect.get(window, "__left") === true,
        reasons: JSON.stringify(
          entry ? Reflect.get(entry, "notRestoredReasons") : null,
        ),
      };
    });

  test("going back to a page streamed for an account shows it as it was left, or opens it from a new stream", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, emailA);
    await giveSecretGoal(await ownerId(page));
    const loads = accountLoads(page);
    await page.goto("/settings");
    const goal = goalField(page);
    await expect(goal).toHaveValue(secret);
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
    await goal.fill("A goal typed before leaving");
    await page.evaluate(() => Reflect.set(window, "__left", true));
    await page.goto("/privacy");
    await page.goBack({ waitUntil: "commit" });
    // Chromium keeps the page only while it has made no request whose
    // answer the browser may not store, which Fitness's answers all are.
    // Either way the account shows.
    await expect(goal).toBeVisible();
    const back = await cameBack(page);
    test.info().annotations.push({
      type: "back/forward cache",
      description: back.restored
        ? "restored the page"
        : `loaded the page again: ${back.reasons}`,
    });
    // A restored page keeps what was typed; a page loaded again opens from
    // the records streamed with it.
    await expect(goal).toHaveValue(
      back.restored ? "A goal typed before leaving" : secret,
    );
    await expect(page.locator("[data-slot=sync-state]")).toHaveText("Saved");
    await expect(skeleton(page)).toHaveCount(0);
    // Either way the browser reads nothing itself.
    expect(loads).toEqual([]);
    expect(await routerHoldsStream(page)).toBe(false);
  });

  test("going back to a page streamed for one account after another signs in loads it again and shows none of it", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, emailA);
    await giveSecretGoal(await ownerId(page));
    await watchEachShowing(page);
    await page.goto("/settings");
    await expect(goalField(page)).toHaveValue(secret);
    // The watch sees A's goal on A's page.
    await expect
      .poll(() => showings(page))
      .toEqual([{ restored: false, shown: true }]);
    await page.evaluate(() => Reflect.set(window, "__left", true));
    await page.goto("/privacy");
    // In another tab, A signs out and B signs in, which changes Clerk's
    // cookies.
    await switchInAnotherTab(page, emailB);
    await page.goBack({ waitUntil: "commit" });
    // Fitness answers every request with `Cache-Control: no-store`, and
    // Chromium drops such a page from the back/forward cache once a cookie
    // changes, or once the page fetches another such answer. So the
    // browser loads the page again, for B. A page brought back would lock.
    await expect(onboarding(page).or(lockedMessage(page))).toBeVisible({
      timeout: 20000,
    });
    await page.waitForTimeout(1000);
    const back = await cameBack(page);
    // The page opened afresh and never showed A's goal, from its first
    // frame on. Had Chromium brought A's page back, its `pageshow` would
    // have started a second showing, checked from that event on.
    expect({ ...back, showings: await showings(page) }).toEqual({
      restored: false,
      reasons: expect.stringContaining('"response-cache-control-no-store'),
      showings: [{ restored: false, shown: false }],
    });
    // B's plan isn't set up yet.
    await expect(onboarding(page)).toBeVisible();
  });
});
