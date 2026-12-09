import { Window } from "happy-dom";
import { afterAll, expect, mock, test } from "bun:test";

// The workout runs in a browser; happy-dom supplies the document, storage
// and media queries. The server confirms the signed-in account for the
// assistant's tools.
await mock.module("../src/server/account-check", () => ({
  confirmAccount: async () => null,
  // Bun keeps a module mock for the whole run, and other test files import
  // the app, which imports this too.
  confirmOwner: async () => null,
}));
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
// The browser's WebMCP, which holds the assistant's tools by their names
// without the page's suffix.
type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
const tools = new Map<string, Tool>();
Object.defineProperty(document, "modelContext", {
  configurable: true,
  value: {
    registerTool: async (tool: Tool) => {
      tools.set(tool.name.replace(/_[0-9a-f]+$/, ""), tool);
    },
    unregisterTool: async () => {},
  },
});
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
const { WorkoutEditor } = await import("../src/components/workout");
const { useSync } = await import("../src/sync");
const { AgentBridge } = await import("../src/components/agent");
const { showAccount } = await import("../src/account-guard");

import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { z } from "zod";

const owner = "user_workout_screen";
const date = "2026-03-25";
const settings = defaultSettings("2026-01-01", "UTC");
const routine = settings.routines[0];
if (!routine) throw new Error("The default settings have no routine.");
const workoutId = "00000000-0000-4000-8000-00000000c000";
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const setInputPending = () => {};

/** Renders the workout screen for a synthetic workout. */
async function render(workout: Workout) {
  localStorage.clear();
  const hide = showAccount(owner);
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
      createElement(AgentBridge, { readSaveStatus: sync.readSaveStatus }),
      entry?.data.kind === "workout"
        ? createElement(WorkoutEditor, {
            entry: { ...entry, data: entry.data },
            settings,
            sync,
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
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
    await settle();
  });
  return async () => {
    await act(async () => root.unmount());
    container.remove();
    hide();
  };
}

const entrySchema = z.object({ ref: z.string(), label: z.string().optional() });

/** Presses the control with `label`, as an assistant does. */
async function agentPress(label: string) {
  const snapshot = z
    .array(entrySchema)
    .parse(await tools.get("snapshot")?.execute({}));
  const ref = snapshot.find((entry) => entry.label === label)?.ref;
  if (!ref) throw new Error(`Missing ${label}`);
  let result: unknown;
  await act(async () => {
    result = await tools
      .get("act")
      ?.execute({ steps: [{ ref, action: "press" }] });
    await settle();
  });
  expect(z.object({ ok: z.boolean() }).parse(result).ok).toBe(true);
}

/** The control with this accessible name. */
function named(label: string) {
  return document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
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

test("focus stays in the exercise when an assistant's choice of set removes the focused control", async () => {
  const close = await render(createWorkout(settings, routine, date, false, []));
  // The person is on Goblet squat set 1's Controlled when the assistant
  // opens the bench press and selects its first set.
  const controlled = [
    ...document.querySelectorAll<HTMLElement>(
      "[data-slot=set] [role=checkbox]",
    ),
  ].find((box) => box.closest("[data-set='0']"));
  controlled?.focus();
  expect(document.activeElement).toBe(controlled ?? null);
  await agentPress("Flat dumbbell bench press, planned, 0 of 3 sets done");
  expect(document.activeElement).toBe(controlled ?? null);
  await agentPress("Flat dumbbell bench press set 1, planned");
  expect(
    named("Flat dumbbell bench press set 1 complete")?.closest(
      "[data-slot=set-bar]",
    ),
  ).not.toBeNull();
  // Controlled left with the selection; focus moves to its set's number.
  expect(controlled?.isConnected).toBe(false);
  expect(document.activeElement).toBe(named("Goblet squat set 1, planned"));

  // The person opens a row and is on its close control when the assistant
  // selects one of its sets, which keeps it open without one. Focus moves
  // to the selected set's number.
  await act(async () => {
    named("Supported one-arm row, planned, 0 of 3 sets done")?.click();
    await settle();
  });
  const toggle = document.querySelector<HTMLElement>(
    "[data-exercise-toggle='2']",
  );
  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  toggle?.focus();
  await agentPress("Supported one-arm row set 1, planned");
  expect(toggle?.isConnected).toBe(false);
  expect(document.activeElement).toBe(
    named("Supported one-arm row set 1, in progress"),
  );
  await close();
});

test("an assistant's choice of set leaves focus where it is when its control stays", async () => {
  const close = await render(createWorkout(settings, routine, date, false, []));
  const reps = named("Goblet squat set 2 reps");
  reps?.focus();
  await agentPress("Goblet squat set 3, planned");
  expect(document.activeElement).toBe(reps);
  await close();
});

test("a press on another exercise's set number after Controlled closes the finished exercise and moves Done and Skip", async () => {
  const close = await render(createWorkout(settings, routine, date, false, []));
  const press = async (element: HTMLElement | null | undefined, wait = 30) => {
    if (!element) throw new Error("Missing a control");
    await act(async () => {
      element.click();
      await new Promise((resolve) => setTimeout(resolve, wait));
    });
  };
  // Done moves on to the next set each time, so this finishes Goblet squat.
  for (const set of [1, 2, 3])
    await press(named(`Goblet squat set ${set} complete`));
  // Selecting one of its sets before it closes keeps it open.
  await press(named("Goblet squat set 2, done"));
  const controlled = [
    ...document.querySelectorAll<HTMLElement>("[data-set='1'] [role=checkbox]"),
  ].find((box) => box.closest("[data-exercise='0']"));
  await press(controlled);
  // Sets start Controlled, so the press clears it.
  expect(controlled?.getAttribute("aria-checked")).toBe("false");
  // As in WebKit, a click leaves focus on the page. Controlled then holds
  // focus, as after a key press, so the press below removes the focused
  // control with no focus event to follow.
  expect(document.activeElement).toBe(document.body);
  controlled?.focus();
  expect(document.activeElement).toBe(controlled ?? null);
  // Past the 800 ms a finished exercise stays open.
  await press(named("Flat dumbbell bench press set 2, planned"), 1000);
  expect(named("Goblet squat, done, 3 of 3 sets done")).not.toBeNull();
  expect(controlled?.isConnected).toBe(false);
  // Done and Skip act on the pressed set.
  expect(named("Flat dumbbell bench press set 2 complete")).not.toBeNull();
  await press(named("Flat dumbbell bench press set 2 skip"));
  expect(named("Flat dumbbell bench press set 2, skipped")).not.toBeNull();
  expect(named("Flat dumbbell bench press set 1, in progress")).not.toBeNull();
  await close();
});
