import type { Page } from "@playwright/test";

/** The first step of onboarding, shown while an account has no plan. */
export const onboarding = (page: Page) =>
  page.getByRole("button", { name: "Continue", exact: true });

/**
 * Sets up the plan the tests use: the Strength and easy runs template,
 * three dumbbell sessions and two easy runs a week.
 */
async function setUpPlan(page: Page) {
  await page
    .getByRole("textbox", { name: "Goal" })
    .fill("Build strength consistently");
  await page.getByRole("radio", { name: "Returning" }).click();
  await page.getByRole("radio", { name: "5", exact: true }).click();
  await onboarding(page).click();
  await page.getByRole("button", { name: /^Start from a template/ }).click();
  await page
    .getByRole("button", { name: "Use this plan: Strength and easy runs" })
    .click();
}

/** Sets up the plan when onboarding shows. */
export async function setUpPlanIfAsked(page: Page) {
  if (await onboarding(page).isVisible()) await setUpPlan(page);
}
