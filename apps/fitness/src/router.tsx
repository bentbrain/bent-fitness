import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // Pointing at or touching a link starts loading its page.
    defaultPreload: "intent",
  });
}

/** Gives route hooks, links and loaders the types of this app's routes. */
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
