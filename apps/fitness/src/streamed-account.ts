import type { readOwnRecordsWithVersion } from "./server/own-records";

/**
 * The account's records as the server read them, with their version: see
 * readOwnRecordsWithVersion.
 */
export type StreamedRecords = Awaited<
  ReturnType<typeof readOwnRecordsWithVersion>
>;

/**
 * What the server sends with a signed-in page it renders: the Clerk session
 * it rendered for, that session's account, and the account's records, which
 * follow later in the page's stream. The records are null when the server
 * couldn't read them in time, and the browser then reads them itself. Only
 * the session's ID travels with them, never a session token.
 */
export type StreamedAccount = {
  session: string;
  owner: string;
  records?: Promise<StreamedRecords | null>;
};

/**
 * Starts the stream for a page the server renders for `session` of
 * `owner`, without waiting for the records. A read that fails, or takes
 * longer than `deadlineMs`, sends null, so the page's stream ends and the
 * browser reads the records itself.
 */
export function streamAccount(
  session: string,
  owner: string,
  read: () => Promise<StreamedRecords | null>,
  deadlineMs: number,
): StreamedAccount {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
  });
  const records = Promise.race([read().catch(() => null), late]).finally(() =>
    clearTimeout(timer),
  );
  return { session, owner, records };
}

/**
 * A view's records from the page's stream, which its first load uses
 * once.
 */
export class OpeningRecords {
  /** Resolves once the records have arrived, as `<Await>` waits for. */
  readonly arrived: Promise<StreamedRecords | null>;
  /** Whether they had arrived when the view opened. */
  readonly ready: boolean;
  #hasArrived: boolean;
  readonly #session: string;
  readonly #owner: string;
  #records: Promise<StreamedRecords | null> | null;
  constructor(
    records: Promise<StreamedRecords | null>,
    ready: boolean,
    session: string,
    owner: string,
  ) {
    this.arrived = records;
    this.ready = ready;
    this.#hasArrived = ready;
    void records.then(() => {
      this.#hasArrived = true;
    });
    this.#records = records;
    this.#session = session;
    this.#owner = owner;
  }
  /** Whether the records have arrived. */
  get hasArrived() {
    return this.#hasArrived;
  }
  /** Whether Clerk reports `session` of `owner`, which they were read for. */
  readFor(session: string | null, owner: string | null) {
    return session === this.#session && owner === this.#owner;
  }
  /**
   * The records the first time it's called, while Clerk still reports
   * `session` of `owner`, the session they were read for. Null after the
   * first call, or once Clerk has moved to another session, without
   * waiting for records still on their way.
   */
  async take(session: string | null, owner: string | null) {
    const records = this.#records;
    this.#records = null;
    if (!records || !this.readFor(session, owner)) return null;
    return (await records) ?? null;
  }
}

/**
 * Holds the records a page's server streamed until Clerk in the browser
 * reports who is signed in. They open the account's view only for the
 * session the server read them for, and only once. The first session Clerk
 * reports settles it: the page then drops its copy, and a view that opens
 * later reads the records itself, as a page without a stream does.
 */
export class AccountStream {
  #streamed: StreamedAccount | null;
  #records: Promise<StreamedRecords | null> | null;
  #arrived = false;
  constructor(streamed: StreamedAccount | null | undefined) {
    this.#streamed = streamed ?? null;
    // A stream cut short leaves the records to the browser.
    this.#records = streamed?.records?.catch(() => null) ?? null;
    void this.#records?.then(() => {
      this.#arrived = true;
    });
  }
  /**
   * The records for a view of `owner` that opens while Clerk reports
   * `session`, or null when they were read for another session or the
   * page has dropped them. `session` is null until Clerk has loaded.
   */
  claim(owner: string, session: string | null) {
    const streamed = this.#streamed;
    if (
      !streamed ||
      !this.#records ||
      session === null ||
      session !== streamed.session ||
      owner !== streamed.owner
    )
      return null;
    return new OpeningRecords(
      this.#records,
      this.#arrived,
      streamed.session,
      streamed.owner,
    );
  }
  /** Drops the streamed records, including the router's copy. */
  discard() {
    if (this.#streamed) Reflect.deleteProperty(this.#streamed, "records");
    this.#streamed = null;
    this.#records = null;
  }
}

/**
 * Whether Clerk moved from one session to a new one, so an open view reads
 * its account's records again. `""` means nobody is signed in, and null
 * that Clerk hasn't loaded yet.
 */
export function sessionRenewed(previous: string | null, next: string | null) {
  return Boolean(previous && next && previous !== next);
}
