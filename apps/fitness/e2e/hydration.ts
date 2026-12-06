import type { BrowserContext, Page } from "@playwright/test";

const waiting = new WeakSet<Page>();

/**
 * Waits until React has hydrated the page the server rendered. The server
 * sends the frame and the page's skeleton, so its links show before the
 * browser attaches their handlers.
 */
async function hydrated(page: Page) {
  await page.waitForFunction(
    () => {
      // Responses that aren't the app, such as a JSON route, have nothing to hydrate.
      if (!document.querySelector('script[type="module"]')) return true;
      const reactKey = (node: object, prefix: string) =>
        Object.keys(node).some((key) => key.startsWith(prefix));
      if (!reactKey(document, "__reactContainer$")) return false;
      const main = document.querySelector("main");
      const last = main?.lastElementChild ?? main ?? document.body;
      return reactKey(last, "__reactFiber$");
    },
    undefined,
    { timeout: 30000 },
  );
}

function waitOnNavigation(page: Page) {
  if (waiting.has(page)) return;
  waiting.add(page);
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (url, options) => {
    const response = await goto(url, options);
    await hydrated(page);
    return response;
  };
  page.reload = async (options) => {
    const response = await reload(options);
    await hydrated(page);
    return response;
  };
}

/** Makes every page in the context wait for hydration after it navigates or reloads. */
export function hydrateOnNavigation(context: BrowserContext) {
  for (const page of context.pages()) waitOnNavigation(page);
  context.on("page", waitOnNavigation);
}
