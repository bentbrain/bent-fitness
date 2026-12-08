import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Chooses a set for Done and Skip, as a person does: opens its exercise's
 * row when the exercise is closed, then clicks the set's number.
 */
export async function chooseSet(page: Page, exercise: string, set: number) {
  const row = page.getByRole("button", {
    name: new RegExp(`^${literal(exercise)}, [a-z ]+, \\d+ of \\d+ sets done$`),
    expanded: false,
  });
  if ((await row.count()) > 0) await row.click();
  const choice = page.getByRole("button", {
    name: new RegExp(`^${literal(exercise)} set ${set}, `),
  });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
}
