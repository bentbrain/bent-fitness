import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// The workout runs in a browser; happy-dom supplies the document, storage
// and media queries.
const browser = new Window({
  url: "https://fitness.bent.build/workout",
  width: 1280,
  height: 900,
});
// Browser globals Bun lacks come from happy-dom, and these replace Bun's own.
// A global another test file restored to undefined counts as one Bun lacks.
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
  (name) => Reflect.get(globalThis, name) === undefined,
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
const { formatDuration } = await import("@bent/fitness-contracts/timing");
const { AccountContext } = await import("../src/components/account-context");
const { TakeoverContext } = await import("../src/components/takeover");
const { WorkoutEditor } = await import("../src/components/workout");
const { useSync } = await import("../src/sync");

import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";

const owner = "user_workout_screen";
const date = "2026-03-25";
const settings = defaultSettings("2026-01-01", "UTC");
const routine = settings.routines[0];
if (!routine) throw new Error("The default settings have no routine.");
const workoutId = "00000000-0000-4000-8000-00000000c000";
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const setInputPending = () => {};

/** How many times the workout screen has drawn, by its reads of the records. */
let editorRenders = 0;

/** The workout as last saved. */
let saved: Workout | null = null;

/** Renders the workout screen for a synthetic workout. */
async function render(workout: Workout) {
  localStorage.clear();
  saved = null;
  let record: RecordEntry = {
    id: workoutId,
    revision: 1,
    updatedAt: `${date}T09:00:00.000Z`,
    data: workout,
  };
  // Saves keep the workout, as Fitness would.
  const transport: Parameters<typeof useSync>[1] = {
    load: async () => ({ owner, records: [record], contract: 14 }),
    save: async (request) => {
      if (request.data?.kind === "workout") saved = request.data;
      if (request.data)
        record = {
          id: request.id,
          revision: request.revision + 1,
          data: request.data,
          updatedAt: new Date().toISOString(),
        };
      return { status: "saved", first: true, record };
    },
  };
  function Account() {
    const sync = useSync(owner, transport);
    const entry = sync.records.find((item) => item.id === workoutId);
    return createElement(
      AccountContext.Provider,
      {
        value: { sync, settings, date, today: date, owner, setInputPending },
      },
      entry?.data.kind === "workout"
        ? createElement(WorkoutEditor, {
            entry: { ...entry, data: entry.data },
            settings,
            // The screen reads the records once each time it draws.
            sync: new Proxy(sync, {
              get(target, key, receiver) {
                if (key === "records") editorRenders += 1;
                return Reflect.get(target, key, receiver);
              },
            }),
            onFinish: () => {},
            onDiscard: () => {},
          })
        : null,
    );
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: Account }),
    history: createMemoryHistory({
      initialEntries: [`/workout?workoutId=${workoutId}`],
    }),
  });
  const container = document.createElement("div");
  // The app header's slot, where the workout shows Finish.
  const header = document.createElement("div");
  document.body.append(header, container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        TakeoverContext.Provider,
        { value: { target: header, setActive: () => undefined } },
        createElement(RouterProvider, { router }),
      ),
    );
    await settle();
  });
  return async () => {
    await act(async () => root.unmount());
    header.remove();
    container.remove();
  };
}

/** The rest panel's caption, beside its timer icon. */
function caption() {
  return document
    .querySelector("[data-slot=workout-timing] > p")
    ?.textContent?.trim();
}
function bar() {
  return document.querySelector(
    "[data-slot=workout-timing] [data-slot=progress-bar]",
  );
}

test("the rest panel shows the length of the rest a set started, not the next exercise's", async () => {
  const base = createWorkout(settings, routine, date, false, []);
  // The last exercise before one with a different rest length.
  const ei = base.exercises.findIndex(
    (exercise, index) =>
      exercise.prescription.rest !==
      base.exercises[index + 1]?.prescription.rest,
  );
  const exercise = base.exercises[ei];
  const next = base.exercises[ei + 1];
  if (!exercise || !next) throw new Error("Missing the exercises");
  const last = exercise.sets.length - 1;
  // Every set before that exercise's last set is done.
  const workout: Workout = {
    ...base,
    exercises: base.exercises.map((item, index) =>
      index > ei
        ? item
        : {
            ...item,
            sets: item.sets.map((set, si) =>
              index === ei && si === last ? set : { ...set, done: true },
            ),
          },
    ),
  };
  const close = await render(workout);
  expect(caption()).toBe("Rest");
  const done = document.querySelector<HTMLElement>(
    "[data-slot=set-bar] [data-action=done]",
  );
  expect(done?.getAttribute("aria-label")).toBe(
    `${exercise.prescription.name} set ${last + 1} complete`,
  );
  await act(async () => {
    done?.click();
    await settle();
  });
  expect(caption()).toBe(`of ${formatDuration(exercise.prescription.rest)}`);
  expect(caption()).not.toBe(`of ${formatDuration(next.prescription.rest)}`);
  expect(bar()).not.toBeNull();
  // + 15 s lengthens the rest that started.
  const longer = document.querySelector<HTMLElement>(
    "[aria-label='Lengthen by 15 s']",
  );
  await act(async () => {
    longer?.click();
    await settle();
  });
  expect(caption()).toBe(
    `of ${formatDuration(exercise.prescription.rest + 15)}`,
  );
  // Completing another set replaces the rest. Undo brings back the
  // previous countdown with its adjusted length and progress bar.
  await act(async () => {
    document
      .querySelector<HTMLElement>("[data-slot=set-bar] [data-action=done]")
      ?.click();
    await settle();
  });
  expect(caption()).toBe(`of ${formatDuration(next.prescription.rest)}`);
  await act(async () => {
    document
      .querySelector<HTMLElement>("[data-slot=set-bar] [data-action=undo]")
      ?.click();
    await settle();
  });
  expect(caption()).toBe(
    `of ${formatDuration(exercise.prescription.rest + 15)}`,
  );
  expect(bar()).not.toBeNull();
  await close();
});

