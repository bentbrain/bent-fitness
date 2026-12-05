import { expect, mock, test } from "bun:test";
import { madeInHeader } from "@bent/fitness-contracts";
import {
  AccountSwitched,
  accountHeader,
  accountLocked,
  accountSwitchedMessage,
  checkAnswer,
  checkBeforeSending,
  fetchForAccount,
  nobodyRetryDelays,
  refusedForAccount,
  showAccount,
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

  // Clerk starting in a tab that just loaded can leave the server finding
  // nobody signed in for a moment. The page asks which account is signed
  // in, and once the server names the account it shows, sends again.
  nobodyRetryDelays.splice(0, nobodyRetryDelays.length, 1, 1, 1);
  const answers = ["", "", "user_b"];
  let downloading = false;
  answerFor = null;
  globalThis.fetch = Object.assign(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      const next = answers.shift() ?? "user_b";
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
      return new Response(body, {
        status: answerFor === "failed" ? 500 : 200,
        headers:
          answerFor === "failed" ? {} : { [accountHeader]: answerFor ?? next },
      });
    },
    { preconnect: () => {} },
  );
  const sentBefore = sent.length;
  await fetchForAccount("user_b", "/api/photos/1", {}, (response) =>
    response.text(),
  );
  // The photo, two checks, and the photo again.
  expect(
    sent.slice(sentBefore).map((headers) => headers.get(madeInHeader)),
  ).toEqual(["user_b", null, null, "user_b"]);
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

test("a page locks once the server still finds nobody signed in after it checks again", async () => {
  // A fresh copy of the guard, because the first test left its page locked.
  const guard: typeof Guard = await import(`../src/account-guard?${"nobody"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 1, 1, 1);
  const leave = guard.showAccount("user_a");
  const sent: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = String(input);
      sent.push(url);
      return url === guard.accountCheckPath
        ? new Response(null, {
            status: 204,
            headers: { [guard.accountHeader]: "" },
          })
        : new Response("Sign in", {
            status: 403,
            headers: { [guard.accountHeader]: "" },
          });
    },
    { preconnect: () => {} },
  );
  await expect(
    guard.fetchForAccount("user_a", "/api/export", {}, (response) =>
      response.text(),
    ),
  ).rejects.toThrow(guard.AccountSwitched);
  expect(sent).toEqual([
    "/api/export",
    guard.accountCheckPath,
    guard.accountCheckPath,
    guard.accountCheckPath,
  ]);
  expect(guard.accountLocked()).toBe(true);
  leave();
});

test("while the page checks which account is signed in, nothing new sends or shows, and another account still locks at once", async () => {
  const guard: typeof Guard = await import(`../src/account-guard?${"held"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 40, 40, 40);
  const leave = guard.showAccount("user_a");
  // Each URL answers with the accounts listed for it, in turn. An answer
  // waits for `gates` while one is set for its URL.
  const scripts = new Map<string, string[]>([
    ["/doubt", [""]],
    ["/early", ["user_a"]],
    ["/late", ["user_a"]],
    ["/other", ["user_b"]],
  ]);
  const gates = new Map<string, Promise<void>>();
  const sent: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = String(input);
      sent.push(url);
      await gates.get(url);
      const answer = scripts.get(url)?.shift() ?? "user_a";
      return new Response(url, { headers: { [guard.accountHeader]: answer } });
    },
    { preconnect: () => {} },
  );
  const done: string[] = [];
  const read = (url: string) =>
    guard
      .fetchForAccount("user_a", url, {}, (response) => response.text())
      .then(
        () => void done.push(url),
        () => void done.push(`${url} refused`),
      );
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  // A request already sent, whose answer arrives while the page checks
  // which account is signed in.
  let openEarly = () => {};
  gates.set("/early", new Promise<void>((resolve) => (openEarly = resolve)));
  const early = read("/early");
  const doubt = read("/doubt");
  await wait(10);
  openEarly();
  // A request made during the check.
  const late = read("/late");
  await wait(20);
  // The early answer arrived, but waits; the late request hasn't sent.
  expect(sent).toEqual(["/early", "/doubt"]);
  expect(done).toEqual([]);

  // The check ends when the server names the account: all three go on, and
  // the refused request sends once more.
  await Promise.all([early, doubt, late]);
  expect(sent).toEqual([
    "/early",
    "/doubt",
    guard.accountCheckPath,
    "/doubt",
    "/late",
  ]);
  expect([...done].sort()).toEqual(["/doubt", "/early", "/late"]);
  expect(guard.accountLocked()).toBe(false);

  // During another check, an answer for another account, to a request sent
  // before the check began, locks the page at once, and the check stops.
  scripts.set("/doubt", [""]);
  scripts.set(guard.accountCheckPath, ["", "", ""]);
  let openOther = () => {};
  gates.set("/other", new Promise<void>((resolve) => (openOther = resolve)));
  const other = read("/other");
  const doubtAgain = read("/doubt");
  await wait(10);
  openOther();
  await Promise.all([other, doubtAgain]);
  expect(guard.accountLocked()).toBe(true);
  expect(done.slice(3).sort()).toEqual(["/doubt refused", "/other refused"]);
  // The check stopped in its first pause, before it asked.
  expect(sent.slice(5)).toEqual(["/other", "/doubt"]);
  leave();
});

