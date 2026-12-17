import { defineConfig, devices } from "@playwright/test";

/** Synthetic Clerk keys for a server whose Clerk API is a closed local port. */
const configured = {
  VITE_CLERK_PUBLISHABLE_KEY:
    "pk_test_" + Buffer.from("example.invalid$").toString("base64"),
  CLERK_SECRET_KEY: "sk_test_" + "synthetic",
  CLERK_API_URL: "http://127.0.0.1:9",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:9/fitness",
  FITNESS_ALLOWED_EMAILS: "fitness-a+clerk_test@example.com",
  FITNESS_PUBLIC_SIGNUP: "",
  FITNESS_TESTFLIGHT_URL: "https://testflight.apple.com/join/Synthetic123",

  FITNESS_MCP_URL: "http://127.0.0.1:3026/api/mcp",
  FITNESS_DEVICE_ENROLLMENT: "",
  FITNESS_DEVICE_CLIENT_IDS: "",
};
/** The main server's port: FITNESS_TEST_PORT, or 3025. */
const port = Number(process.env.FITNESS_TEST_PORT || 3025);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("FITNESS_TEST_PORT must be a port number.");
if (port === 3026)
  throw new Error(
    "FITNESS_TEST_PORT can't be 3026, which the configured server uses.",
  );
const inherited = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  ),
);

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["public.spec.ts", "bearer.spec.ts"],
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chromium",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile",
      testMatch: "public.spec.ts",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
    {
      name: "desktop",
      testMatch: "public.spec.ts",
      use: { viewport: { width: 1280, height: 900 } },
    },
    {
      name: "configured",
      testMatch: "bearer.spec.ts",
      use: { baseURL: "http://127.0.0.1:3026" },
    },
  ],
  // Both servers run the same project at once, and either can start beside a
  // developer's own `vite` server, so they skip Vite's one-dev-server lock.
  webServer: [
    {
      command: `bunx vite --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command:
        "bunx vite --host 127.0.0.1 --port 3026 --strictPort --bypass-lock",
      url: "http://127.0.0.1:3026/manifest.webmanifest",
      reuseExistingServer: false,
      timeout: 60000,
      env: { ...inherited, ...configured },
    },
  ],
  reporter: "list",
});
