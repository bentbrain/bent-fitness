import { expect, mock, test } from "bun:test";
import {
  accountServicesUnavailableMessage,
  madeInHeader,
} from "@bent/fitness-contracts";
import {
  AccountSwitched,
  accountHeader,
  accountLocked,
  accountSwitchedMessage,
  checkAnswer,
  checkBeforeSending,
  checkConfirmation,
  fetchForAccount,
  refusedForAccount,
  showAccount,
  SignedOut,
  subscribeAccountLock,
  untilLocked,
} from "../src/account-guard";
import type * as Guard from "../src/account-guard";

// The guard keeps one lock per page, so these steps run in order, as one
// page would: A's view, a switch to B in the same tab, then another tab's
// account answering.
test("a page locks at the first answer for another account, and only then", async () => {
  const leaveA = showAccount("user_a");
  // An answer for the account the page shows passes.
  expect(() => checkAnswer("user_a", "user_a")).not.toThrow();

  // The same tab moves from A to B: a late answer for A is dropped, but
  // the page doesn't lock.
  leaveA();
  const leaveB = showAccount("user_b");
  expect(() => checkAnswer("user_a", "user_a")).toThrow(AccountSwitched);
  // So is A's late answer, or refusal, now naming B: the tab moved to B.
  expect(() => checkAnswer("user_a", "user_b")).toThrow(AccountSwitched);
  expect(() => checkAnswer("user_a", null)).toThrow(AccountSwitched);
  expect(() => checkBeforeSending("user_a")).toThrow(AccountSwitched);
  expect(accountLocked()).toBe(false);

  // B's page sends with its account and reads only B's answers.
  const sent: Headers[] = [];
  let answerFor: string | null = "user_b";
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let hold = false;
  globalThis.fetch = Object.assign(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      if (hold)
        await new Promise<void>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
          void held.then(resolve);
        });
      return new Response("{}", {
        headers: answerFor ? { [accountHeader]: answerFor } : {},
      });
    },
    { preconnect: () => {} },
  );
  await fetchForAccount("user_b", "/api/export", {}, (response) =>
    response.text(),
  );
  expect(sent[0]?.get(madeInHeader)).toBe("user_b");

  // Clerk starting or refreshing its session can leave the server finding
  // nobody signed in for a moment. That refusal fails the request without
  // locking, and the page doesn't send it again on its own.
  let downloading = false;
  let nobody = true;
  answerFor = null;
  globalThis.fetch = Object.assign(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      if (hold)
        await new Promise<void>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
          void held.then(resolve);
        });
      // A download whose headers arrived and whose body is still coming.
      const body = downloading
        ? new ReadableStream<Uint8Array>({
            start: (controller) =>
              init?.signal?.addEventListener("abort", () =>
                controller.error(new DOMException("Aborted", "AbortError")),
              ),
          })
        : "{}";
      if (answerFor === null && nobody)
        return new Response("Sign in", {
          status: 403,
          headers: { [accountHeader]: "" },
        });
      return new Response(body, {
        status: answerFor === "failed" ? 500 : 200,
        headers:
          answerFor === "failed"
            ? {}
            : { [accountHeader]: answerFor ?? "user_b" },
      });
    },
    { preconnect: () => {} },
  );
  const sentBefore = sent.length;
  await expect(
    fetchForAccount("user_b", "/api/photos/1", {}, (response) =>
      response.text(),
    ),
  ).rejects.toThrow(SignedOut);
  expect(sent.length - sentBefore).toBe(1);
  expect(accountLocked()).toBe(false);
  // Once the account answers again, the same request goes through.
  nobody = false;
  await fetchForAccount("user_b", "/api/photos/1", {}, (response) =>
    response.text(),
  );
  expect(accountLocked()).toBe(false);

  // A failure that names no account holds no account data, so it fails
  // without locking the page.
  answerFor = "failed";
  await expect(
    fetchForAccount("user_b", "/api/export", {}, (response) => response.text()),
  ).rejects.toThrow("Fitness answered 500.");
  expect(accountLocked()).toBe(false);
  answerFor = "user_b";

  // A request still running when the page locks stops.
  hold = true;
  const running = fetchForAccount("user_b", "/api/photos/1", {}, (response) =>
    response.text(),
  ).then(
    () => "answered",
    () => "stopped",
  );
  // So does a download still arriving.
  hold = false;
  downloading = true;
  const download = fetchForAccount(
    "user_b",
    "/api/photos/2",
    { signal: new AbortController().signal },
    (response) => response.blob(),
  ).then(
    () => "downloaded",
    () => "stopped",
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  downloading = false;
  hold = true;
  let notified = 0;
  const stopListening = subscribeAccountLock(() => notified++);

  // Another tab signs in C, so the next answer is for C: the page locks.
  hold = false;
  answerFor = "user_c";
  await expect(
    fetchForAccount("user_b", "/api/export", {}, (response) => response.text()),
  ).rejects.toThrow(accountSwitchedMessage);
  expect(accountLocked()).toBe(true);
  expect(notified).toBe(1);
  expect(await running).toBe("stopped");
  expect(await download).toBe("stopped");
  release();

  // Locked, the page sends nothing more, even for the account it showed.
  const before = sent.length;
  await expect(
    fetchForAccount("user_b", "/api/export", {}, (response) => response.text()),
  ).rejects.toThrow(AccountSwitched);
  expect(sent.length).toBe(before);
  expect(() => checkAnswer("user_b", "user_b")).toThrow(AccountSwitched);
  // Requests made after a reload start unstopped: the lock stopped only
  // the requests that were running.
  expect(await untilLocked(null, async (signal) => signal.aborted)).toBe(false);
  stopListening();
  leaveB();
});

