import { test } from "@playwright/test";

/** The origin of the server the browser checks run against, from the project's `baseURL`. */
export function appOrigin() {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("The Playwright project needs a baseURL.");
  return new URL(baseURL).origin;
}