/** A fresh copy of the guard, showing `user_a`, with short pauses. */
async function freshGuard(tag: string) {
  const guard: typeof Guard = await import(`../src/account-guard?${tag}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 40, 40, 40);
  guard.showAccount("user_a");
  return guard;
}
/**
 * Answers each URL with the accounts listed for it, in turn. "offline"
 * fails the request, "503" answers a server error that names no account,
 * and a body held for a URL arrives when released. `sentWhileChecking`
 * lists each request, other than the check's own, that sent while the
 * page checked which account is signed in.
 */
function scriptedFetch(
  guard: typeof Guard,
  scripts: Map<string, string[]>,
  heldBodies = new Map<string, Promise<void>>(),
  answering: (url: string) => Promise<void> = async () => {},
) {
  const sent: string[] = [];
  const sentWhileChecking: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = String(input);
      sent.push(url);
      if (url !== guard.accountCheckPath && guard.accountChecking())
        sentWhileChecking.push(url);
      await answering(url);
      const answer = scripts.get(url)?.shift() ?? "user_a";
      if (answer === "offline") throw new TypeError("Failed to fetch");
      if (answer === "503") return new Response("Busy", { status: 503 });
      const held = heldBodies.get(url);
      const body = held
        ? new ReadableStream<Uint8Array>({
            start: async (controller) => {
              await held;
              controller.enqueue(new TextEncoder().encode(url));
              controller.close();
            },
          })
        : url;
      return new Response(body, { headers: { [guard.accountHeader]: answer } });
    },
    { preconnect: () => {} },
  );
  return { sent, sentWhileChecking };
}
const pauseFor = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

test("a reply that finishes arriving while the page checks which account is signed in waits for the check", async () => {
  const guard = await freshGuard("body");
  let finish = () => {};
  const { sent } = scriptedFetch(
    guard,
    new Map([["/doubt", [""]]]),
    new Map([["/photo", new Promise<void>((resolve) => (finish = resolve))]]),
  );
  const done: string[] = [];
  // The photo's headers pass before the check begins; its body is still
  // coming.
  const photo = guard
    .fetchForAccount("user_a", "/photo", {}, (response) => response.text())
    .then((text) => void done.push(text));
  await pauseFor(5);
  const doubt = guard.fetchForAccount("user_a", "/doubt", {}, (response) =>
    response.text(),
  );
  await pauseFor(5);
  finish();
  await pauseFor(15);
  expect(done).toEqual([]);
  await Promise.all([photo, doubt]);
  expect(done).toEqual(["/photo"]);
  expect(sent).toEqual(["/photo", "/doubt", guard.accountCheckPath, "/doubt"]);
});

for (const [ending, checks] of [
  ["an answer for another account", ["user_b"]],
  ["nobody signed in still", ["", "", ""]],
  ["no answer", ["offline", "offline", "offline"]],
  ["a server error that names no account", ["503", "503", "503"]],
] as const)
  test(`a check that ends with ${ending} locks the page before a request that waited sends`, async () => {
    const guard = await freshGuard(ending.replaceAll(" ", "-"));
    const { sent } = scriptedFetch(
      guard,
      new Map([
        ["/doubt", [""]],
        [guard.accountCheckPath, [...checks]],
      ]),
    );
    const doubt = guard
      .fetchForAccount("user_a", "/doubt", {}, (response) => response.text())
      .then(
        () => "answered",
        () => "refused",
      );
    await pauseFor(5);
    const waiting = guard
      .fetchForAccount("user_a", "/waiting", {}, (response) => response.text())
      .then(
        () => "answered",
        () => "refused",
      );
    expect(await doubt).toBe("refused");
    expect(await waiting).toBe("refused");
    expect(guard.accountLocked()).toBe(true);
    expect(sent).not.toContain("/waiting");
  });

test("a check goes on when the request that started it stops, and ends with the page locked", async () => {
  const guard = await freshGuard("initiator-stopped");
  const { sent } = scriptedFetch(
    guard,
    new Map([
      ["/doubt", [""]],
      [guard.accountCheckPath, ["", "", ""]],
    ]),
  );
  const stopDoubt = new AbortController();
  const doubt = guard
    .fetchForAccount(
      "user_a",
      "/doubt",
      { signal: stopDoubt.signal },
      (response) => response.text(),
    )
    .then(
      () => "answered",
      () => "stopped",
    );
  await pauseFor(5);
  const waiting = guard
    .fetchForAccount("user_a", "/waiting", {}, (response) => response.text())
    .then(
      () => "answered",
      () => "refused",
    );
  // The request that found nobody stops, as when its view closes.
  stopDoubt.abort();
  expect(await doubt).toBe("stopped");
  await pauseFor(5);
  expect(guard.accountChecking()).toBe(true);
  expect(await waiting).toBe("refused");
  expect(guard.accountLocked()).toBe(true);
  expect(sent).toEqual([
    "/doubt",
    guard.accountCheckPath,
    guard.accountCheckPath,
    guard.accountCheckPath,
  ]);
});

// A check can start in the moment another ends: a request that found
// nobody starts one while the requests the first check held wake. Each
// test delays that request's answer by one more step.
for (let steps = 0; steps <= 12; steps++)
  test(`nothing sends while the page checks which account is signed in, when a check starts ${steps} steps after another ends`, async () => {
    const guard = await freshGuard(`back-to-back-${steps}`);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    // The first check's answer, and the late refusal, arrive together.
    const { sentWhileChecking } = scriptedFetch(
      guard,
      new Map([
        ["/doubt", [""]],
        ["/late-doubt", [""]],
      ]),
      new Map(),
      async (url) => {
        if (url !== "/late-doubt" && url !== guard.accountCheckPath) return;
        await gate;
        if (url === "/late-doubt")
          for (let step = 0; step < steps; step++) await null;
      },
    );
    const read = (url: string) =>
      guard
        .fetchForAccount("user_a", url, {}, (response) => response.text())
        .then(
          () => "answered",
          () => "refused",
        );
    // Sent before any check, and answered once the gate opens.
    const lateDoubt = read("/late-doubt");
    await pauseFor(1);
    const doubt = read("/doubt");
    await pauseFor(1);
    expect(guard.accountChecking()).toBe(true);
    const waiting = [read("/waiting-1"), read("/waiting-2")];
    // The first check asks after 40 ms, and its answer waits for the gate.
    await pauseFor(60);
    release();
    expect(await Promise.all([lateDoubt, doubt, ...waiting])).toEqual([
      "answered",
      "answered",
      "answered",
      "answered",
    ]);
    expect(sentWhileChecking).toEqual([]);
    expect(guard.accountLocked()).toBe(false);
  });

test("a check whose question never gets an answer counts it as none, and ends with the page locked", async () => {
  const guard = await freshGuard("never-answers");
  guard.accountCheckTimeout.ms = 20;
  const sent: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push(url);
      if (url === guard.accountCheckPath)
        // The connection opens, and no headers ever arrive.
        return new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        );
      return new Response(url, {
        headers: { [guard.accountHeader]: url === "/doubt" ? "" : "user_a" },
      });
    },
    { preconnect: () => {} },
  );
  const doubt = guard
    .fetchForAccount("user_a", "/doubt", {}, (response) => response.text())
    .then(
      () => "answered",
      () => "refused",
    );
  await pauseFor(5);
  const waiting = guard
    .fetchForAccount("user_a", "/waiting", {}, (response) => response.text())
    .then(
      () => "answered",
      () => "refused",
    );
  expect(await doubt).toBe("refused");
  expect(await waiting).toBe("refused");
  expect(guard.accountLocked()).toBe(true);
  expect(sent).toEqual([
    "/doubt",
    guard.accountCheckPath,
    guard.accountCheckPath,
    guard.accountCheckPath,
  ]);
});

test("a check ends without locking when this tab moves to another account while it asks", async () => {
  const guard: typeof Guard = await import(`../src/account-guard?${"moved"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 40, 40, 40);
  const leaveA = guard.showAccount("user_a");
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const { sent } = scriptedFetch(
    guard,
    new Map([
      ["/doubt", [""]],
      [guard.accountCheckPath, ["user_b"]],
      ["/b", ["user_b"]],
    ]),
    new Map(),
    async (url) => {
      if (url === guard.accountCheckPath) await answered;
    },
  );
  const doubt = guard
    .fetchForAccount("user_a", "/doubt", {}, (response) => response.text())
    .then(
      () => "answered",
      () => "refused",
    );
  await pauseFor(60);
  expect(sent).toEqual(["/doubt", guard.accountCheckPath]);
  // The person signs in B in this tab while the check asks.
  leaveA();
  guard.showAccount("user_b");
  answer();
  expect(await doubt).toBe("refused");
  await pauseFor(5);
  expect(guard.accountChecking()).toBe(false);
  expect(guard.accountLocked()).toBe(false);
  // B's page goes on.
  expect(
    await guard.fetchForAccount("user_b", "/b", {}, (response) =>
      response.text(),
    ),
  ).toBe("/b");
});