test("only the server's account refusal counts as one", () => {
  const refused = (status: number, headers: Record<string, string>) =>
    refusedForAccount(new Response(null, { status, headers }));
  // TanStack Start sends a refusal the middleware throws with status 200.
  expect(refused(200, { [accountHeader]: "user_b" })).toBe(true);
  expect(refused(409, { [accountHeader]: "user_b" })).toBe(true);
  // Nobody signed in: the header is there, and empty.
  expect(refused(200, { [accountHeader]: "" })).toBe(true);
  expect(refused(200, {})).toBe(false);
  expect(refused(409, {})).toBe(false);
});

const pauseFor = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
/** A fresh copy of the guard, showing `user_a`. */
async function freshGuard(tag: string) {
  const guard: typeof Guard = await import(`../src/account-guard?${tag}`);
  guard.showAccount("user_a");
  return guard;
}
/** Answers every request with `status`, naming `account` when it's given. */
function answerAll(status: number, account: string | null) {
  const sent: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      sent.push(String(input));
      return new Response("{}", {
        status,
        headers: account === null ? {} : { [accountHeader]: account },
      });
    },
    { preconnect: () => {} },
  );
  return sent;
}

test("a refusal because nobody is signed in fails that request without locking, and another account locks at once", async () => {
  const guard = await freshGuard("nobody");
  const read = (url: string) =>
    guard.fetchForAccount("user_a", url, {}, (response) => response.text());

  // An API route's refusal, and a server function's refusal, which
  // TanStack Start sends with status 200, both name nobody with "".
  for (const status of [403, 200]) {
    const sent = answerAll(status, "");
    await expect(read("/api/export")).rejects.toThrow(guard.SignedOut);
    expect(sent).toEqual(["/api/export"]);
    expect(guard.accountLocked()).toBe(false);
  }
  expect(() => guard.checkAnswer("user_a", "")).toThrow(guard.SignedOut);
  expect(guard.accountLocked()).toBe(false);

  // A's own answer still reads, after any number of those refusals.
  answerAll(200, "user_a");
  expect(await read("/api/photos/1")).toBe("{}");

  // A refusal for nobody that arrives after this tab moved to B is dropped
  // like any late answer for A, without locking.
  let leaveB = () => {};
  globalThis.fetch = Object.assign(
    async () => {
      leaveB = guard.showAccount("user_b");
      return new Response("Sign in", {
        status: 403,
        headers: { [guard.accountHeader]: "" },
      });
    },
    { preconnect: () => {} },
  );
  await expect(read("/api/export")).rejects.toThrow(guard.AccountSwitched);
  expect(guard.accountLocked()).toBe(false);
  leaveB();
  guard.showAccount("user_a");

  // Account data that names no account locks the page.
  answerAll(200, null);
  await expect(read("/api/export")).rejects.toThrow(guard.AccountSwitched);
  expect(guard.accountLocked()).toBe(true);
});

