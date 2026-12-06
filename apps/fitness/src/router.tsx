import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { captureSignInTicket } from "./sign-in-handoff";
export function getRouter() {
  // The router never sees a sign-in ticket from the iPhone app.
  if (typeof window !== "undefined") captureSignInTicket(window);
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