for (const [when, asksBefore] of [
  ["before the check first asks", 0],
  ["between the check's asks", 1],
] as const)
  test(`a check ends at once without locking when this tab moves to another account ${when}`, async () => {
    const guard: typeof Guard = await import(
      `../src/account-guard?${`moved-${asksBefore}`}`
    );
    guard.nobodyRetryDelays.splice(
      0,
      guard.nobodyRetryDelays.length,
      40,
      40,
      40,
    );
    const leaveA = guard.showAccount("user_a");
    const { sent } = scriptedFetch(
      guard,
      new Map([
        ["/doubt", [""]],
        [guard.accountCheckPath, ["", "", ""]],
        ["/b", ["user_b"]],
      ]),
    );
    const doubt = guard
      .fetchForAccount("user_a", "/doubt", {}, (response) => response.text())
      .then(
        () => "answered",
        () => "refused",
      );
    await pauseFor(asksBefore === 0 ? 10 : 60);
    expect(sent.filter((url) => url === guard.accountCheckPath)).toHaveLength(
      asksBefore,
    );
    expect(guard.accountChecking()).toBe(true);
    // The person signs in B in this tab.
    leaveA();
    expect(guard.accountChecking()).toBe(false);
    guard.showAccount("user_b");
    expect(await doubt).toBe("refused");
    await pauseFor(150);
    // A's check asked nothing more, and B's page goes on.
    expect(sent.filter((url) => url === guard.accountCheckPath)).toHaveLength(
      asksBefore,
    );
    expect(guard.accountLocked()).toBe(false);
    expect(
      await guard.fetchForAccount("user_b", "/b", {}, (response) =>
        response.text(),
      ),
    ).toBe("/b");
  });

