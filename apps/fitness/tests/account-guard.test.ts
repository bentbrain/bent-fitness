import { expect, test } from "bun:test";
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
  // nobody signed in for a moment. The page sends again, and goes on once
  // the server finds the account it shows.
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
  expect(sent.length - sentBefore).toBe(3);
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

test("a page locks once the server still finds nobody signed in after it sends again", async () => {
  // A fresh copy of the guard, because the first test left its page locked.
  const guard: typeof Guard = await import(`../src/account-guard?${"nobody"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 1, 1, 1);
  const leave = guard.showAccount("user_a");
  let sends = 0;
  globalThis.fetch = Object.assign(
    async () => {
      sends++;
      return new Response("Sign in", {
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
  expect(sends).toBe(4);
  expect(guard.accountLocked()).toBe(true);
  leave();
});

test("while a request checks whether anybody is signed in, nothing new sends or shows, and another account still locks at once", async () => {
  const guard: typeof Guard = await import(`../src/account-guard?${"held"}`);
  guard.nobodyRetryDelays.splice(0, guard.nobodyRetryDelays.length, 40, 40, 40);
  const leave = guard.showAccount("user_a");
  // Each URL answers with the accounts listed for it, in turn. An answer
  // waits for `gates` while one is set for its URL.
  const scripts = new Map<string, string[]>([
    ["/doubt", ["", "user_a"]],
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

  // A request already sent, whose answer arrives while another request
  // checks whether anybody is signed in.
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

  // The check ends when the server finds the account: both go on.
  await Promise.all([early, doubt, late]);
  expect(sent).toEqual(["/early", "/doubt", "/doubt", "/late"]);
  expect([...done].sort()).toEqual(["/doubt", "/early", "/late"]);
  expect(guard.accountLocked()).toBe(false);

  // During another check, an answer for another account, to a request sent
  // before the check began, locks the page at once, and the check stops.
  scripts.set("/doubt", ["", "", "", ""]);
  let openOther = () => {};
  gates.set("/other", new Promise<void>((resolve) => (openOther = resolve)));
  const other = read("/other");
  const doubtAgain = read("/doubt");
  await wait(10);
  openOther();
  await Promise.all([other, doubtAgain]);
  expect(guard.accountLocked()).toBe(true);
  expect(done.slice(3).sort()).toEqual(["/doubt refused", "/other refused"]);
  // The check sent its request once, and stopped in its first pause.
  expect(sent.slice(4)).toEqual(["/other", "/doubt"]);
  leave();
});
