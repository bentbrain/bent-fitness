import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// useSync runs in a browser; happy-dom supplies storage, events and a document.
const browser = new Window({ url: "https://fitness.bent.build/" });
const names = [
  "window",
  "document",
  "localStorage",
  "Storage",
  "navigator",
  "StorageEvent",
  "Event",
  "HTMLElement",
] as const;
const previous = Object.fromEntries(
  names.map((name) => [name, Reflect.get(globalThis, name)]),
);
for (const name of names)
  Reflect.set(globalThis, name, Reflect.get(browser, name));
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(async () => {
  for (const name of names) Reflect.set(globalThis, name, previous[name]);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await browser.happyDOM.close();
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useSync } = await import("../src/sync");
const { pendingPrefix } = await import("../src/storage-keys");

type Transport = Parameters<typeof useSync>[1];
const owner = "user_sync_drafts";
const prefix = pendingPrefix(owner, 2);
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
/**
 * Sends a storage event for `key`, as another tab's change does. A null key
 * means another tab cleared storage.
 */
const sendStorageEvent = (key: string | null) =>
  browser.dispatchEvent(
    new browser.StorageEvent("storage", { key: key ?? undefined }),
  );

test("uploads resume once another tab removes an unreadable draft", async () => {
  localStorage.clear();
  const operationId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const meal = {
    kind: "meal",
    date: "2026-12-01",
    name: "Kept snack",
    calories: 100,
    protein: 5,
  };
  localStorage.setItem(
    prefix + operationId,
    JSON.stringify({
      request: { operationId, id, revision: 0, data: meal },
      at: 1,
    }),
  );
  const unreadable = prefix + crypto.randomUUID();
  localStorage.setItem(unreadable, "{not json");

  const saves: string[] = [];
  const transport: Transport = {
    load: async () => ({ owner, records: [], contract: 8 }),
    save: async (request) => {
      saves.push(request.id);
      return {
        status: "saved",
        first: true,
        record: request.data
          ? {
              id: request.id,
              revision: request.revision + 1,
              data: request.data,
              updatedAt: new Date().toISOString(),
            }
          : null,
      };
    },
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  expect(sync?.error).toContain("A saved draft could not be read");
  expect(saves).toEqual([]);

  localStorage.removeItem(unreadable);
  await act(async () => {
    sendStorageEvent(unreadable);
    await settle();
  });
  expect(sync?.error).toBe("");
  expect(saves).toEqual([id]);
  await act(async () => root.unmount());
});

test("an open conflict shows again once another tab removes an unreadable draft", async () => {
  localStorage.clear();
  const operationId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const meal = {
    kind: "meal",
    date: "2026-12-01",
    name: "Changed snack",
    calories: 100,
    protein: 5,
  } as const;
  localStorage.setItem(
    prefix + operationId,
    JSON.stringify({
      request: { operationId, id, revision: 1, data: meal },
      at: 1,
    }),
  );
  const current = {
    id,
    revision: 2,
    data: { ...meal, calories: 150 },
    updatedAt: new Date().toISOString(),
  };
  const transport: Transport = {
    load: async () => ({ owner, records: [current], contract: 8 }),
    save: async () => ({ status: "conflict", current }),
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  const conflictMessage = sync?.error;
  expect(conflictMessage).toContain("changed on another device");

  const unreadable = prefix + crypto.randomUUID();
  localStorage.setItem(unreadable, "{not json");
  await act(async () => {
    sendStorageEvent(unreadable);
    await settle();
  });
  expect(sync?.error).toContain("A saved draft could not be read");

  localStorage.removeItem(unreadable);
  await act(async () => {
    sendStorageEvent(unreadable);
    await settle();
  });
  expect(sync?.error).toBe(conflictMessage);
  expect(sync?.conflict).not.toBeNull();
  await act(async () => root.unmount());
});

test("a first load that failed runs again once another tab removes an unreadable draft", async () => {
  localStorage.clear();
  let loads = 0;
  const transport: Transport = {
    load: async () => {
      loads += 1;
      if (loads === 1) throw new Error("Could not load your account.");
      return { owner, records: [], contract: 8 };
    },
    save: async () => {
      throw new Error("Nothing is queued.");
    },
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  expect(sync?.error).toBe("Could not load your account.");
  expect(sync?.ready).toBe(false);

  const unreadable = prefix + crypto.randomUUID();
  localStorage.setItem(unreadable, "{not json");
  await act(async () => {
    sendStorageEvent(unreadable);
    await settle();
  });
  expect(sync?.error).toContain("A saved draft could not be read");

  localStorage.removeItem(unreadable);
  await act(async () => {
    sendStorageEvent(unreadable);
    await settle();
  });
  expect(loads).toBeGreaterThanOrEqual(2);
  expect(sync?.ready).toBe(true);
  expect(sync?.error).toBe("");
  await act(async () => root.unmount());
});

test("the draft warning clears once another tab clears browser storage", async () => {
  localStorage.clear();
  localStorage.setItem(prefix + crypto.randomUUID(), "{not json");
  const transport: Transport = {
    load: async () => ({ owner, records: [], contract: 8 }),
    save: async () => {
      throw new Error("Nothing is queued.");
    },
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  expect(sync?.error).toContain("A saved draft could not be read");

  localStorage.clear();
  await act(async () => {
    sendStorageEvent(null);
    await settle();
  });
  expect(sync?.error).toBe("");
  await act(async () => root.unmount());
});

const storageEvent = (key: string | null) =>
  act(async () => {
    sendStorageEvent(key);
    await settle();
  });

test("a first load that failed runs again once another tab repairs a draft that was already unreadable", async () => {
  localStorage.clear();
  const unreadable = prefix + crypto.randomUUID();
  localStorage.setItem(unreadable, "{not json");
  let loads = 0;
  const transport: Transport = {
    load: async () => {
      loads += 1;
      if (loads === 1) throw new Error("Could not load your account.");
      return { owner, records: [], contract: 8 };
    },
    save: async () => {
      throw new Error("Nothing is queued.");
    },
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  expect(sync?.error).toBe("Could not load your account.");
  expect(sync?.ready).toBe(false);

  localStorage.removeItem(unreadable);
  await storageEvent(unreadable);
  expect(loads).toBe(2);
  expect(sync?.ready).toBe(true);
  expect(sync?.error).toBe("");
  await act(async () => root.unmount());
});

test("from records contract 16, saves keep a run's recorded time and the repeating week they replace", async () => {
  localStorage.clear();
  const { defaultSettings, settingsId } =
    await import("@bent/fitness-contracts/domain");
  const settings = defaultSettings("2026-01-05", "UTC");
  type Saved = Parameters<Transport["save"]>[0];
  const stored = new Map([
    [
      settingsId,
      {
        id: settingsId,
        revision: 1,
        data: settings as NonNullable<Saved["data"]>,
        updatedAt: "2026-01-05T08:00:00.000Z",
      },
    ],
  ]);
  const sent: Saved["data"][] = [];
  const transport: Transport = {
    load: async () => ({ owner, records: [...stored.values()], contract: 16 }),
    save: async (request) => {
      sent.push(request.data);
      const record = request.data
        ? {
            id: request.id,
            revision: request.revision + 1,
            data: request.data,
            updatedAt: new Date().toISOString(),
          }
        : null;
      if (record) stored.set(request.id, record);
      return { status: "saved", first: true, record, contract: 16 };
    },
  };
  let sync: ReturnType<typeof useSync> | undefined;
  function Probe() {
    sync = useSync(owner, transport);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  const run = {
    kind: "run" as const,
    date: "2026-01-06",
    minutes: 30,
    distanceKm: 5,
    notes: "",
  };
  const id = crypto.randomUUID();
  const before = Date.now();
  await act(async () => {
    sync?.put(run, id);
    await settle();
  });
  const first = sent.at(-1);
  if (first?.kind !== "run") throw new Error("Expected the run");
  expect(Date.parse(first.recordedAt ?? "")).toBeGreaterThanOrEqual(
    before - 1000,
  );
  await act(async () => {
    sync?.put({ ...run, notes: "Windy" }, id);
    await settle();
  });
  expect(sent.at(-1)).toEqual({
    ...run,
    notes: "Windy",
    recordedAt: first.recordedAt,
  });

  const thursdayRun = {
    ...settings,
    schedule: settings.schedule.map((day, i) => (i === 3 ? "run" : day)),
  };
  await act(async () => {
    sync?.put(thursdayRun, settingsId);
    await settle();
  });
  const saved = sent.at(-1);
  if (saved?.kind !== "settings") throw new Error("Expected settings");
  expect(saved.schedule).toEqual(thursdayRun.schedule);
  expect(saved.planChangedOn).toBe(new Date().toISOString().slice(0, 10));
  expect(saved.planHistory).toEqual([
    {
      until: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      schedule: settings.schedule,
    },
  ]);
  await act(async () => root.unmount());
});