test("a rest already running when the workout opens shows no length or bar", async () => {
  const close = await render({
    ...createWorkout(settings, routine, date, false, []),
    restUntil: Date.now() + 10 * 60 * 1000,
  });
  expect(document.querySelector("[aria-label='Skip rest']")).not.toBeNull();
  expect(caption()).toBe("");
  expect(bar()).toBeNull();
  await close();
});

test("the rest timer counts down without redrawing the exercises", async () => {
  const close = await render({
    ...createWorkout(settings, routine, date, false, []),
    restUntil: Date.now() + 10 * 60 * 1000,
  });
  const timer = () =>
    document.querySelector("[data-slot=workout-timing] [role=timer]")
      ?.textContent;
  const drawn = editorRenders;
  const before = timer();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2100));
  });
  expect(timer()).not.toBe(before);
  expect(editorRenders).toBe(drawn);
  await close();
});

/** A workout whose last set was marked at 9:00 on `date`, long before now. */
function quietWorkout(left: number): Workout {
  const base = createWorkout(settings, routine!, date, false, []);
  let remaining = base.exercises.flatMap(({ sets }) => sets).length - left;
  return {
    ...base,
    startedAt: `${date}T08:15:00.000Z`,
    exercises: base.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, done: remaining-- > 0 })),
    })),
  };
}
const prompt = () => document.querySelector("[data-slot=finish-prompt]");
/** Waits for the question to open or close. */
async function asks(open = true) {
  for (let tries = 0; tries < 60 && Boolean(prompt()) !== open; tries += 1)
    await act(settle);
  // A failed comparison with an element would print the whole document.
  expect(Boolean(prompt())).toBe(open);
}
async function press(name: RegExp, within: ParentNode | null = prompt()) {
  const button = [
    ...(within?.querySelectorAll<HTMLElement>("button") ?? []),
  ].find(
    (item) =>
      name.test(item.textContent ?? "") ||
      name.test(item.getAttribute("aria-label") ?? ""),
  );
  if (!button) throw new Error(`Missing the button ${String(name)}`);
  await act(async () => {
    button.click();
    await settle();
  });
}

test("a workout left open asks whether it's finished and ends at its last set", async () => {
  const close = await render(quietWorkout(0));
  await asks();
  expect(prompt()?.textContent).toContain("Ready to finish?");
  await press(/^Finish at 9:00/);
  expect(saved?.finishedAt).toBe(`${date}T09:00:00.000Z`);
  await close();
});

test("with sets left, the question says they're skipped and skips them", async () => {
  const close = await render(quietWorkout(2));
  await asks();
  expect(prompt()?.textContent).toContain("Still training?");
  expect(prompt()?.textContent).toContain("the 2 sets left as skipped");
  expect(prompt()?.textContent).not.toContain("Finish now");
  await press(/^Finish at 9:00/);
  expect(saved?.finishedAt).toBe(`${date}T09:00:00.000Z`);
  const sets = saved?.exercises.flatMap((exercise) => exercise.sets);
  expect(sets?.filter((set) => set.skipped)).toHaveLength(2);
  await close();
});

test("Still training closes the question, and Finish then asks when the workout ended", async () => {
  const close = await render(quietWorkout(0));
  await asks();
  await press(/^Still training$/);
  await asks(false);
  await press(/^Finish workout$/, document);
  expect(saved).toBeNull();
  await asks();
  const before = Date.now();
  await press(/^Finish now$/);
  expect(Date.parse(saved?.finishedAt ?? "")).toBeGreaterThanOrEqual(before);
  await close();
});

test("a workout with nothing done is never asked about", async () => {
  const total = quietWorkout(0).exercises.flatMap(({ sets }) => sets).length;
  const close = await render(quietWorkout(total));
  await act(settle);
  await asks(false);
  await close();
});
