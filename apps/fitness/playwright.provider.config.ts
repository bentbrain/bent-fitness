import { defineConfig, devices } from "@playwright/test";
import config from "./playwright.config";
const [server] = [config.webServer].flat();
const inherited = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  ),
);
export default defineConfig({
  ...config,
  testMatch: [
    "auth.spec.ts",
    "navigation.spec.ts",
    "agent.spec.ts",
    "streaming.spec.ts",
    "streamed-account.spec.ts",
    "workout-header.spec.ts",
  ],
  // The provider checks run on the browser projects against the main server,
  // and the checks tagged @webkit also run in WebKit.
  projects: [
    ...(config.projects
      ?.filter((project) => project.name !== "configured")
      .map((project) => ({ ...project, testMatch: undefined })) ?? []),
    {
      name: "webkit",
      grep: /@webkit/,
      use: { ...devices["Desktop Safari"], channel: undefined },
    },
  ],
  // A synthetic TestFlight link, so the welcome page offers the iPhone beta.
  webServer: server && {
    ...server,
    env: {
      ...inherited,
      FITNESS_TESTFLIGHT_URL: "https://testflight.apple.com/join/Synthetic123",
    },
  },
  // Creates the synthetic accounts in the Clerk development application.
  globalSetup: "./e2e/provider-accounts.ts",
  // Each check sets up its own account, so shards can split a file.
  fullyParallel: true,
  timeout: 120000,
});