test("an answer for another account locks the page at once, whether a refusal or an answer", async () => {
  for (const [tag, status] of [
    ["refused", 403],
    ["answered", 200],
  ] as const) {
    const guard = await freshGuard(`another-${tag}`);
    let notified = 0;
    guard.subscribeAccountLock(() => notified++);
    const sent = answerAll(status, "user_b");
    await expect(
      guard.fetchForAccount("user_a", "/api/export", {}, (response) =>
        response.text(),
      ),
    ).rejects.toThrow(guard.accountSwitchedMessage);
    expect(guard.accountLocked()).toBe(true);
    expect(notified).toBe(1);
    // Nothing more sends, even for A.
    await expect(
      guard.fetchForAccount("user_a", "/api/export", {}, (response) =>
        response.text(),
      ),
    ).rejects.toThrow(guard.AccountSwitched);
    expect(sent).toEqual(["/api/export"]);
  }
});

test("the server confirms an account only for a page that names it", () => {
  expect(() => checkConfirmation("user_a", "user_a")).not.toThrow();
  expect(() => checkConfirmation(null, "user_a")).toThrow(AccountSwitched);
  expect(() => checkConfirmation(undefined, "user_a")).toThrow(AccountSwitched);
  expect(() => checkConfirmation("user_b", "user_a")).toThrow(AccountSwitched);
});

test("a watched account's page asks the server again as the tab comes back into view, and locks once another account answers", async () => {
  const guard = await freshGuard("watch");
  // The page starts on no account.
  guard.showAccount("user_a")();
  // The tab, which can go out of view and back.
  const view = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  const show = (state: DocumentVisibilityState) => {
    view.visibilityState = state;
    view.dispatchEvent(new Event("visibilitychange"));
  };
  // The account the server finds signed in. Each confirmation runs the
  // checks the function middleware makes around a server function call.
  let signedIn = "user_a";
  const asked: string[] = [];
  const confirm = async (owner: string) => {
    asked.push(owner);
    guard.checkBeforeSending(owner);
    guard.checkAnswer(owner, signedIn);
    return null;
  };
  let notified = 0;
  guard.subscribeAccountLock(() => notified++);

  // The view names A once it's watched.
  const stopA = guard.watchAccount("user_a", confirm, view);
  expect(guard.accountShown()).toBe("user_a");
  expect(asked).toEqual([]);
  // The tab goes out of view and back: only coming back asks.
  show("hidden");
  show("visible");
  await pauseFor(0);
  expect(asked).toEqual(["user_a"]);

  // Nobody signed in for a moment, as while Clerk refreshes: the page stays.
  signedIn = "";
  show("visible");
  await pauseFor(0);
  expect(guard.accountLocked()).toBe(false);

  // The tab moves to B on its own: A's view stops asking, and B's asks
  // for B.
  stopA();
  expect(guard.accountShown()).toBeNull();
  signedIn = "user_b";
  const stopB = guard.watchAccount("user_b", confirm, view);
  show("visible");
  await pauseFor(0);
  expect(asked).toEqual(["user_a", "user_a", "user_b"]);
  expect(guard.accountLocked()).toBe(false);

  // Another tab signs in C: the next confirmation locks the page, and the
  // page asks nothing more.
  signedIn = "user_c";
  show("visible");
  await pauseFor(0);
  expect(guard.accountLocked()).toBe(true);
  expect(notified).toBe(1);
  expect(guard.accountShown()).toBeNull();
  expect(() => guard.checkBeforeSending("user_b")).toThrow(
    guard.AccountSwitched,
  );
  expect(asked).toEqual(["user_a", "user_a", "user_b", "user_b"]);
  // Once B's view closes, the tab asks nothing more.
  stopB();
  show("visible");
  await pauseFor(0);
  expect(asked).toHaveLength(4);
});

