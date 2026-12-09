import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// Food and Bodyweight run in a browser; happy-dom supplies the document,
// storage and media queries.
const browser = new Window({
  url: "https://fitness.bent.build/food",
  width: 1280,
  height: 900,
});
// Browser globals Bun lacks come from happy-dom, and these replace Bun's own.
const replaced = [
  "window",
  "document",
  "localStorage",
  "Storage",
  "navigator",
  "location",
  "Event",
  "EventTarget",
  "StorageEvent",
  // Saving reads the form with FormData, which only happy-dom's can read.
  "FormData",
] as const;
const added = Object.getOwnPropertyNames(browser).filter(
  (name) => !(name in globalThis),
);
const previous = Object.fromEntries(
  replaced.map((name) => [name, Reflect.get(globalThis, name)]),
);
for (const name of [...replaced, ...added]) {
  const value: unknown = Reflect.get(browser, name);
  Reflect.set(
    globalThis,
    name,
    typeof value === "function" && !/^[A-Z]/.test(name)
      ? value.bind(browser)
      : value,
  );
}
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(async () => {
  for (const name of replaced) Reflect.set(globalThis, name, previous[name]);
  for (const name of added) Reflect.deleteProperty(globalThis, name);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await browser.happyDOM.close();
});

const { act, createElement, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} = await import("@tanstack/react-router");
const { defaultSettings } = await import("@bent/fitness-contracts/domain");
const { AccountContext } = await import("../src/components/account-context");
const { BodyScreen, FoodScreen } = await import("../src/components/app");
const { useSync } = await import("../src/sync");

import type { RecordEntry } from "@bent/fitness-contracts/domain";

const owner = "user_date_change_drafts";
const before = "2026-03-25";
const after = "2026-03-26";
const settings = defaultSettings("2026-01-01", "UTC");
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const setInputPending = () => {};
/** Moves the account's today, as a timezone saved on another device does. */
let moveToday: (today: string) => void = () => {};

/** Synthetic records: one meal on the first day. */
function syntheticRecords(): RecordEntry[] {
  return [
    {
      id: "00000000-0000-4000-8000-00000000c001",
      revision: 1,
      updatedAt: `${before}T09:00:00.000Z`,
      data: {
        kind: "meal",
        date: before,
        name: "Synthetic toast",
        calories: 250,
        protein: 9,
      },
    },
  ];
}

/** Opens `path` in a signed-in account whose today starts on `before`. */
async function render(path: string) {
  localStorage.clear();
  const transport: Parameters<typeof useSync>[1] = {
    load: async () => ({ owner, records: syntheticRecords(), contract: 14 }),
    save: async () => ({ status: "saved", first: true, record: null }),
  };
  const root = createRootRoute();
  function Account() {
    const sync = useSync(owner, transport);
    const [today, setToday] = useState(before);
    moveToday = setToday;
    const { date: chosen } = app.useSearch();
    return createElement(
      AccountContext.Provider,
      {
        value: {
          sync,
          settings,
          date: chosen ?? today,
          today,
          owner,
          setInputPending,
        },
      },
      sync.records.length ? createElement(Outlet) : null,
    );
  }
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    validateSearch: (search: Record<string, unknown>): { date?: string } => ({
      date: typeof search.date === "string" ? search.date : undefined,
    }),
    component: Account,
  });
  const router = createRouter({
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "food",
          component: FoodScreen,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "body",
          component: BodyScreen,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  const reactRoot = createRoot(container);
  await act(async () => {
    reactRoot.render(createElement(RouterProvider, { router }));
    await settle();
  });
  return {
    router,
    close: async () => {
      await act(async () => reactRoot.unmount());
      container.remove();
    },
  };
}

/** The form field named `name`. */
function field(name: string) {
  const input = document.querySelector(`form input[name=${name}]`);
  if (!(input instanceof HTMLInputElement))
    throw new Error(`Missing the ${name} field`);
  return input;
}

/** Types `value` into `input` as a person does, so React sees the change. */
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Saves the weigh-in form. happy-dom's step check refuses weights such as
 * 80.5 that browsers accept, so this sends the submit event itself.
 */
function submit() {
  const form = document.querySelector("form");
  if (!form) throw new Error("Missing the form");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

async function change(work: () => unknown) {
  await act(async () => {
    await work();
    await settle();
  });
}

test("a meal being typed stays when today moves, and a chosen date opens a fresh form", async () => {
  const { router, close } = await render("/food");
  try {
    const name = field("name");
    name.value = "Synthetic porridge";
    await change(() => moveToday(after));
    expect(field("name")).toBe(name);
    expect(name.value).toBe("Synthetic porridge");
    await change(() =>
      router.navigate({ to: "/food", search: { date: before } }),
    );
    expect(field("name").value).toBe("");
  } finally {
    await close();
  }
});

test("a weigh-in being typed stays when today moves, with the form's date on the new today", async () => {
  const { router, close } = await render("/body");
  try {
    const weight = field("weight");
    weight.value = "80.5";
    expect(field("date").value).toBe(before);
    await change(() => moveToday(after));
    expect(field("weight")).toBe(weight);
    expect(weight.value).toBe("80.5");
    expect(field("date").value).toBe(after);
    await change(() =>
      router.navigate({ to: "/body", search: { date: before } }),
    );
    expect(field("weight").value).toBe("");
    expect(field("date").value).toBe(before);
  } finally {
    await close();
  }
});

test("a date the person enters stays when today moves, and the form follows the page again after a save", async () => {
  const { close } = await render("/body");
  try {
    await change(() => moveToday(after));
    expect(field("date").value).toBe(after);
    // The entered date stays, even while it matches today.
    await change(() => type(field("date"), before));
    await change(() => moveToday(before));
    await change(() => moveToday(after));
    expect(field("date").value).toBe(before);
    await change(() => type(field("weight"), "80.5"));
    await change(() => submit());
    expect(field("weight").value).toBe("");
    expect(field("date").value).toBe(after);
    await change(() => type(field("weight"), "81"));
    await change(() => moveToday("2026-03-27"));
    expect(field("weight").value).toBe("81");
    expect(field("date").value).toBe("2026-03-27");
    // The same date entered again right after a save stays too.
    await change(() => type(field("date"), before));
    await change(() => submit());
    expect(field("date").value).toBe("2026-03-27");
    await change(() => type(field("date"), before));
    await change(() => type(field("weight"), "80"));
    await change(() => moveToday("2026-03-28"));
    expect(field("date").value).toBe(before);
  } finally {
    await close();
  }
});
