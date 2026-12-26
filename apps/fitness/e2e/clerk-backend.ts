import { clerk as testing } from "@clerk/testing/playwright";
import { z } from "zod";

/**
 * `@clerk/testing` warns about each request to Clerk that fails, including one
 * the end of a test cuts off. This keeps what the warning says and leaves out
 * the request's details after it.
 */
const warn = console.warn;
console.warn = (...data: unknown[]) => {
  const [text] = data;
  if (typeof text === "string" && text.startsWith("[Clerk Testing]"))
    warn(text.split(": ", 1)[0]);
  else warn(...data);
};

/** How many times a request Clerk refuses with 429 is sent again. */
const retries = 6;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * How long to wait before attempt `attempt` after Clerk answered 429:
 * the Retry-After seconds when Clerk sends them, else a growing pause,
 * at most 30 seconds, with up to half a second more so parallel runs
 * spread out.
 */
function pause(attempt: number, retryAfter: string | null) {
  const asked = Number(retryAfter);
  const seconds = asked > 0 ? asked : 2 ** attempt;
  return Math.min(seconds, 30) * 1000 + Math.random() * 500;
}

/**
 * Sends a request to Clerk's Backend API with the development secret key.
 * Clerk limits how often an application calls it, and the provider checks
 * run in parallel jobs, so a 429 waits and tries again.
 */
export async function clerkBackend(
  path: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://api.clerk.com/v1${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
        ...init.headers,
      },
    });
    if (response.status !== 429 || attempt === retries) return response;
    await response.body?.cancel();
    await sleep(pause(attempt, response.headers.get("retry-after")));
  }
}

const userList = z.array(z.object({ id: z.string() }));

/** The Clerk user IDs of the synthetic accounts with `email`. */
export async function syntheticUserIds(email: string) {
  const response = await clerkBackend(
    `/users?email_address=${encodeURIComponent(email)}`,
  );
  if (!response.ok)
    throw Error(`Clerk answered ${response.status} to the account lookup.`);
  return userList.parse(await response.json()).map((user) => user.id);
}

/**
 * The sign-ins the provider checks use: by email, or with a ticket made
 * beforehand by `signInTicket`.
 */
type ProviderSignIn =
  | Extract<Parameters<typeof testing.signIn>[0], { emailAddress: string }>
  | {
      page: Extract<
        Parameters<typeof testing.signIn>[0],
        { emailAddress: string }
      >["page"];
      signInParams: { strategy: "ticket"; ticket: string };
    };

const signInToken = z.object({ token: z.string() });

/**
 * Makes a sign-in ticket for the synthetic account with `email` through the
 * Backend API. A test that must switch accounts within a deadline makes it
 * first, so Clerk's rate limit can't hold up the switch.
 */
export async function signInTicket(email: string) {
  const [userId] = await syntheticUserIds(email);
  if (userId === undefined) throw Error("No synthetic account to sign in.");
  const response = await clerkBackend("/sign_in_tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Unused, it lapses after five minutes, as the SDK's own tickets do.
    body: JSON.stringify({ user_id: userId, expires_in_seconds: 300 }),
  });
  if (!response.ok)
    throw Error(`Clerk answered ${response.status} to the sign-in ticket.`);
  return signInToken.parse(await response.json()).token;
}

/**
 * `clerk` from `@clerk/testing`, whose email sign-in looks the account up
 * and makes a sign-in token through the Backend API. When Clerk refuses
 * either with 429, before the page has changed, it waits and tries again.
 * A ticket sign-in isn't tried again: Clerk may have redeemed the ticket
 * before refusing, and a ticket works once.
 */
export const clerk = {
  ...testing,
  signIn: async (options: ProviderSignIn) => {
    if (!("emailAddress" in options)) return testing.signIn(options);
    for (let attempt = 0; ; attempt++) {
      try {
        return await testing.signIn(options);
      } catch (error) {
        const limited =
          error instanceof Error && error.message.includes("Too Many Requests");
        if (!limited || attempt === retries) throw error;
        await sleep(pause(attempt, null));
      }
    }
  },
};
