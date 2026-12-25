import { defineConfig } from "@playwright/test";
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
  // CI uploads the screenshots and page descriptions of failed checks. Traces
  // stay on the runner: they hold the synthetic accounts' sign-in sessions, and
  // anyone can download a public repository's artifacts.
  use: { ...config.use, screenshot: "only-on-failure" },
  // The provider checks run on the browser projects against the main server.
  projects: config.projects
    ?.filter((project) => project.name !== "configured")
    .map((project) => ({ ...project, testMatch: undefined })),
  // A synthetic TestFlight link, so the welcome page offers the iPhone beta,
  // and no error overlay, so a dropped connection fails only its own request.
  webServer: server && {
    ...server,
    env: {
      ...inherited,
      FITNESS_TESTFLIGHT_URL: "https://testflight.apple.com/join/Synthetic123",
      FITNESS_ERROR_OVERLAY: "off",
    },
  },
  // Creates the synthetic accounts in the Clerk development application.
  globalSetup: "./e2e/provider-accounts.ts",
  // Each check sets up its own account, so shards can split a file.
  fullyParallel: true,
  timeout: 120000,
});
