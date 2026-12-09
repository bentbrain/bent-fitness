import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// History runs in a browser; happy-dom supplies the document, storage and
// media queries. Tab follows document order, which these checks read.
const browser = new Window({
  url: "https://fitness.bent.build/history",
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

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createMemoryHistory, createRootRoute, createRouter, RouterProvider } =
  await import("@tanstack/react-router");
const { defaultSettings } = await import("@bent/fitness-contracts/domain");
const { AccountContext } = await import("../src/components/account-context");
const { History } = await import("../src/components/history");
const { useSync } = await import("../src/sync");
const { syntheticSessions } = await import("./history-sessions");

const owner = "user_history_order";
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const transport: Parameters<typeof useSync>[1] = {
  load: async () => ({
    owner,
    records: syntheticSessions(6),
    contract: 14,
  }),
  save: async () => ({ status: "saved", first: true, record: null }),
};
const settings = defaultSettings("2026-01-01", "UTC");
const setInputPending = () => {};

function Account() {
  const sync = useSync(owner, transport);
  return createElement(
    AccountContext.Provider,
    {
      value: {
        sync,
        settings,
        date: "2026-03-25",
        today: "2026-03-25",
        owner,
        setInputPending,
      },
    },
    sync.records.length ? createElement(History) : null,
  );
}

/** The elements Tab reaches, in the order it reaches them. */
function tabOrder() {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]",
    ),
  ].filter((element) => element.tabIndex >= 0);
}

test("from 1024px, Tab goes from the selected session into its detail, then to the next session", async () => {
  localStorage.clear();
  expect(matchMedia("(min-width: 1024px)").matches).toBe(true);
  const router = createRouter({
    routeTree: createRootRoute({ component: Account }),
    history: createMemoryHistory({ initialEntries: ["/history"] }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
    await settle();
  });
  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      "[data-slot=history-entry] > button",
    ),
  ];
  expect(rows()).toHaveLength(6);
  // The empty notice is visually hidden rather than removed, so screen
  // readers read the text it gets.
  const status = document.querySelector("[data-slot=page] > [role=status]");
  expect(status?.textContent).toBe("");
  expect(status?.classList.contains("empty:sr-only")).toBe(true);

  /** Checks the order around the selected row, and returns that row. */
  function expectDetailAfter(index: number) {
    const row = rows()[index];
    if (!row) throw new Error(`Missing row ${index}`);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const detail = document.querySelector("[data-slot=history-detail]");
    if (!detail) throw new Error("Missing detail");
    // The detail sits in the selected row's list item, right after the row.
    expect(row.parentElement?.contains(detail)).toBe(true);
    const order = tabOrder();
    const at = order.indexOf(row);
    const actions = order.filter((element) => detail.contains(element));
    expect(actions.length).toBeGreaterThan(0);
    // Tab: the row, then every action in the detail, then the next row.
    expect(order.slice(at + 1, at + 1 + actions.length)).toEqual(actions);
    const next = rows()[index + 1];
    if (next) expect(order[at + 1 + actions.length]).toBe(next);
    return row;
  }

  // Wide screens open the newest session.
  expectDetailAfter(0);
  // Choosing another session keeps focus on its row, and its detail
  // follows it.
  const third = rows()[2];
  if (!third) throw new Error("Missing row 2");
  third.focus();
  await act(async () => {
    third.click();
    await settle();
  });
  expect(expectDetailAfter(2)).toBe(third);
  expect(document.activeElement).toBe(third);
  expect(document.querySelectorAll("[data-slot=history-detail]")).toHaveLength(
    1,
  );
  await act(async () => root.unmount());
  container.remove();
});

test("History's notice region is on the page, empty, before a notice it opens with arrives", async () => {
  localStorage.clear();
  // Each time the status region joins the page, the words it has then.
  const joined: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        const region = node.matches("[data-slot=page] > [role=status]")
          ? node
          : node.querySelector("[data-slot=page] > [role=status]");
        if (region) joined.push(region.textContent ?? "");
      }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const status = () =>
    document.querySelector("[data-slot=page] > [role=status]")?.textContent;
  // Finishing a workout opens History with its id in the location state.
  const history = createMemoryHistory({ initialEntries: ["/history"] });
  history.replace("/history", {
    fitnessCompletedWorkout: "00000000-0000-4000-8000-000000000000",
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: Account }),
    history,
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
    await settle();
  });
  expect(joined).toEqual([""]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
  expect(status()).toBe("Workout completed");

  // Saving a correction brings the list and the region back together.
  const correct = document.querySelector<HTMLElement>(
    '[aria-label^="Correct Strength A on Fri 20 Mar 2026"]',
  );
  if (!correct) throw new Error("Missing Correct workout");
  await act(async () => {
    correct.click();
    await settle();
  });
  expect(status()).toBeUndefined();
  const reason = [...document.querySelectorAll("input")].find((input) =>
    input.labels?.[0]?.textContent?.includes("Reason for correction"),
  );
  if (!reason) throw new Error("Missing the reason field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(reason, "Entered the wrong weight");
    reason.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  });
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Save correction",
  );
  if (!save) throw new Error("Missing Save correction");
  await act(async () => {
    save.click();
    await settle();
  });
  expect(joined).toEqual(["", ""]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
  expect(status()).toBe(
    "Saved corrected results for Strength A on Fri 20 Mar 2026.",
  );
  observer.disconnect();
  await act(async () => root.unmount());
  container.remove();
});
