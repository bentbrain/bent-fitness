import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Opens an exercise shown as a closed row, as a person does by clicking it. */
export async function openExercise(page: Page, exercise: string) {
  const row = page.getByRole("button", {
    name: new RegExp(`^${literal(exercise)}, [a-z ]+, \\d+ of \\d+ sets done$`),
    expanded: false,
  });
  if ((await row.count()) > 0) await row.click();
}

/**
 * Chooses a set for Done and Skip, as a person does: opens its exercise
 * when it is a closed row, then clicks the set's number.
 */
export async function chooseSet(page: Page, exercise: string, set: number) {
  await openExercise(page, exercise);
  const choice = page.getByRole("button", {
    name: new RegExp(`^${literal(exercise)} set ${set}, `),
  });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
}
