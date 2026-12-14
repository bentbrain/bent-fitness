import {
  ApiError as ApiErrorBody,
  AppRecords,
  HealthPageResult,
  type HealthPage,
  PhotoList,
  appContract,
  appContractHeader,
  madeInHeader,
  photoOwnerParam,
} from "@bent/fitness-contracts";
import type { PhotoSummary, PhotoUpload } from "@bent/fitness-contracts";
import { resultSchema } from "@bent/fitness-contracts/domain";
import type { Mutation, SaveResult } from "@bent/fitness-contracts/domain";
import { IllustrationReportReply } from "@bent/fitness-contracts/reports";
import { storedRunDetailsSchema } from "@bent/fitness-contracts/run-details";
import type { StoredRunDetails } from "@bent/fitness-contracts/run-details";
import type { IllustrationReport } from "@bent/fitness-contracts/reports";
import { OfflineError } from "./sync-engine";

/** A reply from Fitness that was not a success. `message` is safe to show. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

export type TokenSource = {
  token(options?: { fresh?: boolean; generation?: number }): Promise<string>;
  invalidate(token: string): void;
  /** Changes at each sign-in and sign-out. */
  generation(): number;
};

/** Thrown for a reply that arrived after the sign-in it was sent for ended. */
export class SignedOutError extends Error {
  constructor() {
    super("Your byo.fitness sign-in changed. Sign in again to continue.");
  }
}

/** How long a request may take, reply included, before it fails as a connection error. */
const requestDeadlineMs = 30_000;

/**
 * The Fitness app API under `/api/app`. Each request sends the account's
 * access token. A `401` refreshes the token once and tries again. A request
 * belongs to the sign-in it started under: it never retries with, or
 * returns a reply to, a later sign-in. A request still running after
 * `deadlineMs` stops and fails as a connection error.
 */