test("a refusal naming nobody that arrives after this tab moved to another account starts no check", async () => {
  const guard: typeof Guard = await import(`../src/account-guard?${"stale"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 40, 40, 40);
  const leaveA = guard.showAccount("user_a");
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const { sent } = scriptedFetch(
    guard,
    new Map([["/late", [""]]]),
    new Map(),
    async (url) => {
      if (url === "/late") await answered;
    },
  );
  const late = guard
    .fetchForAccount("user_a", "/late", {}, (response) => response.text())
    .then(
      () => "answered",
      () => "refused",
    );
  await pauseFor(5);
  leaveA();
  guard.showAccount("user_b");
  const checks: boolean[] = [];
  const stopListening = guard.subscribeAccountCheck(
    () => void checks.push(guard.accountChecking()),
  );
  answer();
  expect(await late).toBe("refused");
  await pauseFor(100);
  stopListening();
  expect(checks).toEqual([]);
  expect(sent).toEqual(["/late"]);
  expect(guard.accountLocked()).toBe(false);
});

// Runs last: it replaces the guard and the account check for the modules
// that import them.
test("pending changes export offline only once the page isn't checking which account is signed in", async () => {
  const guard = await freshGuard("release");
  let confirm: () => Promise<null> = async () => null;
  await mock.module("../src/account-guard", () => guard);
  await mock.module("../src/server/account-check", () => ({
    confirmAccount: () => confirm(),
  }));
  const { releaseForAccount } = await import("../src/account-release");
  const offline = { offline: "release" } as const;
  const downloads: string[] = [];

  // Offline, with nothing saying another account is signed in: the
  // device's own changes download.
  confirm = async () => {
    throw new TypeError("Failed to fetch");
  };
  await releaseForAccount(
    "user_a",
    () => void downloads.push("first"),
    offline,
  );
  expect(downloads).toEqual(["first"]);

  // The confirmation fails offline while the page checks which account is
  // signed in, and the check ends with another account: nothing downloads.
  scriptedFetch(
    guard,
    new Map([
      ["/doubt", [""]],
      [guard.accountCheckPath, ["user_b"]],
    ]),
  );
  const doubt = guard
    .fetchForAccount("user_a", "/doubt", {}, (response) => response.text())
    .catch(() => undefined);
  await pauseFor(5);
  const second = releaseForAccount(
    "user_a",
    () => void downloads.push("second"),
    offline,
  ).then(
    () => "released",
    () => "refused",
  );
  await doubt;
  expect(await second).toBe("refused");
  expect(downloads).toEqual(["first"]);
  expect(guard.accountLocked()).toBe(true);
});

// Runs last too, for the same reason. A check can start in the moment
// another ends, as a request that found nobody starts one while a download
// waits on the first. The download leaves the page only in a moment no
// check runs. Each round delays that request's answer by one more step.
test("a download never leaves the page while it checks which account is signed in, when a check starts in the moment another ends", async () => {
  const guard = await freshGuard("release-back-to-back");
  await mock.module("../src/account-guard", () => guard);
  await mock.module("../src/server/account-check", () => ({
    confirmAccount: async () => null,
  }));
  const { releaseForAccount } = await import("../src/account-release");
  for (let steps = 0; steps <= 12; steps++) {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const late = `/late-doubt-${steps}`;
    const doubt = `/doubt-${steps}`;
    scriptedFetch(
      guard,
      new Map([
        [doubt, [""]],
        [late, [""]],
      ]),
      new Map(),
      async (url) => {
        if (url !== late && url !== guard.accountCheckPath) return;
        await gate;
        if (url === late) for (let step = 0; step < steps; step++) await null;
      },
    );
    const read = (url: string) =>
      guard.fetchForAccount("user_a", url, {}, (response) => response.text());
    const lateDoubt = read(late);
    await pauseFor(1);
    const doubting = read(doubt);
    await pauseFor(1);
    expect(guard.accountChecking()).toBe(true);
    const whileChecking: boolean[] = [];
    const download = releaseForAccount(
      "user_a",
      () => void whileChecking.push(guard.accountChecking()),
    );
    await pauseFor(60);
    release();
    await Promise.all([lateDoubt, doubting, download]);
    expect({ steps, whileChecking }).toEqual({ steps, whileChecking: [false] });
  }
  expect(guard.accountLocked()).toBe(false);
});
