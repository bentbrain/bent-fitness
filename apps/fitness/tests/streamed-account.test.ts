import { expect, test } from "bun:test";
import {
  AccountStream,
  sessionRenewed,
  streamAccount,
  type StreamedAccount,
  type StreamedRecords,
} from "../src/streamed-account";

const records: StreamedRecords = {
  owner: "user_a",
  records: [],
  contract: 8,
  version: "8:d41d8cd98f00b204e9800998ecf8427e",
};
/** What the server streams for session `sess_a` of `user_a`. */
function streamedForA(
  read: Promise<StreamedRecords | null> = Promise.resolve(records),
): StreamedAccount {
  return { session: "sess_a", owner: "user_a", records: read };
}

test("the stream carries the session's ID and the account, and the records follow", async () => {
  const streamed = streamAccount("sess_a", "user_a", async () => records, 1000);
  expect(Object.keys(streamed).sort()).toEqual(["owner", "records", "session"]);
  expect(streamed).toMatchObject({ session: "sess_a", owner: "user_a" });
  expect(await streamed.records).toEqual(records);
});

test("a read that fails or runs late streams null, so the browser reads the records itself", async () => {
  const failed = streamAccount(
    "sess_a",
    "user_a",
    () => Promise.reject(new Error("The database is unavailable.")),
    1000,
  );
  expect(await failed.records).toBeNull();
  const late = streamAccount(
    "sess_a",
    "user_a",
    () => new Promise<StreamedRecords>(() => {}),
    10,
  );
  expect(await late.records).toBeNull();
});

test("the records open a view only for the session and account they were read for", async () => {
  const stream = new AccountStream(streamedForA());
  // Until Clerk loads, nothing opens.
  expect(stream.claim("user_a", null)).toBeNull();
  // Signed out, another session of the same account, or another account.
  expect(stream.claim("user_a", "")).toBeNull();
  expect(stream.claim("user_a", "sess_a2")).toBeNull();
  expect(stream.claim("user_b", "sess_b")).toBeNull();
  expect(stream.claim("user_b", "sess_a")).toBeNull();
  // The session they were read for opens them.
  const opening = stream.claim("user_a", "sess_a");
  expect(opening).not.toBeNull();
  expect(await opening?.arrived).toEqual(records);
});

test("a view that opens once the records have arrived needn't wait for them", async () => {
  let arrive: (value: StreamedRecords) => void = () => {};
  const stream = new AccountStream(
    streamedForA(new Promise((resolve) => (arrive = resolve))),
  );
  expect(stream.claim("user_a", "sess_a")?.ready).toBe(false);
  arrive(records);
  await Promise.resolve();
  await Promise.resolve();
  expect(stream.claim("user_a", "sess_a")?.ready).toBe(true);
});

test("a view's first load takes the records once, while Clerk still reports their session", async () => {
  const opening = new AccountStream(streamedForA()).claim("user_a", "sess_a");
  expect(await opening?.take("sess_a", "user_a")).toEqual(records);
  expect(await opening?.take("sess_a", "user_a")).toBeNull();
  // Clerk moved on after the view opened: to a new session of the same
  // account, to another account, or to nobody.
  for (const [session, owner] of [
    ["sess_a2", "user_a"],
    ["sess_b", "user_b"],
    ["", null],
  ] as const) {
    const moved = new AccountStream(streamedForA()).claim("user_a", "sess_a");
    expect(await moved?.take(session, owner)).toBeNull();
  }
});

test("a view whose session changes stops waiting on records still on their way", async () => {
  const opening = new AccountStream(
    streamedForA(new Promise<StreamedRecords>(() => {})),
  ).claim("user_a", "sess_a");
  expect(opening?.hasArrived).toBe(false);
  expect(opening?.readFor("sess_a", "user_a")).toBe(true);
  expect(opening?.readFor("sess_a2", "user_a")).toBe(false);
  expect(opening?.readFor("sess_a", "user_b")).toBe(false);
  expect(opening?.readFor(null, null)).toBe(false);
  // Records that never arrive don't hold a load for another session.
  expect(await opening?.take("sess_b", "user_b")).toBeNull();
});

test("a view knows once its records have arrived", async () => {
  let arrive: (value: StreamedRecords) => void = () => {};
  const opening = new AccountStream(
    streamedForA(new Promise((resolve) => (arrive = resolve))),
  ).claim("user_a", "sess_a");
  expect(opening?.hasArrived).toBe(false);
  arrive(records);
  await opening?.arrived;
  await Promise.resolve();
  expect(opening?.hasArrived).toBe(true);
});

test("once dropped, the records open nothing, and the router's copy goes too", async () => {
  const streamed = streamedForA();
  const stream = new AccountStream(streamed);
  stream.discard();
  expect(stream.claim("user_a", "sess_a")).toBeNull();
  expect("records" in streamed).toBe(false);
  // A view that opened before they were dropped keeps its own copy.
  const kept = new AccountStream(streamedForA());
  const opening = kept.claim("user_a", "sess_a");
  kept.discard();
  expect(await opening?.take("sess_a", "user_a")).not.toBeNull();
});

test("a page without a stream, or a stream cut short, opens nothing from it", async () => {
  expect(new AccountStream(null).claim("user_a", "sess_a")).toBeNull();
  expect(new AccountStream(undefined).claim("user_a", "sess_a")).toBeNull();
  expect(
    new AccountStream({ session: "sess_a", owner: "user_a" }).claim(
      "user_a",
      "sess_a",
    ),
  ).toBeNull();
  const cut = new AccountStream(
    streamedForA(Promise.reject(new Error("The stream ended early."))),
  ).claim("user_a", "sess_a");
  expect(await cut?.arrived).toBeNull();
});

test("only a move from one session to another reads the records again", () => {
  expect(sessionRenewed("sess_a", "sess_b")).toBe(true);
  expect(sessionRenewed("sess_a", "sess_a")).toBe(false);
  expect(sessionRenewed(null, "sess_a")).toBe(false);
  expect(sessionRenewed("", "sess_a")).toBe(false);
  expect(sessionRenewed("sess_a", "")).toBe(false);
  expect(sessionRenewed("sess_a", null)).toBe(false);
});
