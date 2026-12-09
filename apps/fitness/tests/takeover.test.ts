import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// Hydration runs in a browser; happy-dom supplies the document.
const browser = new Window({ url: "https://fitness.bent.build/workout" });
const names = ["window", "document", "navigator", "HTMLElement"] as const;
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
const { hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { TakeoverContext, useTakeoverSlot } =
  await import("../src/components/takeover");
const { openingBar, WorkoutSkeleton } =
  await import("../src/components/skeletons");

/** The app header's takeover slot, with the workout skeleton on /workout. */
function Frame({ path }: { path: string }) {
  const slot = useTakeoverSlot(openingBar(path));
  return createElement(
    TakeoverContext.Provider,
    { value: slot.context },
    createElement(
      "header",
      { "data-takeover": slot.active || undefined },
      createElement(
        "div",
        { ref: slot.ref, "data-slot": "takeover-bar" },
        slot.placeholder,
      ),
    ),
    path === "/workout" ? createElement(WorkoutSkeleton) : null,
  );
}

/** The header as the server draws it, and as it is once hydrated. */
async function hydrate(path: string) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(createElement(Frame, { path }));
  document.body.replaceChildren(container);
  const header = () => container.querySelector("header")?.outerHTML;
  const server = header();
  const errors: unknown[] = [];
  const root = await act(() =>
    hydrateRoot(container, createElement(Frame, { path }), {
      onRecoverableError: (error) => errors.push(error),
    }),
  );
  const hydrated = header();
  const bars = container.querySelector(
    "[data-slot=takeover-bar]",
  )?.childElementCount;
  await act(() => root.unmount());
  return { server, hydrated, bars, errors };
}

test("the server draws the workout's bar, and hydrating keeps the header as drawn", async () => {
  const { server, hydrated, bars, errors } = await hydrate("/workout");
  expect(server).toContain('data-takeover="true"');
  expect(bars).toBe(6);
  expect(hydrated).toBe(server);
  expect(errors).toEqual([]);
});

test("other pages open with an empty takeover slot", async () => {
  for (const path of ["/", "/food", "/workouts"]) {
    const { server, hydrated, bars, errors } = await hydrate(path);
    expect(server).not.toContain("data-takeover");
    expect(bars).toBe(0);
    expect(hydrated).toBe(server);
    expect(errors).toEqual([]);
  }
  for (const path of ["/workout/", "/Workout", "/WORKOUT/"])
    expect(openingBar(path), path).not.toBeNull();
});
