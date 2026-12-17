/**
 * The check that a browser session is still active before Fitness answers
 * for its account: Clerk's answers, how they're kept, and what happens when
 * Clerk can't answer. Session and user IDs are synthetic.
 */
import { describe, expect, test } from "bun:test";
import { ClerkAPIResponseError } from "@clerk/shared/error";
import type { Refusal } from "../src/server/session";
import {
  browserSession,
  configure,
  installClerkFake,
  syntheticOwner,
} from "./clerk-fake";

const fake = installClerkFake();
configure("postgresql://test:test@127.0.0.1:9/fitness_unit");
const { sessionCheck, SessionUnconfirmed } =
  await import("../src/server/session");
const { logRefusal } = await import("../src/server/refusal-log");
const {
  clearEligibleEmailCacheForTests,
  eligibleEmail,
  requireOwner,
  NobodySignedIn,
  OwnerAccessError,
} = await import("../src/server/auth");
const { activeAccount } = await import("../src/server/session");
const { answerForPage } = await import("../src/server/page-account");
const { whileLimited } = await import("../src/server/clerk-limit");
const { signedOut } = await import("../src/server/signed-out");
const { accountHeader } = await import("../src/account-guard");
const { accountAccessMessage } = await import("../src/server/config");

const owner = "user_synthetic_a";
const other = "user_synthetic_b";

function clerkError(
  status: number,
  options: { code?: string; retryAfter?: number } = {},
) {
  const error = new ClerkAPIResponseError(`Clerk responded ${status}`, {
    data: options.code
      ? [{ code: options.code, message: "x", long_message: "x" }]
      : [],
    status,
    retryAfter: options.retryAfter,
  });
  return error;
}

/** A session check with a clock the test moves, and Clerk's answers queued. */
function harness(options: { activeForMs?: number; endedKept?: number } = {}) {
  let time = 1_000_000;
  const asked: string[] = [];
  const waits: number[] = [];
  const refused: Refusal[] = [];
  const answers: (
    | { status: string; userId: string }
    | Error
    | (() => Promise<{ status: string; userId: string }>)
  )[] = [];
  const check = sessionCheck({
    lookup: async (sessionId) => {
      asked.push(sessionId);
      const next = answers.shift() ?? { status: "active", userId: owner };
      if (next instanceof Error) throw next;
      if (typeof next === "function") return next();
      return next;
    },
    now: () => time,
    wait: async (ms) => {
      waits.push(ms);
      time += ms;
    },
    lookupTimeoutMs: 50,
    onRefused: (refusal) => refused.push(refusal),
    ...options,
  });
  return {
    check,
    asked,
    waits,
    refused,
    answers,
    advance: (ms: number) => (time += ms),
  };
}

