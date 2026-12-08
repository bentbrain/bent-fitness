import { clerkMiddleware } from "@clerk/tanstack-react-start/server";
import {
  createMiddleware,
  createCsrfMiddleware,
  createStart,
} from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { isPublicPage } from "./public-pages";
import { activeAccount, SessionUnconfirmed } from "./server/session";
import {
  AccountSwitched,
  accountHeader,
  accountLocked,
  accountShown,
  accountSwitchedMessage,
  checkAnswer,
  checkBeforeSending,
  discard,
  linkSignals,
  refusedForAccount,
  SignedOut,
  Unreachable,
  untilLocked,
} from "./account-guard";
const privateHeaders = createMiddleware().server(async ({ next }) => {
  setResponseHeader("Cache-Control", "private, no-store");
  setResponseHeader("X-Content-Type-Options", "nosniff");
  return next();
});
const clerk = clerkMiddleware();
/**
 * Routes that authenticate their own bearer tokens and never use a browser
 * session: the MCP endpoint, the Apple Health import and the iPhone sync
 * device routes, and the iPhone app API.
 */
export function bearerOnlyPath(pathname: string) {
  return (
    pathname === "/api/app" ||
    pathname.startsWith("/api/app/") ||
    pathname === "/api/mcp" ||
    pathname === "/api/health/import" ||
    pathname === "/api/health/devices" ||
    pathname.startsWith("/api/health/devices/")
  );
}
/** The path the router matches: trailing slashes are dropped. */
export function routePath(pathname: string) {
  let end = pathname.length;
  while (end > 1 && pathname[end - 1] === "/") end--;
  return pathname.slice(0, end);
}
/**
 * Signs in browser sessions, except on routes that take bearer tokens only
 * and on public pages, which never read a session.
 */
const sessions = createMiddleware().server((context) => {
  const server = clerk.options.server;
  const path = routePath(new URL(context.request.url).pathname);
  return bearerOnlyPath(path) ||
    isPublicPage(path) ||
    path === "/api/cron/fitness-account-deletion" ||
    !server
    ? context.next()
    : server(context);
});
/** Whether browser sessions are configured. */
const sessionsConfigured = () =>
  Boolean(
    process.env.CLERK_SECRET_KEY && process.env.VITE_CLERK_PUBLISHABLE_KEY,
  );
/** The account the server answered for, as its middleware sent it back. */
function answeredFor(context: unknown) {
  return typeof context === "object" &&
    context !== null &&
    "answeredFor" in context &&
    typeof context.answeredFor === "string"
    ? context.answeredFor
    : null;
}
/**
 * Every server function call from a page that shows an account names that
 * account. The server refuses the call before it runs when another account,
 * or none, is signed in, and each answer names the account it was for. The
 * page checks that in one place: see account-guard.
 */
const accountGuard = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    // A locked page sends nothing more until it reloads.
    if (accountLocked()) throw new AccountSwitched();
    const expected = accountShown();
    const sendContext: { pageAccount: string | null } = {
      pageAccount: expected,
    };
    if (expected === null) return next({ sendContext });
    checkBeforeSending(expected);
    // The call, and the reading of its reply, stop if the page locks.
    return untilLocked(null, async (locking) => {
      let refused: Response | undefined;
      const unlink: (() => void)[] = [];
      try {
        const result = await next({
          sendContext,
          // The link to the caller's own signal lasts as long as the call.
          fetch: async (input, init) => {
            const { signal, release } = linkSignals(init?.signal, locking);
            unlink.push(release);
            checkBeforeSending(expected);
            let response: Response;
            try {
              // A redirect isn't followed, so a sign-in page elsewhere that
              // refuses the browser's request reads as an answer.
              response = await fetch(input, {
                ...init,
                signal,
                redirect: "manual",
              });
            } catch (error) {
              // Only a request that got no answer at all means Fitness
              // couldn't be reached.
              if (error instanceof TypeError)
                throw new Unreachable(error.message, { cause: error });
              throw error;
            }
            // Server functions send their redirects in the reply, so a
            // redirect came from outside them, such as a sign-in check. It
            // doesn't confirm the account.
            if (response.type === "opaqueredirect") throw new SignedOut();
            if (refusedForAccount(response)) refused = response;
            return response;
          },
        });
        checkAnswer(expected, answeredFor(result.context));
        return result;
      } catch (error) {
        // A refusal is an answer for the account the server found signed
        // in, or, empty, for nobody.
        if (refused) {
          discard(refused);
          checkAnswer(expected, refused.headers.get(accountHeader));
        }
        throw error;
      } finally {
        for (const release of unlink) release();
      }
    });
  })
  .server(async ({ next, context }) => {
    // A call that names no account, such as a loader on a public page that
    // never reads a session, has nothing to check.
    const pageAccount = context?.pageAccount ?? null;
    let answeredFor: string | null = null;
    if (pageAccount !== null) {
      // An ended session answers for nobody, though its token is still
      // valid: see activeAccount. So does a session Clerk can't confirm
      // right now, which the page can retry.
      let confirmed = true;
      try {
        answeredFor = sessionsConfigured() ? await activeAccount() : null;
      } catch (error) {
        if (!(error instanceof SessionUnconfirmed)) throw error;
        confirmed = false;
      }
      if (pageAccount !== answeredFor)
        throw new Response(accountSwitchedMessage, {
          status: confirmed ? 409 : 503,
          headers: {
            "Cache-Control": "no-store",
            [accountHeader]: answeredFor ?? "",
          },
        });
    }
    return next({ sendContext: { answeredFor } });
  });
export const startInstance = createStart(() => ({
  functionMiddleware: [accountGuard],
  requestMiddleware: [
    privateHeaders,
    createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" }),
    ...(sessionsConfigured() ? [sessions] : []),
  ],
}));