// Runs last: it replaces the guard and the account check for the modules
// that import them.
test("account data leaves the page only once the server confirms its account, and pending changes also when no request reaches it", async () => {
  const guard = await freshGuard("release");
  let confirm: (owner: string) => Promise<null> = async () => null;
  const asked: string[] = [];
  await mock.module("../src/account-guard", () => guard);
  await mock.module("../src/server/account-check", () => ({
    confirmAccount: ({ data }: { data: { owner: string } }) => {
      asked.push(data.owner);
      return confirm(data.owner);
    },
  }));
  const { releaseForAccount } = await import("../src/account-release");
  const offline = { offline: "release" } as const;
  const released: string[] = [];
  const outcome = (name: string, options?: { offline: "release" | "refuse" }) =>
    releaseForAccount("user_a", () => void released.push(name), options).then(
      () => "released",
      (error: unknown) =>
        error instanceof guard.SignedOut
          ? "signed out"
          : error instanceof guard.AccountSwitched
            ? "switched"
            : "failed",
    );

  // The server confirms A, when asked about A.
  expect(await outcome("confirmed")).toBe("released");
  expect(asked).toEqual(["user_a"]);

  // Offline: a download refuses, and the device's own changes release.
  confirm = async () => {
    throw new guard.Unreachable("Failed to fetch");
  };
  expect(await outcome("offline download")).toBe("failed");
  expect(await outcome("offline changes", offline)).toBe("released");

  // Any answer that doesn't confirm the account refuses them: a server
  // error that names no account, a reply that doesn't decode, or any other
  // failure not marked as Fitness getting no request at all.
  for (const failure of [
    new Error("Fitness answered 503."),
    new SyntaxError("Unexpected token '<'"),
    new TypeError("Cannot read properties of undefined"),
  ]) {
    confirm = async () => {
      throw failure;
    };
    expect(await outcome(`${failure.name} changes`, offline)).toBe("failed");
  }

  // Nobody signed in: nothing releases, not even offline changes, and the
  // page stays open.
  confirm = async () => {
    throw new guard.SignedOut();
  };
  expect(await outcome("nobody download")).toBe("signed out");
  expect(await outcome("nobody changes", offline)).toBe("signed out");
  expect(guard.accountLocked()).toBe(false);

  // The page moves to B while A's confirmation is on its way.
  confirm = async () => {
    guard.showAccount("user_b");
    return null;
  };
  expect(await outcome("moved")).toBe("switched");
  guard.showAccount("user_a");

  // Another account: nothing releases.
  confirm = async () => {
    throw new guard.AccountSwitched();
  };
  expect(await outcome("another download")).toBe("switched");
  expect(await outcome("another changes", offline)).toBe("switched");

  // The server confirms only the account the page names when the request
  // goes: here the middleware reads the page's account, as it does when it
  // names it. A's view leaves before the confirmation goes, and is back
  // before the answer: nothing releases.
  confirm = async (owner) => {
    guard.checkConfirmation(guard.accountShown(), owner);
    return null;
  };
  const leaving = outcome("left before asking");
  // The tab shows B for a moment, then no account.
  guard.showAccount("user_b")();
  await pauseFor(5);
  guard.showAccount("user_a");
  expect(await leaving).toBe("switched");

  // Callers asking about different accounts in the same moment each get a
  // confirmation for their own.
  asked.length = 0;
  confirm = async () => null;
  const both = [
    outcome("together"),
    releaseForAccount("user_b", () => undefined).catch(() => undefined),
  ];
  await Promise.all(both);
  expect(asked.sort()).toEqual(["user_a", "user_b"]);
  expect(released).toEqual(["confirmed", "offline changes", "together"]);
});

