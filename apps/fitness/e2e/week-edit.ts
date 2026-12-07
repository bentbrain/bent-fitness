import type { Page } from "@playwright/test";

/** Starts editing the week and returns the editor. */
export async function editWeek(page: Page) {
  await page.getByRole("button", { name: "Edit week", exact: true }).click();
  return page.locator("[data-slot=week-editor]");
}

/** Starts editing the week and presses the editor action called `name`. */
export async function weekAction(page: Page, name: string) {
  await editWeek(page);
  await page
    .locator("[data-slot=week-edit-actions]")
    .getByLabel(name, { exact: true })
    .click();
}

/** Starts editing the week and follows the link to the repeating schedule. */
export async function openSchedule(page: Page) {
  const editor = await editWeek(page);
  await editor
    .getByRole("link", { name: "Edit the repeating schedule", exact: true })
    .click();
}