describe("sessionCheck", () => {
  test("an active session is active for its own account only", async () => {
    const { check, answers } = harness();
    expect(await check("sess_1", owner)).toBe(true);
    answers.push({ status: "active", userId: owner });
    expect(await check("sess_2", other)).toBe(false);
  });

  test("an active answer is kept briefly, then Clerk is asked again", async () => {
    const { check, asked, answers, advance } = harness({ activeForMs: 1000 });
    expect(await check("sess_1", owner)).toBe(true);
    advance(999);
    expect(await check("sess_1", owner)).toBe(true);
    expect(asked).toHaveLength(1);
    // A sign-out takes effect once the answer lapses.
    answers.push({ status: "ended", userId: owner });
    advance(1);
    expect(await check("sess_1", owner)).toBe(false);
    expect(asked).toHaveLength(2);
  });

  test("requests that arrive while Clerk is answering share one lookup", async () => {
    const { check, asked, answers } = harness();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    answers.push(async () => {
      await held;
      return { status: "active", userId: owner };
    });
    const checks = [check("sess_1", owner), check("sess_1", owner)];
    answer();
    expect(await Promise.all(checks)).toEqual([true, true]);
    expect(asked).toEqual(["sess_1"]);
  });

  test("the active answer lapses from when Clerk was asked", async () => {
    const { check, asked, answers, advance } = harness({ activeForMs: 1000 });
    answers.push(async () => {
      advance(600);
      return { status: "active", userId: owner };
    });
    expect(await check("sess_1", owner)).toBe(true);
    advance(400);
    answers.push({ status: "ended", userId: owner });
    expect(await check("sess_1", owner)).toBe(false);
    expect(asked).toHaveLength(2);
  });

  test("an ended session stays ended without asking again", async () => {
    const { check, asked, answers, advance } = harness();
    for (const status of [
      "ended",
      "removed",
      "revoked",
      "expired",
      "abandoned",
      "replaced",
    ]) {
      answers.push({ status, userId: owner });
      expect(await check(`sess_${status}`, owner)).toBe(false);
    }
    advance(60_000);
    for (const status of ["ended", "removed"])
      expect(await check(`sess_${status}`, owner)).toBe(false);
    expect(asked).toHaveLength(6);
  });

  test("a session Clerk doesn't know is ended", async () => {
    const { check, asked, answers } = harness();
    answers.push(clerkError(404, { code: "resource_not_found" }));
    expect(await check("sess_gone", owner)).toBe(false);
    expect(await check("sess_gone", owner)).toBe(false);
    expect(asked).toHaveLength(1);
  });

  test("only the most recent ended sessions are kept", async () => {
    const { check, asked, answers } = harness({ endedKept: 2 });
    for (const id of ["sess_1", "sess_2", "sess_3"]) {
      answers.push({ status: "ended", userId: owner });
      await check(id, owner);
    }
    answers.push({ status: "ended", userId: owner });
    expect(await check("sess_1", owner)).toBe(false);
    expect(await check("sess_3", owner)).toBe(false);
    expect(asked).toEqual(["sess_1", "sess_2", "sess_3", "sess_1"]);
  });

  test("a pending session is refused and asked about again", async () => {
    const { check, asked, answers } = harness();
    answers.push({ status: "pending", userId: owner });
    expect(await check("sess_1", owner)).toBe(false);
    expect(await check("sess_1", owner)).toBe(true);
    expect(asked).toHaveLength(2);
  });

  test("a rate limit is retried after the wait Clerk asks for", async () => {
    const { check, asked, waits, answers } = harness();
    answers.push(clerkError(429, { retryAfter: 1 }));
    expect(await check("sess_1", owner)).toBe(true);
    expect(waits).toEqual([1000]);
    expect(asked).toHaveLength(2);
  });

  test("a rate limit without a wait is retried a little later each time", async () => {
    const { check, waits, answers } = harness();
    answers.push(clerkError(429), clerkError(429));
    expect(await check("sess_1", owner)).toBe(true);
    expect(waits).toEqual([250, 500]);
  });

  test("a rate limit that lasts too long refuses requests until it ends", async () => {
    const { check, asked, waits, answers, advance } = harness();
    answers.push(clerkError(429, { retryAfter: 10 }));
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(waits).toEqual([]);
    // Requests during Clerk's wait are refused without asking Clerk.
    await expect(check("sess_2", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(asked).toEqual(["sess_1"]);
    // Nothing is kept, so the session works once the wait is over.
    advance(10_000);
    expect(await check("sess_1", owner)).toBe(true);
    expect(asked).toEqual(["sess_1", "sess_1"]);
  });

  test("a request during a short rate limit waits for it to end", async () => {
    const { check, asked, waits, answers } = harness();
    answers.push(
      clerkError(429, { retryAfter: 1 }),
      clerkError(429, { retryAfter: 1 }),
      clerkError(429, { retryAfter: 1 }),
    );
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(waits).toEqual([1000, 1000]);
    // Clerk asked for another second, so the next request waits for it.
    expect(await check("sess_2", owner)).toBe(true);
    expect(waits).toEqual([1000, 1000, 1000]);
    expect(asked).toHaveLength(4);
  });

  test("retries stop after three lookups", async () => {
    const { check, asked, waits, answers } = harness();
    answers.push(
      clerkError(429, { retryAfter: 1 }),
      clerkError(429, { retryAfter: 1 }),
      clerkError(429, { retryAfter: 1 }),
    );
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(asked).toHaveLength(3);
    expect(waits).toEqual([1000, 1000]);
  });

  test("retries stop within their time", async () => {
    const { check, asked, waits, answers } = harness();
    answers.push(
      clerkError(429, { retryAfter: 2 }),
      clerkError(429, { retryAfter: 2 }),
    );
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(asked).toHaveLength(2);
    expect(waits).toEqual([2000]);
  });

  test("a rate limit that asks for no wait still waits a little", async () => {
    const { check, waits, answers } = harness();
    answers.push(
      clerkError(429, { retryAfter: 0 }),
      clerkError(429, { retryAfter: 0 }),
      clerkError(429, { retryAfter: 0 }),
    );
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(waits).toEqual([250, 250]);
  });

  test("an answer that arrives too late is refused", async () => {
    const { check, asked, answers, advance } = harness({ activeForMs: 1000 });
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    // Clerk reads the session as active, then the answer is slow to arrive.
    answers.push(async () => {
      await held;
      return { status: "active", userId: owner };
    });
    const first = check("sess_1", owner);
    advance(999);
    const joined = check("sess_1", owner);
    advance(1);
    answer();
    for (const result of await Promise.allSettled([first, joined]))
      expect(result.status === "rejected" && result.reason).toBeInstanceOf(
        SessionUnconfirmed,
      );
    // Nothing is kept, so the next request asks again.
    answers.push({ status: "ended", userId: owner });
    expect(await check("sess_1", owner)).toBe(false);
    expect(asked).toEqual(["sess_1", "sess_1"]);
  });

  test("a wait that another request lengthens is waited out before asking", async () => {
    let time = 0;
    const sent: string[] = [];
    let limitOther = () => {};
    const otherLimited = new Promise<void>((resolve) => (limitOther = resolve));
    const check = sessionCheck({
      lookup: async (id) => {
        sent.push(id);
        if (sent.length > 2) return { status: "active", userId: owner };
        // Both lookups are on their way when Clerk limits them.
        if (id === "sess_1") throw clerkError(429, { retryAfter: 1 });
        await otherLimited;
        throw clerkError(429, { retryAfter: 5 });
      },
      now: () => time,
      wait: async (ms) => {
        // While the first request sleeps, Clerk limits the other for longer.
        limitOther();
        await new Promise((resolve) => setTimeout(resolve, 0));
        time += ms;
      },
    });
    const other = check("sess_2", owner);
    const first = check("sess_1", owner);
    // The first request wakes inside the longer wait, which outlasts its
    // time to retry, so it's refused without asking Clerk again.
    for (const result of await Promise.allSettled([first, other]))
      expect(result.status === "rejected" && result.reason).toBeInstanceOf(
        SessionUnconfirmed,
      );
    expect(sent).toEqual(["sess_2", "sess_1"]);
  });

  test("an ended answer wins over an older active one that arrives later", async () => {
    const { check, asked, answers, advance } = harness({ activeForMs: 1000 });
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    answers.push(async () => {
      await held;
      return { status: "active", userId: owner };
    });
    const first = check("sess_1", owner);
    // A request too late to share that lookup asks again, and Clerk says
    // the session ended.
    advance(1001);
    answers.push({ status: "ended", userId: owner });
    expect(await check("sess_1", owner)).toBe(false);
    // The older answer arrives afterwards, still within its time.
    advance(-501);
    answer();
    expect(await first).toBe(false);
    expect(await check("sess_1", owner)).toBe(false);
    expect(asked).toEqual(["sess_1", "sess_1"]);
  });

  test("an outage, an error or no answer in time refuses the session", async () => {
    const { check, answers } = harness();
    answers.push(clerkError(502));
    await expect(check("sess_1", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    answers.push(clerkError(401, { code: "authentication_invalid" }));
    await expect(check("sess_2", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    answers.push(new TypeError("fetch failed"));
    await expect(check("sess_3", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    answers.push(() => new Promise(() => {}));
    await expect(check("sess_4", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
  });

  test("each refusal reports its reason and timings, without IDs", async () => {
    const { check, answers, advance, refused } = harness();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    answers.push(async () => {
      await held;
      return { status: "active", userId: owner };
    });
    const late = check("sess_1", owner);
    advance(1200);
    answer();
    await expect(late).rejects.toBeInstanceOf(SessionUnconfirmed);
    answers.push(clerkError(502));
    await expect(check("sess_2", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    answers.push(() => new Promise(() => {}));
    await expect(check("sess_3", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    answers.push(clerkError(429, { retryAfter: 10 }));
    await expect(check("sess_4", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    await expect(check("sess_5", owner)).rejects.toBeInstanceOf(
      SessionUnconfirmed,
    );
    expect(refused).toEqual([
      { reason: "late", ageMs: 1200, lookupMs: 1200, requestMs: 1200 },
      { reason: "error", lookupMs: 0, status: 502 },
      { reason: "timeout", lookupMs: 0 },
      { reason: "limited", attempts: 1, waitedMs: 0, retryAfterMs: 10_000 },
      { reason: "limited", attempts: 0, waitedMs: 0, retryAfterMs: 10_000 },
    ]);
    expect(JSON.stringify(refused)).not.toMatch(/sess_|user_/);
  });

  test("refusals are written only when the provider checks ask for them", () => {
    const written: unknown[][] = [];
    const original = console.error;
    const setting = process.env.FITNESS_LOG_SESSION_REFUSALS;
    console.error = (...args: unknown[]) => written.push(args);
    try {
      delete process.env.FITNESS_LOG_SESSION_REFUSALS;
      logRefusal("session", { reason: "timeout", lookupMs: 5000 });
      expect(written).toEqual([]);
      process.env.FITNESS_LOG_SESSION_REFUSALS = "1";
      logRefusal("session", { reason: "timeout", lookupMs: 5000 });
      expect(written).toEqual([
        [
          '[clerk refusal] {"source":"session","reason":"timeout","lookupMs":5000}',
        ],
      ]);
    } finally {
      console.error = original;
      if (setting === undefined)
        delete process.env.FITNESS_LOG_SESSION_REFUSALS;
      else process.env.FITNESS_LOG_SESSION_REFUSALS = setting;
    }
  });

  test("requests sharing a refused lookup are all refused", async () => {
    const { check, answers } = harness();
    let fail = () => {};
    const held = new Promise<void>((resolve) => (fail = resolve));
    answers.push(async () => {
      await held;
      throw clerkError(503);
    });
    const checks = [check("sess_1", owner), check("sess_1", owner)];
    fail();
    for (const result of await Promise.allSettled(checks))
      expect(result.status).toBe("rejected");
  });
});

describe("whileLimited", () => {
  /** A clock the waits move, and the waits Clerk's limits asked for. */
  function limiter(
    options: { retryWithinMs?: number; attempts?: number } = {},
  ) {
    let time = 0;
    const waits: number[] = [];
    return {
      waits,
      run<T>(call: () => Promise<T>) {
        return whileLimited(call, {
          ...options,
          now: () => time,
          wait: async (ms) => {
            waits.push(ms);
            time += ms;
          },
        });
      },
    };
  }
  /** A call that Clerk limits `times` times, then answers. */
  function limitedCall(times: number, retryAfter?: number) {
    let calls = 0;
    const call = async () => {
      calls++;
      if (calls <= times) throw clerkError(429, { retryAfter });
      return "answered";
    };
    return { call, calls: () => calls };
  }

  test("an answer comes back at once", async () => {
    const { run, waits } = limiter();
    expect(await run(async () => "answered")).toBe("answered");
    expect(waits).toEqual([]);
  });

  test("a limited call runs again after the wait Clerk names", async () => {
    const { run, waits } = limiter();
    const { call, calls } = limitedCall(1, 2);
    expect(await run(call)).toBe("answered");
    expect(waits).toEqual([2000]);
    expect(calls()).toBe(2);
  });

  test("without a named wait, each wait is twice the last", async () => {
    const { run, waits } = limiter();
    const { call } = limitedCall(2);
    expect(await run(call)).toBe("answered");
    expect(waits).toEqual([250, 500]);
  });

  test("a named wait of nothing still waits a little", async () => {
    const { run, waits } = limiter();
    const { call } = limitedCall(1, 0);
    expect(await run(call)).toBe("answered");
    expect(waits).toEqual([250]);
  });

  test("calls stop after three, with Clerk's limit", async () => {
    const { run } = limiter();
    const { call, calls } = limitedCall(5);
    const error = await run(call).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ClerkAPIResponseError);
    expect((error as ClerkAPIResponseError).status).toBe(429);
    expect(calls()).toBe(3);
  });

  test("a wait past the time allowed isn't waited", async () => {
    const { run, waits } = limiter();
    const { call, calls } = limitedCall(1, 4);
    await expect(run(call)).rejects.toBeInstanceOf(ClerkAPIResponseError);
    expect(waits).toEqual([]);
    expect(calls()).toBe(1);
  });

  test("other failures aren't tried again", async () => {
    const { run, waits } = limiter();
    let calls = 0;
    const failing = async () => {
      calls++;
      throw clerkError(502);
    };
    await expect(run(failing)).rejects.toBeInstanceOf(ClerkAPIResponseError);
    await expect(
      run(async () => {
        calls++;
        throw new Error("Network unreachable");
      }),
    ).rejects.toThrow("Network unreachable");
    expect(calls).toBe(2);
    expect(waits).toEqual([]);
  });
});

describe("the browser's account", () => {
  test("is the account of an active session", async () => {
    fake.reset();
    fake.browserUser = syntheticOwner.id;
    expect(await requireOwner()).toBe(syntheticOwner.id);
  });

  test("is nobody once Clerk has ended the session, though its token is valid", async () => {
    fake.reset();
    // A session this process hasn't seen, so no earlier answer is kept.
    const user = "user_synthetic_ended";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.endedSessions.add(browserSession(user));
    await expect(requireOwner()).rejects.toBeInstanceOf(NobodySignedIn);
    // An API route's refusal names nobody, so a page that shows the
    // account fails the request without showing anything.
    const refused = await signedOut(
      await requireOwner().catch((error: unknown) => error),
      "Sign in.",
    );
    expect(refused.status).toBe(403);
    expect(refused.headers.get(accountHeader)).toBe("");
  });

  test("is refused, for nobody, when Clerk can't confirm the session", async () => {
    fake.reset();
    const user = "user_synthetic_unconfirmed";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.sessionsFail = 502;
    const error = await requireOwner().catch((error: unknown) => error);
    expect(error).toBeInstanceOf(SessionUnconfirmed);
    const refused = await signedOut(error, "Sign in.");
    expect(refused.status).toBe(503);
    expect(refused.headers.get(accountHeader)).toBe("");
    // Nothing is kept, so the session works once Clerk answers.
    fake.sessionsFail = null;
    expect(await requireOwner()).toBe(user);
  });

  test("is confirmed once Clerk stops limiting the user lookup", async () => {
    fake.reset();
    const user = "user_synthetic_limited";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.usersLimited = 2;
    fake.usersRetryAfter = 0;
    expect(await requireOwner()).toBe(user);
    expect(fake.userLookups).toBe(3);
  });

  test("is nobody when the session ends while the user lookup waits for Clerk", async () => {
    fake.reset();
    const user = "user_synthetic_ends_while_limited";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.usersLimited = 1;
    fake.usersRetryAfter = 1;
    const ending = setTimeout(
      () => fake.endedSessions.add(browserSession(user)),
      100,
    );
    try {
      await expect(requireOwner()).rejects.toBeInstanceOf(NobodySignedIn);
      expect(fake.userLookups).toBe(2);
    } finally {
      clearTimeout(ending);
    }
  });

  test("fails while Clerk keeps limiting the user lookup", async () => {
    fake.reset();
    const user = "user_synthetic_still_limited";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.usersLimited = 10;
    fake.usersRetryAfter = 0;
    const error = await requireOwner().catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ClerkAPIResponseError);
    expect(fake.userLookups).toBe(3);
  });
});

/** What a server function a page calls for `pageAccount` answers. */
async function callFromPage(
  pageAccount: string | null,
  handler: () => Promise<string>,
) {
  let ran = false;
  try {
    const answer = await answerForPage(pageAccount, activeAccount, () => {
      ran = true;
      return handler();
    });
    return { ran, answer };
  } catch (error) {
    return { ran, error };
  }
}
/** The account a refusal names, or "not a refusal". */
function refusedFor(error: unknown) {
  if (!(error instanceof Response)) return "not a refusal";
  expect(error.status).toBe(409);
  return error.headers.get(accountHeader);
}

describe("a server function a page calls", () => {
  test("runs for the account the page shows", async () => {
    fake.reset();
    fake.browserUser = syntheticOwner.id;
    const { ran, answer } = await callFromPage(syntheticOwner.id, requireOwner);
    expect(ran).toBe(true);
    expect(answer).toBe(syntheticOwner.id);
  });

  test("is refused, without running, for the account signed in or for nobody", async () => {
    fake.reset();
    fake.browserUser = syntheticOwner.id;
    const other = await callFromPage("user_synthetic_other", requireOwner);
    expect(other.ran).toBe(false);
    expect(refusedFor(other.error)).toBe(syntheticOwner.id);
    fake.browserUser = "";
    const nobody = await callFromPage(syntheticOwner.id, requireOwner);
    expect(nobody.ran).toBe(false);
    expect(refusedFor(nobody.error)).toBe("");
  });

  test("is refused for nobody when the session ends while the user lookup waits for Clerk", async () => {
    fake.reset();
    const user = "user_synthetic_page_ends_while_limited";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.usersLimited = 1;
    fake.usersRetryAfter = 1;
    const ending = setTimeout(
      () => fake.endedSessions.add(browserSession(user)),
      100,
    );
    try {
      const { ran, error } = await callFromPage(user, requireOwner);
      expect(ran).toBe(true);
      expect(refusedFor(error)).toBe("");
      expect(fake.userLookups).toBe(2);
    } finally {
      clearTimeout(ending);
    }
  });

  test("is refused for nobody when Clerk can't confirm the session after the user lookup waits", async () => {
    fake.reset();
    const user = "user_synthetic_page_unconfirmed_while_limited";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.browserUser = user;
    fake.usersLimited = 1;
    fake.usersRetryAfter = 1;
    const failing = setTimeout(() => (fake.sessionsFail = 502), 100);
    try {
      const { ran, error } = await callFromPage(user, requireOwner);
      expect(ran).toBe(true);
      expect(refusedFor(error)).toBe("");
    } finally {
      clearTimeout(failing);
    }
  });

  test("keeps the message for an account without Fitness access", async () => {
    fake.reset();
    const user = "user_synthetic_page_not_invited";
    fake.users.set(user, { email: "someone@example.com", verified: true });
    fake.browserUser = user;
    const { ran, error } = await callFromPage(user, requireOwner);
    expect(ran).toBe(true);
    expect(error).toBeInstanceOf(OwnerAccessError);
    expect(error).not.toBeInstanceOf(NobodySignedIn);
    expect((error as Error).message).toBe(accountAccessMessage());
  });

  test("that names no account fails as its function does", async () => {
    fake.reset();
    const { ran, error } = await callFromPage(null, requireOwner);
    expect(ran).toBe(true);
    expect(error).toBeInstanceOf(NobodySignedIn);
  });

  test("eligibleEmail caches verified lookups and deduplicates concurrent calls", async () => {
    fake.reset();
    clearEligibleEmailCacheForTests();
    const user = "user_synthetic_cached_email";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    const [a, b] = await Promise.all([
      eligibleEmail(user),
      eligibleEmail(user),
    ]);
    expect(a).toBe(syntheticOwner.email);
    expect(b).toBe(syntheticOwner.email);
    expect(fake.userLookups).toBe(1);
    expect(await eligibleEmail(user)).toBe(syntheticOwner.email);
    expect(fake.userLookups).toBe(1);
  });

  test("eligibleEmail evicts a stalled lookup after its deadline so the next call recovers", async () => {
    fake.reset();
    clearEligibleEmailCacheForTests();
    const user = "user_synthetic_stalled_email";
    fake.users.set(user, { email: syntheticOwner.email, verified: true });
    fake.usersStall = new Promise(() => undefined);
    await expect(eligibleEmail(user, { timeoutMs: 20 })).rejects.toThrow(
      "timed out",
    );
    fake.usersStall = null;
    expect(await eligibleEmail(user, { timeoutMs: 200 })).toBe(
      syntheticOwner.email,
    );
    expect(fake.userLookups).toBe(2);
  });
});