test("a refusal for nobody asks Clerk to check the session again, once while it checks", async () => {
  const guard = await freshGuard("sign-in check");
  // Without a check set, the refusal still fails the request.
  expect(() => guard.checkAnswer("user_a", "")).toThrow(guard.SignedOut);
  await guard.checkSignIn();

  let checks = 0;
  let finish = () => {};
  const stop = guard.checkSignInWith(() => {
    checks++;
    return new Promise<void>((resolve) => (finish = resolve));
  });
  answerAll(200, "");
  const read = () =>
    guard.fetchForAccount("user_a", "/api/export", {}, (r) => r.text());
  await expect(read()).rejects.toThrow(guard.SignedOut);
  await expect(read()).rejects.toThrow(guard.SignedOut);
  expect(checks).toBe(1);
  // Callers wait for the check that's running.
  let settled = false;
  const waiting = guard.checkSignIn().then(() => (settled = true));
  await pauseFor(5);
  expect(settled).toBe(false);
  finish();
  await waiting;
  // The next refusal checks again, and a failed check still settles.
  stop();
  guard.checkSignInWith(async () => {
    checks++;
    throw new Error("Clerk unreachable");
  });
  expect(() => guard.checkAnswer("user_a", "")).toThrow(guard.SignedOut);
  await guard.checkSignIn();
  expect(checks).toBe(2);

  // An answer for the account, or for another, asks nothing.
  expect(() => guard.checkAnswer("user_a", "user_a")).not.toThrow();
  expect(() => guard.checkAnswer("user_a", "user_b")).toThrow(
    guard.AccountSwitched,
  );
  expect(checks).toBe(2);
});