export function createApi(
  origin: string,
  session: TokenSource,
  request: (url: string, init?: RequestInit) => Promise<Response> = fetch,
  deadlineMs = requestDeadlineMs,
) {
  async function send(
    path: string,
    init: RequestInit = {},
    generation = session.generation(),
    retried = false,
  ): Promise<Response> {
    // A request queued under an earlier sign-in is never sent.
    if (generation !== session.generation()) throw new SignedOutError();
    const token = await session.token({ generation });
    if (generation !== session.generation()) throw new SignedOutError();
    let response: Response;
    try {
      response = await request(origin + path, {
        ...init,
        headers: {
          Accept: "application/json",
          ...init.headers,
          [appContractHeader]: String(appContract),
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      if (generation !== session.generation()) throw new SignedOutError();
      throw new OfflineError();
    }
    if (generation !== session.generation()) throw new SignedOutError();
    if (response.status === 401 && !retried) {
      session.invalidate(token);
      return send(path, init, generation, true);
    }
    if (response.status === 304) return response;
    if (!response.ok) {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (generation !== session.generation()) throw new SignedOutError();
      const parsed = ApiErrorBody.safeParse(body);
      throw new ApiError(
        response.status,
        parsed.success ? (parsed.data.code ?? null) : null,
        parsed.success ? parsed.data.error : `byo.fitness replied ${response.status}. Try again shortly.`,
      );
    }
    return response;
  }
  /**
   * Sends a request and reads its reply with `parse`. The sign-in is checked
   * again once the body is read, so a reply for an earlier sign-in is never
   * returned to a later one.
   */
  async function read<T>(
    path: string,
    init: RequestInit,
    parse: (response: Response) => Promise<T>,
    generation = session.generation(),
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    try {
      const value = await parse(await send(path, { ...init, signal: controller.signal }, generation));
      if (generation !== session.generation()) throw new SignedOutError();
      return value;
    } catch (error) {
      if (!controller.signal.aborted) throw error;
      if (generation !== session.generation()) throw new SignedOutError();
      throw new OfflineError("byo.fitness didn't answer in time. Your changes stay on this iPhone.");
    } finally {
      clearTimeout(timer);
    }
  }
  const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

  let cachedRecords: {
    generation: number;
    etag: string;
    value: ReturnType<typeof AppRecords.parse>;
  } | null = null;
  const cachedRunDetails = new Map<string, { generation: number; etag: string; value: StoredRunDetails }>();

  return {
    /** The account's records. With `generation`, only under that sign-in. */
    async loadRecords(generation?: number) {
      const gen = generation ?? session.generation();
      const cached = cachedRecords?.generation === gen ? cachedRecords : null;
      return read(
        "/api/app/records",
        cached ? { headers: { "If-None-Match": cached.etag } } : {},
        async (response) => {
          if (response.status === 304 && cached) return cached.value;
          const value = AppRecords.parse(await response.json());
          const etag = response.headers.get("etag");
          if (etag) cachedRecords = { generation: gen, etag, value };
          else if (cachedRecords?.generation === gen) cachedRecords = null;
          return value;
        },
        gen,
      );
    },
    async healthSnapshot(generation: number) {
      return read(
        "/api/app/records?health",
        {},
        async (response) => AppRecords.parse(await response.json()),
        generation,
      );
    },
    async healthPage(page: HealthPage, generation: number) {
      return read(
        "/api/app/records?health",
        json(page),
        async (response) => HealthPageResult.parse(await response.json()),
        generation,
      );
    },
    /** Saves a change. With `generation`, only under that sign-in. */
    async saveRecord(mutation: Mutation, generation?: number): Promise<SaveResult> {
      cachedRecords = null;
      return read(
        "/api/app/records",
        json(mutation),
        async (response) => resultSchema.parse(await response.json()),
        generation,
      );
    },
    /** One run's details from Apple Health, or null when Fitness stores none. */
    async loadRunDetails(runId: string): Promise<StoredRunDetails | null> {
      const gen = session.generation();
      const existing = cachedRunDetails.get(runId);
      const cached = existing?.generation === gen ? existing : null;
      try {
        return await read(
          `/api/app/run-details/${encodeURIComponent(runId)}`,
          cached ? { headers: { "If-None-Match": cached.etag } } : {},
          async (response) => {
            if (response.status === 304 && cached) return cached.value;
            const value = storedRunDetailsSchema.parse(await response.json());
            const etag = response.headers.get("etag");
            if (etag) {
              if (cachedRunDetails.size >= 20) {
                const oldest = cachedRunDetails.keys().next().value;
                if (oldest !== undefined) cachedRunDetails.delete(oldest);
              }
              cachedRunDetails.set(runId, { generation: gen, etag, value });
            }
            return value;
          },
          gen,
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          cachedRunDetails.delete(runId);
          return null;
        }
        throw error;
      }
    },
    /** The account's photos. With `generation`, only under that sign-in. */
    async listPhotos(generation?: number): Promise<PhotoSummary[]> {
      return read("/api/app/photos", {}, async (response) => PhotoList.parse(await response.json()).photos, generation);
    },
    /**
     * Saves a photo for `owner`, the account it was chosen in, and only
     * under the sign-in `generation` it was chosen under.
     */
    async uploadPhoto(photo: PhotoUpload, owner: string, generation: number) {
      await read("/api/app/photos", json(photo, { [madeInHeader]: owner }), async () => undefined, generation);
    },
    /**
     * Removes a photo for `owner`, the account it was removed in, and only
     * under the sign-in `generation` it was removed under.
     */
    async deletePhoto(id: string, owner: string, generation: number) {
      await read(
        `/api/app/photos/${encodeURIComponent(id)}`,
        { method: "DELETE", headers: { [madeInHeader]: owner } },
        async () => undefined,
        generation,
      );
    },
    /**
     * The photo's URL, the headers that authorize loading it, and the key
     * the image cache keeps it under. Photo IDs are unique only within an
     * account, so the URL and the key name `owner` too. Fitness refuses the
     * read when another account signs the request, and a download or cached
     * image for one account never shows in another.
     */
    async photoSource(id: string, owner: string) {
      return {
        uri: `${origin}/api/app/photos/${encodeURIComponent(id)}?${new URLSearchParams({ [photoOwnerParam]: owner })}`,
        cacheKey: `fitness-photo:${owner}:${id}`,
        headers: {
          [appContractHeader]: String(appContract),
          Authorization: `Bearer ${await session.token({ generation: session.generation() })}`,
        },
      };
    },
    /**
     * Reports that an exercise illustration looks wrong. `updated` means the
     * account had already reported that sheet. With `generation`, only under
     * that sign-in.
     */
    async reportIllustration(report: IllustrationReport, generation?: number): Promise<IllustrationReportReply> {
      return read(
        "/api/app/illustration-reports",
        json(report),
        async (response) => IllustrationReportReply.parse(await response.json()),
        generation,
      );
    },
    /** The account export as text. */
    async exportAccount() {
      return read("/api/app/export", {}, (response) => response.text());
    },
  };
}

export type Api = ReturnType<typeof createApi>;
