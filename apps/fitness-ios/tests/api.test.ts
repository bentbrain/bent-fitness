import { describe, expect, test } from "bun:test";
import { madeInHeader, photoOtherAccountMessage } from "@bent/fitness-contracts";
import type { PhotoUpload } from "@bent/fitness-contracts";
import { reportCopy, reportQueue } from "@bent/fitness-contracts/reports";
import { ApiError, SignedOutError, createApi } from "../src/data/api";
import { OfflineError } from "../src/data/sync-engine";
import { reportFailure } from "../src/screens/root/report";

/** A session whose generation the test moves, as a sign-out or sign-in does. */
function session() {
  const state = { generation: 1, tokens: 0 };
  return {
    state,
    source: {
      token: async ({ generation }: { generation?: number } = {}) => {
        if (generation !== undefined && generation !== state.generation) throw new Error("expired");
        return `token-${state.generation}-${++state.tokens}`;
      },
      invalidate: () => undefined,
      generation: () => state.generation,
    },
  };
}

describe("app API client", () => {
  test("a 401 refreshes the token once and tries again under the same sign-in", async () => {
    const { source } = session();
    const seen: string[] = [];
    const api = createApi("https://fitness.example", source, async (_url, init) => {
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      seen.push(auth);
      return seen.length === 1
        ? Response.json({ error: "Sign in to Fitness again.", code: "unauthorized" }, { status: 401 })
        : Response.json({ owner: "user_a", records: [] });
    });
    expect((await api.loadRecords()).owner).toBe("user_a");
    expect(seen).toEqual(["Bearer token-1-1", "Bearer token-1-2"]);
  });

  test("a photo chosen or removed under one sign-in is never sent under another", async () => {
    const { source, state } = session();
    const seen: string[] = [];
    const api = createApi("https://fitness.example", source, async (url) => {
      seen.push(url);
      return Response.json({ saved: true });
    });
    // The photo screen takes the sign-in before the picker or the removal
    // question opens; another account signs in while either is open.
    const chosenUnder = source.generation();
    state.generation = 2;
    const photo: PhotoUpload = { id: crypto.randomUUID(), name: "Rack", type: "image/png", base64: "" };
    await expect(api.uploadPhoto(photo, "user_a", chosenUnder)).rejects.toBeInstanceOf(SignedOutError);
    await expect(api.deletePhoto(photo.id, "user_a", chosenUnder)).rejects.toBeInstanceOf(SignedOutError);
    await expect(api.listPhotos(chosenUnder)).rejects.toBeInstanceOf(SignedOutError);
    expect(seen).toEqual([]);
  });

  test("photo changes name the account they were made in, and a refusal from another account explains itself", async () => {
    const { source } = session();
    const seen: { url: string; madeIn: string | null }[] = [];
    const api = createApi("https://fitness.example", source, async (url, init) => {
      seen.push({ url, madeIn: new Headers(init?.headers).get(madeInHeader) });
      return Response.json({ error: photoOtherAccountMessage, code: "other_account" }, { status: 409 });
    });
    const id = crypto.randomUUID();
    const upload = api.uploadPhoto({ id, name: "Rack", type: "image/png", base64: "" }, "user_a", 1);
    await expect(upload).rejects.toMatchObject({
      status: 409,
      code: "other_account",
      message: photoOtherAccountMessage,
    });
    await expect(api.deletePhoto(id, "user_a", 1)).rejects.toBeInstanceOf(ApiError);
    expect(seen).toEqual([
      { url: "https://fitness.example/api/app/photos", madeIn: "user_a" },
      { url: `https://fitness.example/api/app/photos/${id}`, madeIn: "user_a" },
    ]);
  });

  test("a photo is loaded and cached under its account, so another account's photo with the same ID never shows", async () => {
    const { source } = session();
    const api = createApi("https://fitness.example", source, async () => Response.json({}));
    const id = crypto.randomUUID();
    const a = await api.photoSource(id, "user_a");
    const b = await api.photoSource(id, "user_b");
    // The image loader shares a download in progress by URL, so each
    // account's photo needs its own URL as well as its own cache key.
    expect(a.uri).toBe(`https://fitness.example/api/app/photos/${id}?owner=user_a`);
    expect(b.uri).toBe(`https://fitness.example/api/app/photos/${id}?owner=user_b`);
    expect(a.cacheKey).not.toBe(b.cacheKey);
    expect(a.cacheKey).toBe(`fitness-photo:user_a:${id}`);
  });

  test("run details load by run, and a run with none stored gives null", async () => {
    const { source } = session();
    const runId = "00000000-0000-4000-8000-000000000001";
    const stored = {
      runId,
      version: 7,
      start: "2026-11-17T20:00:00.000Z",
      details: { movingSeconds: 1500, elapsedSeconds: 1520, splits: [], series: [] },
    };
    const paths: string[] = [];
    const api = createApi("https://fitness.example", source, async (url) => {
      paths.push(new URL(String(url)).pathname);
      return paths.length === 1
        ? Response.json(stored)
        : Response.json({ error: "Run details not found.", code: "not_found" }, { status: 404 });
    });
    expect(await api.loadRunDetails(runId)).toEqual(stored);
    expect(await api.loadRunDetails(runId)).toBeNull();
    expect(paths).toEqual([`/api/app/run-details/${runId}`, `/api/app/run-details/${runId}`]);
  });

  test("a reply that arrives after the sign-in changed is not used or retried", async () => {
    const { source, state } = session();
    const seen: string[] = [];
    const api = createApi("https://fitness.example", source, async (_url, init) => {
      seen.push(new Headers(init?.headers).get("authorization") ?? "");
      // Another account signs in while this request is in flight.
      state.generation = 2;
      return Response.json({ error: "Sign in to Fitness again.", code: "unauthorized" }, { status: 401 });
    });
    await expect(
      api.saveRecord({ id: crypto.randomUUID(), revision: 0, operationId: crypto.randomUUID(), data: null }),
    ).rejects.toBeInstanceOf(SignedOutError);
    expect(seen).toEqual(["Bearer token-1-1"]);
  });

  test("a reply whose body arrives after the sign-in changed is not returned", async () => {
    const { source, state } = session();
    const api = createApi("https://fitness.example", source, async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          // The body finishes only after another account signed in.
          setTimeout(() => {
            state.generation = 2;
            controller.enqueue(new TextEncoder().encode(JSON.stringify({ owner: "user_a", records: [] })));
            controller.close();
          }, 5);
        },
      });
      return new Response(body, { headers: { "content-type": "application/json" } });
    });
    await expect(api.loadRecords()).rejects.toBeInstanceOf(SignedOutError);
  });

  test("a request Fitness doesn't answer by the deadline stops and fails as a connection error", async () => {
    const { source } = session();
    const stopped: boolean[] = [];
    // Like fetch, the request rejects once its signal aborts.
    const api = createApi(
      "https://fitness.example",
      source,
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            stopped.push(true);
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
      10,
    );
    const load = api.loadRecords();
    await expect(load).rejects.toBeInstanceOf(OfflineError);
    await expect(load).rejects.toThrow("byo.fitness didn't answer in time. Your changes stay on this iPhone.");
    expect(stopped).toEqual([true]);
  });

  test("sends an illustration report and reads whether it was new", async () => {
    const { source } = session();
    const sent: { url: string; body: unknown }[] = [];
    const api = createApi("https://fitness.example", source, async (url, init) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return Response.json({ status: sent.length === 1 ? "sent" : "updated" });
    });
    const report = { exercise: "squat", revision: "29e7c9a82d", reason: "body", note: "" } as const;
    expect(await api.reportIllustration(report)).toEqual({ status: "sent" });
    expect(await api.reportIllustration(report)).toEqual({ status: "updated" });
    expect(sent[0]).toEqual({ url: "https://fitness.example/api/app/illustration-reports", body: report });
  });

  test("a refused illustration report shows Fitness's message", async () => {
    const { source } = session();
    const api = createApi("https://fitness.example", source, async () =>
      Response.json({ error: reportCopy.unknownRevision, code: "invalid_request" }, { status: 422 }),
    );
    const error = await api
      .reportIllustration({ exercise: "squat", revision: "0000000000", reason: "body" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(reportFailure(error)).toBe(reportCopy.unknownRevision);
    expect(reportFailure(new OfflineError())).toBe(reportCopy.offline);
    expect(reportFailure(new Error("socket hang up"))).toBe(reportCopy.failed);
  });

  test("a report waiting behind another is never sent after the sign-in changes", async () => {
    const { source, state } = session();
    const sent: string[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const api = createApi("https://fitness.example", source, async (_url, init) => {
      sent.push(String(JSON.parse(String(init?.body)).note));
      if (sent.length === 1) await held;
      return Response.json({ status: "sent" });
    });
    const send = reportQueue();
    const squat = { exercise: "squat", revision: "29e7c9a82d", reason: "other" } as const;
    // Account A sends twice; the second waits behind the first.
    const generation = source.generation();
    const first = send(squat, () => api.reportIllustration({ ...squat, note: "first" }, generation));
    const second = send(squat, () => api.reportIllustration({ ...squat, note: "second" }, generation));
    while (!sent.length) await new Promise((resolve) => setTimeout(resolve, 1));
    // Account B signs in before the first reply arrives.
    state.generation = 2;
    release();
    const errors = await Promise.all([first, second].map((report) => report.catch((e: unknown) => e)));
    expect(sent).toEqual(["first"]);
    expect(errors[0]).toBeInstanceOf(SignedOutError);
    expect(reportFailure(errors[0])).toBe(reportCopy.signInChanged);
    expect(reportFailure(errors[1])).toBe(reportCopy.signInChanged);
  });

  test("loadRecords reuses the cached payload on 304 Not Modified and clears it on save", async () => {
    const { source } = session();
    const seenIfNoneMatch: (string | null)[] = [];
    const api = createApi("https://fitness.example", source, async (_url, init) => {
      if (init?.method === "POST") {
        return Response.json({ status: "saved", record: null, contract: 5 });
      }
      const headers = new Headers(init?.headers);
      const etag = headers.get("if-none-match");
      seenIfNoneMatch.push(etag);
      if (etag === '"5:abc"') return new Response(null, { status: 304, headers: { ETag: '"5:abc"' } });
      return Response.json({ owner: "user_1", records: [], contract: 5 }, { headers: { ETag: '"5:abc"' } });
    });
    const first = await api.loadRecords();
    const second = await api.loadRecords();
    expect(second).toBe(first);
    expect(seenIfNoneMatch).toEqual([null, '"5:abc"']);
    await api.saveRecord({
      operationId: "11111111-1111-4111-8111-111111111111",
      id: "22222222-2222-4222-8222-222222222222",
      revision: 0,
      data: null,
    });
    await api.loadRecords();
    expect(seenIfNoneMatch).toEqual([null, '"5:abc"', null]);
  });
});