test("a refused request runs once more only while Clerk still reports its session", async () => {
  const guard = await freshGuard("send after check");
  let session: string | null = "sess_a";
  let ends = false;
  guard.checkSignInWith(async () => {
    // Clerk finds the session ended, and signs the page out.
    if (ends) session = null;
  });
  const live = new AbortController().signal;
  /** A request the server refuses for nobody `refusals` times. */
  const refusedFor = (refusals: number) => {
    let sent = 0;
    return {
      send: async () => {
        sent++;
        if (sent <= refusals) throw new guard.SignedOut();
        return "records";
      },
      sent: () => sent,
    };
  };

  // Fitness couldn't confirm the session for a moment.
  const once = refusedFor(1);
  expect(
    await guard.sendAfterSignInCheck(once.send, () => session, live, {
      retryMs: 1,
    }),
  ).toBe("records");
  expect(once.sent()).toBe(2);

  // A second refusal stands.
  const twice = refusedFor(2);
  await expect(
    guard.sendAfterSignInCheck(twice.send, () => session, live, { retryMs: 1 }),
  ).rejects.toThrow(guard.SignedOut);
  expect(twice.sent()).toBe(2);

  // Clerk ended the session: the page signs out, and nothing is sent again.
  ends = true;
  const ended = refusedFor(1);
  await expect(
    guard.sendAfterSignInCheck(ended.send, () => session, live, { retryMs: 1 }),
  ).rejects.toThrow(guard.SignedOut);
  expect(ended.sent()).toBe(1);

  // Nothing is sent again without a session, after the request stopped, or
  // for any other failure.
  ends = false;
  const none = refusedFor(1);
  await expect(
    guard.sendAfterSignInCheck(none.send, () => null, live, { retryMs: 1 }),
  ).rejects.toThrow(guard.SignedOut);
  expect(none.sent()).toBe(1);
  session = "sess_a";
  const stopped = new AbortController();
  stopped.abort();
  const aborted = refusedFor(1);
  await expect(
    guard.sendAfterSignInCheck(aborted.send, () => session, stopped.signal, {
      retryMs: 1,
    }),
  ).rejects.toThrow(guard.SignedOut);
  expect(aborted.sent()).toBe(1);
  let failures = 0;
  await expect(
    guard.sendAfterSignInCheck(
      async () => {
        failures++;
        throw new Error("Fitness answered 500.");
      },
      () => session,
      live,
      { retryMs: 1 },
    ),
  ).rejects.toThrow("Fitness answered 500.");
  expect(failures).toBe(1);

  // Another session signed in while Clerk checked: the refusal stands.
  guard.checkSignInWith(async () => {
    session = "sess_b";
  });
  const switched = refusedFor(1);
  await expect(
    guard.sendAfterSignInCheck(switched.send, () => session, live, {
      retryMs: 1,
    }),
  ).rejects.toThrow(guard.SignedOut);
  expect(switched.sent()).toBe(1);

  // A request that stops while Clerk is still checking fails at once. The
  // check never settles, so this runs last.
  guard.checkSignInWith(() => new Promise<void>(() => {}));
  const stopping = new AbortController();
  const stalled = refusedFor(1);
  const waiting = guard.sendAfterSignInCheck(
    stalled.send,
    () => session,
    stopping.signal,
    { retryMs: 1 },
  );
  await pauseFor(5);
  stopping.abort();
  await expect(waiting).rejects.toThrow(guard.SignedOut);
  expect(stalled.sent()).toBe(1);
});

