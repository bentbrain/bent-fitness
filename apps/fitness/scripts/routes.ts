import { Generator, getConfig } from "@tanstack/router-generator";
const root = new URL("../", import.meta.url).pathname;
await new Generator({
  root,
  config: getConfig(
    {
      target: "react",
      routesDirectory: "./src/routes",
      generatedRouteTree: "./src/routeTree.gen.ts",
      // The footer TanStack Start's Vite plugin writes, so server functions
      // and middleware read the app's registered types without a build.
      routeTreeFileFooter: [
        "import type { getRouter } from './router.tsx'",
        "import type { startInstance } from './start.ts'",
        [
          "declare module '@tanstack/react-start' {",
          "  interface Register {",
          "    ssr: true",
          "    router: Awaited<ReturnType<typeof getRouter>>",
          "    config: Awaited<ReturnType<typeof startInstance.getOptions>>",
          "  }",
          "}",
        ].join("\n"),
      ],
    },
    root,
  ),
}).run();
