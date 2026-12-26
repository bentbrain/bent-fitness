import { test as base } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import toolbar from "../.feedback-toolbar.json" with { type: "json" };

/**
 * `@clerk/testing` warns about each request to Clerk that fails, including one
 * the end of a test cuts off. This keeps what the warning says and leaves out
 * the request's details after it. It lives here because every spec uses this
 * file's `test`, and each worker loads its own copy of the library.
 */
const warn = console.warn;
console.warn = (...data: unknown[]) => {
  const [text] = data;
  if (typeof text === "string" && text.startsWith("[Clerk Testing]"))
    warn(text.split(": ", 1)[0]);
  else warn(...data);
};

/**
 * Keeps browser checks away from the hosted feedback service. Its panel and
 * API run as server functions, and each page load would call them, so e2e
 * runs must not reach the production feedback service. The loader script is
 * a cached static file and still loads, so the toolbar host appears as it
 * does in the app. A test's own `page.route` for the panel takes precedence.
 */
const stubbed = new WeakSet<BrowserContext>();
/** Loader scripts by path, kept once fetched for the rest of the worker. */
const loaders = new Map<string, string>();
async function stubFeedbackService(context: BrowserContext) {
  if (stubbed.has(context)) return;
  stubbed.add(context);
  await context.route(`${toolbar.server}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    // The host's firewall can challenge browser requests, so the loader is
    // fetched from Node and served from that copy.
    if (pathname === "/embed.js" || pathname === "/embed-module.js") {
      const kept = loaders.get(pathname);
      if (kept !== undefined)
        return route.fulfill({ contentType: "text/javascript", body: kept });
      // A failed fetch reaches the page as it would without the stub, and the
      // next request tries again.
      const fetched = await fetch(`${toolbar.server}${pathname}`)
        .then(async (response) =>
          response.ok
            ? { body: await response.text() }
            : { status: response.status },
        )
        // A dropped connection, before or during the body, aborts the request.
        .catch(() => null);
      if (!fetched) return route.abort("failed");
      if ("status" in fetched) return route.fulfill({ status: fetched.status });
      loaders.set(pathname, fetched.body);
      return route.fulfill({
        contentType: "text/javascript",
        body: fetched.body,
      });
    }
    if (pathname === "/toolbar")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Feedback</title>",
      });
    return route.fulfill({ status: 204 });
  });
}

/**
 * Playwright's `test`, with every browser context the test opens, including
 * ones from `browser.newContext()`, stubbing the feedback service.
 */
export const test = base.extend({
  // Playwright's UI mode reuses a context that `browser.newContext()` didn't open.
  context: async ({ context }, use) => {
    await stubFeedbackService(context);
    await use(context);
  },
  browser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await stubFeedbackService(context);
        return context;
      };
      await use(browser);
    },
    { scope: "worker" },
  ],
});

export { expect } from "@playwright/test";
