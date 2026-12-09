import { test as base } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import toolbar from "../.feedback-toolbar.json" with { type: "json" };

/**
 * Keeps browser checks away from the hosted feedback service. Its panel and
 * API run as server functions, and each page load would call them, so e2e
 * runs must not reach the production feedback service. The loader script is
 * a cached static file and still loads, so the toolbar host appears as it
 * does in the app. A test's own `page.route` for the panel takes precedence.
 */
const stubbed = new WeakSet<BrowserContext>();
/** Loader scripts by path, fetched once per worker. */
const loaders = new Map<string, Promise<string>>();
async function stubFeedbackService(context: BrowserContext) {
  if (stubbed.has(context)) return;
  stubbed.add(context);
  await context.route(`${toolbar.server}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    // The host's firewall can challenge browser requests, so the loader is
    // fetched once from Node and served from that copy.
    if (pathname === "/embed.js" || pathname === "/embed-module.js") {
      let loader = loaders.get(pathname);
      if (!loader) {
        loader = fetch(`${toolbar.server}${pathname}`).then((response) => {
          if (!response.ok)
            throw new Error(`The feedback loader ${pathname} didn't load.`);
          return response.text();
        });
        loaders.set(pathname, loader);
      }
      return route.fulfill({
        contentType: "text/javascript",
        body: await loader,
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
