import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// Food, Exercises and the workout run in a browser; happy-dom supplies the
// document, storage and media queries. Tab follows document order, which
// these checks compare with the order the screens draw.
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
const { createWorkout, defaultSettings } =
  await import("@bent/fitness-contracts/domain");
const { AccountContext } = await import("../src/components/account-context");
const { ExercisesScreen } = await import("../src/components/exercises");
const { Nutrition } = await import("../src/components/nutrition");
const { WorkoutEditor } = await import("../src/components/workout");
const { useSync } = await import("../src/sync");

import type { RecordEntry } from "@bent/fitness-contracts/domain";
import type { ReactNode } from "react";

const owner = "user_reading_order";
const date = "2026-03-25";
const settings = defaultSettings("2026-01-01", "UTC");
const routine = settings.routines[0];
if (!routine) throw new Error("The default settings have no routine.");
const workoutId = "00000000-0000-4000-8000-00000000b000";
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const setInputPending = () => {};

/** Synthetic records: two saved meals, a meal today and a resting workout. */
function syntheticRecords(): RecordEntry[] {
  const updatedAt = `${date}T09:00:00.000Z`;
  const entry = (id: string, data: RecordEntry["data"]): RecordEntry => ({
    id: `00000000-0000-4000-8000-${id}`,
    revision: 1,
    updatedAt,
    data,
  });
  return [
    entry("00000000a001", {
      kind: "regular",
      name: "Synthetic oats",
      calories: 350,
      protein: 12,
    }),
    entry("00000000a002", {
      kind: "regular",
      name: "Synthetic rice bowl",
      calories: 600,
      protein: 30,
    }),
    entry("00000000a003", {
      kind: "meal",
      date,
      name: "Synthetic toast",
      calories: 250,
      protein: 9,
    }),
    {
      id: workoutId,
      revision: 1,
      updatedAt,
      data: {
        ...createWorkout(settings, routine, date, false, []),
        // A rest in progress shows the timer's −15 s, +15 s and Skip rest.
        restUntil: Date.now() + 10 * 60 * 1000,
      },
    },
  ];
}

/** Renders `screen` inside a signed-in account with the synthetic records. */
async function render(
  path: string,
  screen: (sync: ReturnType<typeof useSync>) => ReactNode,
) {
  localStorage.clear();
  const transport: Parameters<typeof useSync>[1] = {
    load: async () => ({ owner, records: syntheticRecords(), contract: 14 }),
    save: async () => ({ status: "saved", first: true, record: null }),
  };
  function Account() {
    const sync = useSync(owner, transport);
    return createElement(
      AccountContext.Provider,
      {
        value: { sync, settings, date, today: date, owner, setInputPending },
      },
      sync.records.length ? screen(sync) : null,
    );
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: Account }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
    await settle();
  });
  return async () => {
    await act(async () => root.unmount());
    container.remove();
  };
}

/** The elements Tab reaches, in the order it reaches them. */
function tabOrder() {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]",
    ),
  ].filter((element) => element.tabIndex >= 0);
}

/** The CSS `order` a Tailwind order class sets, such as `order-first`. */
function orderValue(name: string) {
  const value = /^order-(first|last|none|\d+)$/.exec(name)?.[1];
  if (value === undefined) return undefined;
  if (value === "first") return -9999;
  if (value === "last") return 9999;
  return value === "none" ? 0 : Number(value);
}

/**
 * The CSS `order` an element's Tailwind classes give it from 1024px, where
 * `lg:` classes win over unprefixed ones and `max-lg:` ones don't apply.
 */
function wideOrder(element: Element) {
  const classes = [...element.classList];
  const wide = classes.map((name) =>
    name.startsWith("lg:") ? orderValue(name.slice(3)) : undefined,
  );
  const base = classes.map(orderValue);
  return (
    wide.find((value) => value !== undefined) ??
    base.find((value) => value !== undefined) ??
    0
  );
}

/** `parent`'s children in the order a wide screen draws them. */
function drawnWide(parent: Element) {
  return [...parent.children]
    .map((child, index) => ({ child, index, order: wideOrder(child) }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ child }) => child);
}

test("Food draws Saved meals above Last 7 days at every width, as Tab reaches them", async () => {
  expect(matchMedia("(min-width: 1024px)").matches).toBe(true);
  const close = await render(`/food?date=${date}`, (sync) =>
    createElement(Nutrition, { sync, date, settings }),
  );
  const side = document.querySelector("[data-slot=food-side]");
  if (!side) throw new Error("Missing the side column");
  const sections = [...side.children];
  const headings = (list: Element[]) =>
    list.map((section) => section.querySelector("h2")?.textContent);
  // The page and the wide layout both put Saved meals first.
  expect(headings(sections)).toEqual(["Saved meals", "Last 7 days"]);
  expect(headings(drawnWide(side))).toEqual(headings(sections));
  // Tab reaches every saved meal before the week's days.
  const [saved, week] = sections;
  if (!saved || !week) throw new Error("Missing a side section");
  const order = tabOrder();
  const savedAt = order.filter((element) => saved.contains(element));
  const weekAt = order.filter((element) => week.contains(element));
  expect(savedAt.length).toBeGreaterThan(0);
  expect(weekAt.length).toBeGreaterThan(0);
  const lastSaved = savedAt.at(-1);
  const firstWeek = weekAt[0];
  if (!lastSaved || !firstWeek) throw new Error("Missing a control");
  expect(order.indexOf(lastSaved)).toBeLessThan(order.indexOf(firstWeek));
  // The empty notice is visually hidden rather than removed, so screen
  // readers read the text it gets.
  const status = document.querySelector(
    "[data-slot=food-form]",
  )?.previousElementSibling;
  expect(status?.getAttribute("role")).toBe("status");
  expect(status?.textContent).toBe("");
  expect(status?.classList.contains("empty:sr-only")).toBe(true);
  await close();
});

