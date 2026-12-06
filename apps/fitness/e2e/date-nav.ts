import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The date card's date, which opens the calendar. */
export const dateChooser = (page: Page) =>
  page.getByRole("button", { name: /^Choose date\./ });

/**
 * Opens the date card's calendar, types `date` and closes the calendar, as
 * a person reaching a far date does.
 */
export async function chooseDate(page: Page, date: string) {
  await dateChooser(page).click();
  const sheet = page.getByRole("dialog", { name: "Choose date" });
  const field = sheet.getByLabel("Type a date");
  await field.fill(date);
  await expect(field).toHaveValue(date);
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(sheet).toHaveCount(0);
}
