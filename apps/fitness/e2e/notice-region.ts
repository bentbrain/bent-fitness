import type { Page } from "@playwright/test";

const key = "fitnessNoticeRegionJoins";

/**
 * Notes the words History's status region has each time it joins the page,
 * from now until the page next loads. Returns a function that reads them.
 */
export async function watchNoticeRegion(page: Page) {
  await page.evaluate((key) => {
    const joined: string[] = [];
    Reflect.set(window, key, joined);
    const selector = "[data-slot=page] > [role=status]";
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          const region = node.matches(selector)
            ? node
            : node.querySelector(selector);
          if (region) joined.push(region.textContent ?? "");
        }
    }).observe(document.body, { childList: true, subtree: true });
  }, key);
  return () =>
    page.evaluate((key) => {
      const joined: unknown = Reflect.get(window, key);
      return Array.isArray(joined) ? joined.map(String) : [];
    }, key);
}
