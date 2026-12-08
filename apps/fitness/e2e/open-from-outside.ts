import type { Page } from "@playwright/test";

/** Moves to `href` inside the app, as a link does, without reloading. */
export async function navigateInApp(page: Page, href: string) {
  await page.evaluate(async (target) => {
    const router: unknown = Reflect.get(window, "__TSR_ROUTER__");
    const navigate: unknown =
      router && typeof router === "object"
        ? Reflect.get(router, "navigate")
        : undefined;
    if (typeof navigate !== "function") throw Error("No router on the page");
    await Reflect.apply(navigate, router, [{ href: target }]);
  }, href);
}
/**
 * Opens `href`, by default the current page, from a page outside the app,
 * with Clerk already open, as after a sign-in. The server streams no
 * records for a page opened this way, so the browser reads the account
 * itself.
 */
export async function openFromOutside(page: Page, href?: string) {
  const target =
    href ?? new URL(page.url()).pathname + new URL(page.url()).search;
  await page.goto("/beta");
  await page.waitForFunction(() => {
    const clerk: unknown = Reflect.get(window, "Clerk");
    return typeof clerk === "object" && clerk !== null
      ? Reflect.get(clerk, "loaded") === true
      : false;
  });
  await navigateInApp(page, target);
}
