import { describe, expect, test } from "bun:test";
import { madeInHeader, photoOtherAccountMessage } from "@bent/fitness-contracts";
import type { PhotoUpload } from "@bent/fitness-contracts";
import { reportCopy, reportQueue } from "@bent/fitness-contracts/reports";
import { ApiError, SignedOutError, createApi, firstLoad } from "../src/data/api";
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
});

describe("an account's first load", () => {
  /** A clock that moves by each wait, and the waits it saw. */
  function clock() {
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
  }
  const unavailable = () =>
    Response.json(
      { error: "Account services are unavailable. Try again shortly.", code: "auth_unavailable" },
      { status: 503 },
    );
  /** The app API, answering unavailable `refusals` times before the records. */
  function answering(refusals: number) {
    const { source } = session();
    let sent = 0;
    const api = createApi("https://fitness.example", source, async () => {
      sent++;
      return sent <= refusals ? unavailable() : Response.json({ owner: "user_a", records: [] });
    });
    return { api, sent: () => sent };
  }

  test("runs again while account services are unavailable for a moment", async () => {
    const { api, sent } = answering(3);
    const timing = clock();
    expect((await firstLoad(() => api.loadRecords(), timing)).owner).toBe("user_a");
    expect(sent()).toBe(4);
    expect(timing.waits).toEqual([1000, 2000, 4000]);
  });

  test("shows the answer once the next run would start more than 20 seconds after the first", async () => {
    const { api, sent } = answering(100);
    const timing = clock();
    const error = await firstLoad(() => api.loadRecords(), timing).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("auth_unavailable");
    expect((error as ApiError).message).toBe("Account services are unavailable. Try again shortly.");
    expect(sent()).toBe(5);
    expect(timing.waits).toEqual([1000, 2000, 4000, 8000]);
  });

  test("runs nothing more when a wait ends more than 20 seconds after the first run", async () => {
    const { api, sent } = answering(100);
    let time = 0;
    await expect(
      firstLoad(() => api.loadRecords(), {
        now: () => time,
        // The app was in the background while it waited.
        pause: async (ms) => {
          time += ms + 19_500;
        },
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(sent()).toBe(1);
  });

  test("stops once the load is no longer wanted, and for any other answer", async () => {
    const stopping = answering(100);
    let open = true;
    await expect(
      firstLoad(() => stopping.api.loadRecords(), {
        now: () => 0,
        pause: async () => {
          open = false;
        },
        stopped: () => !open,
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(stopping.sent()).toBe(1);

    const { source } = session();
    let sent = 0;
    const refusing = createApi("https://fitness.example", source, async () => {
      sent++;
      return Response.json({ error: "Check your account access.", code: "not_invited" }, { status: 403 });
    });
    await expect(firstLoad(() => refusing.loadRecords(), clock())).rejects.toThrow("Check your account access.");
    expect(sent).toBe(1);
  });

  test("stops when the sign-in changes while it waits", async () => {
    const { source, state } = session();
    let sent = 0;
    const api = createApi("https://fitness.example", source, async () => {
      sent++;
      return unavailable();
    });
    const generation = source.generation();
    await expect(
      firstLoad(() => api.loadRecords(generation), {
        now: () => 0,
        pause: async () => {
          state.generation = 2;
        },
      }),
    ).rejects.toBeInstanceOf(SignedOutError);
    expect(sent).toBe(1);
  });
});