test("a first load runs again while account services are unavailable, for as long as the shared rule allows", async () => {
  const guard = await freshGuard("unavailable");
  let session: string | null = "sess_a";
  guard.checkSignInWith(async () => undefined);
  // A refusal with a 503 status is for account services being unavailable.
  expect(() => guard.checkAnswer("user_a", "", true)).toThrow(
    guard.ServicesUnavailable,
  );
  expect(new guard.ServicesUnavailable()).toBeInstanceOf(guard.SignedOut);
  expect(new guard.ServicesUnavailable().message).toBe(
    accountServicesUnavailableMessage,
  );

  const live = new AbortController().signal;
  /** A clock that moves by each wait, and the waits it saw. */
  const clock = () => {
    let time = 0;
    const waits: number[] = [];
    return {
      now: () => time,
      pause: async (ms: number) => {
        waits.push(ms);
        time += ms;
      },
      waits,
    };
  };
  /** A request the server refuses as unavailable `refusals` times. */
  const unavailableFor = (refusals: number) => {
    let sent = 0;
    return {
      send: async () => {
        sent++;
        if (sent <= refusals) throw new guard.ServicesUnavailable();
        return "records";
      },
      sent: () => sent,
    };
  };

  // Clerk stops limiting Fitness's requests after a few seconds.
  const brief = unavailableFor(3);
  const briefClock = clock();
  expect(
    await guard.sendAfterSignInCheck(brief.send, () => session, live, {
      whileUnavailable: true,
      ...briefClock,
    }),
  ).toBe("records");
  expect(brief.sent()).toBe(4);
  expect(briefClock.waits).toEqual([1000, 2000, 4000]);

  // It keeps limiting them: the last answer shows once the next run would
  // start more than 20 seconds after the first.
  const lasting = unavailableFor(100);
  const lastingClock = clock();
  await expect(
    guard.sendAfterSignInCheck(lasting.send, () => session, live, {
      whileUnavailable: true,
      ...lastingClock,
    }),
  ).rejects.toThrow(accountServicesUnavailableMessage);
  expect(lasting.sent()).toBe(5);
  expect(lastingClock.waits).toEqual([1000, 2000, 4000, 8000]);

  // A wait, or Clerk's check, that runs long past 20 seconds runs nothing
  // more.
  const slow = unavailableFor(100);
  let slowTime = 0;
  await expect(
    guard.sendAfterSignInCheck(slow.send, () => session, live, {
      whileUnavailable: true,
      now: () => slowTime,
      pause: async (ms) => {
        slowTime += ms + 19_500;
      },
    }),
  ).rejects.toThrow(guard.ServicesUnavailable);
  expect(slow.sent()).toBe(1);
  // A Clerk check that ends too late for another run starts no wait.
  const checked = unavailableFor(100);
  let checkedTime = 0;
  const checkedWaits: number[] = [];
  const stopSlowCheck = guard.checkSignInWith(async () => {
    checkedTime += 19_500;
  });
  await expect(
    guard.sendAfterSignInCheck(checked.send, () => session, live, {
      whileUnavailable: true,
      now: () => checkedTime,
      pause: async (ms) => {
        checkedWaits.push(ms);
      },
    }),
  ).rejects.toThrow(guard.ServicesUnavailable);
  expect(checked.sent()).toBe(1);
  expect(checkedWaits).toEqual([]);
  stopSlowCheck();
  // A refusal that comes too late for another run shows at once, without
  // waiting for Clerk's check.
  const stopStalledCheck = guard.checkSignInWith(
    () => new Promise<void>(() => {}),
  );
  let lateTime = 0;
  const late = await guard
    .sendAfterSignInCheck(
      async () => {
        lateTime = 19_500;
        throw new guard.ServicesUnavailable();
      },
      () => session,
      live,
      { whileUnavailable: true, now: () => lateTime },
    )
    .catch((error: unknown) => error);
  expect(late).toBeInstanceOf(guard.ServicesUnavailable);
  stopStalledCheck();
  guard.checkSignInWith(async () => undefined);

  // After the first load, the refusal runs once more, as for nobody.
  const later = unavailableFor(100);
  const laterClock = clock();
  await expect(
    guard.sendAfterSignInCheck(later.send, () => session, live, {
      retryMs: 1,
      ...laterClock,
    }),
  ).rejects.toThrow(guard.ServicesUnavailable);
  expect(later.sent()).toBe(2);
  expect(laterClock.waits).toEqual([1]);

  // A refusal because nobody is signed in still runs once more only.
  let sent = 0;
  await expect(
    guard.sendAfterSignInCheck(
      async () => {
        sent++;
        throw sent === 1
          ? new guard.ServicesUnavailable()
          : new guard.SignedOut();
      },
      () => session,
      live,
      { whileUnavailable: true, ...clock() },
    ),
  ).rejects.toThrow(guard.signedOutMessage);
  expect(sent).toBe(3);

  // Nothing runs again once Clerk reports another session, or none.
  const switching = unavailableFor(100);
  await expect(
    guard.sendAfterSignInCheck(switching.send, () => session, live, {
      whileUnavailable: true,
      now: () => 0,
      pause: async () => {
        if (switching.sent() === 2) session = null;
      },
    }),
  ).rejects.toThrow(guard.ServicesUnavailable);
  expect(switching.sent()).toBe(2);

  // A load that stops while it waits fails at once.
  session = "sess_a";
  const stopping = new AbortController();
  const stopped = unavailableFor(100);
  const waiting = guard.sendAfterSignInCheck(
    stopped.send,
    () => session,
    stopping.signal,
    {
      whileUnavailable: true,
      now: () => 0,
      pause: () => new Promise<void>(() => {}),
    },
  );
  await pauseFor(5);
  stopping.abort();
  await expect(waiting).rejects.toThrow(guard.ServicesUnavailable);
  expect(stopped.sent()).toBe(1);
});