test("the workout's rest panel follows the exercises in the page, as it is drawn", async () => {
  const close = await render(`/workout?workoutId=${workoutId}`, (sync) => {
    const entry = sync.records.find((record) => record.id === workoutId);
    if (entry?.data.kind !== "workout") return null;
    return createElement(WorkoutEditor, {
      entry: { ...entry, data: entry.data },
      settings,
      sync,
      onFinish: () => {},
      onDiscard: () => {},
    });
  });
  const timing = document.querySelector("[data-slot=workout-timing]");
  const firstSet = document.querySelector("[data-slot=set]");
  if (!timing || !firstSet) throw new Error("Missing the workout");
  // The rest column, drawn beside the exercises from 1024px.
  const restColumn = timing.closest(".lg\\:col-start-2");
  const exerciseColumn = firstSet.closest(".lg\\:col-start-1");
  if (!restColumn || !exerciseColumn)
    throw new Error("Missing a workout column");
  expect(restColumn.classList.contains("lg:col-start-2")).toBe(true);
  expect(restColumn.parentElement).toBe(exerciseColumn.parentElement);
  // The rest controls come after every exercise control in the page.
  const order = tabOrder();
  const exercises = order.filter((element) => exerciseColumn.contains(element));
  const rest = order.filter((element) => restColumn.contains(element));
  const skip = document.querySelector<HTMLElement>("[aria-label='Skip rest']");
  if (!skip) throw new Error("Missing Skip rest");
  expect(rest).toContain(skip);
  expect(exercises.length).toBeGreaterThan(0);
  const lastExercise = exercises.at(-1);
  const firstRest = rest[0];
  if (!lastExercise || !firstRest) throw new Error("Missing a control");
  expect(order.indexOf(lastExercise)).toBeLessThan(order.indexOf(firstRest));
  // The rest timer's announcements still come from the panel.
  expect(timing.querySelector("[role=timer]")).not.toBeNull();
  expect(timing.querySelector("[role=status]")).not.toBeNull();
  await close();
});

test("from 1024px, Tab goes from the tile that opened a guide into the guide, then to the next tile", async () => {
  expect(matchMedia("(min-width: 1024px)").matches).toBe(true);
  const close = await render("/guides?exercise=squat", () =>
    createElement(ExercisesScreen, { exercise: "squat" }),
  );
  const tiles = [
    ...document.querySelectorAll<HTMLElement>("[data-slot=exercise-tile] > a"),
  ];
  const opened = tiles.find(
    (tile) => tile.getAttribute("href") === "/guides?exercise=squat",
  );
  if (!opened) throw new Error("Missing the opened tile");
  const next = tiles[tiles.indexOf(opened) + 1];
  if (!next) throw new Error("Missing the next tile");
  // One guide, in the opened tile's list item, drawn in the column placed
  // against the page's grid beside the catalogue.
  const guides = document.querySelectorAll("aside[aria-label='How to']");
  expect(guides).toHaveLength(1);
  const guide = guides[0];
  const column = guide?.parentElement;
  if (!guide || !column) throw new Error("Missing the guide");
  expect(opened.parentElement?.contains(guide)).toBe(true);
  expect(column.getAttribute("data-slot")).toBe("guide-column");
  expect(column.classList.contains("lg:absolute")).toBe(true);
  expect(
    column.closest("[data-slot=page]")?.classList.contains("lg:relative"),
  ).toBe(true);
  // Tab runs from the tile through the guide's controls to the next tile.
  const order = tabOrder();
  const inGuide = order.filter((element) => guide.contains(element));
  expect(inGuide[0]?.getAttribute("aria-label")).toBe("Close guide");
  const at = order.indexOf(opened);
  expect(order.slice(at + 1, at + 1 + inGuide.length)).toEqual(inGuide);
  expect(order[at + 1 + inGuide.length]).toBe(next);
  // A filter that hides the tile moves the guide after the catalogue, and
  // showing the tile again moves it back. It keeps its place each time.
  guide.scrollTop = 250;
  guide.dispatchEvent(new Event("scroll"));
  const filter = (name: string) =>
    act(async () => {
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === name)
        ?.click();
      await settle();
    });
  await filter("Not in your routines");
  const moved = document.querySelector<HTMLElement>("aside");
  expect(moved?.parentElement?.closest("li")).toBeNull();
  expect(moved?.scrollTop).toBe(250);
  await filter("All");
  const back = document.querySelector<HTMLElement>("aside");
  expect(back?.closest("li")?.querySelector("a")?.getAttribute("href")).toBe(
    "/guides?exercise=squat",
  );
  expect(back?.scrollTop).toBe(250);
  await close();
});
