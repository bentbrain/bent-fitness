import { Window } from "happy-dom";
import { afterAll, afterEach, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "@bent/fitness-contracts/domain";
import type { Workout } from "@bent/fitness-contracts/domain";

// The typed values hook runs in a browser; happy-dom supplies the page and
// its storage.
const browser = new Window({ url: "https://fitness.bent.build/workout" });
const names = ["window", "document", "navigator", "localStorage"] as const;
const previous = Object.fromEntries(
  names.map((name) => [name, Reflect.get(globalThis, name)]),
);
for (const name of names)
  Reflect.set(globalThis, name, Reflect.get(browser, name));
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(async () => {
  prototype.setItem = setItem;
  for (const name of names) Reflect.set(globalThis, name, previous[name]);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await browser.happyDOM.close();
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useWorkoutInputs, WorkoutInputStorage } =
  await import("../src/components/workout-inputs");
type Inputs = ReturnType<typeof useWorkoutInputs>;

const settings = defaultSettings("2026-01-05", "UTC");
const routine = settings.routines[0];
if (!routine) throw Error("Missing routine");
const started = createWorkout(settings, routine, "2026-01-05", false, []);
const key = "bent:fitness:inputs:v2:synthetic:workout";
const storage = browser.localStorage;
// Typed value writes fail while `failing` is set. The storage methods live
// on the prototype, and are replaced before the page first uses them.
let failing = false;
const prototype: Storage = Object.getPrototypeOf(storage);
const setItem = prototype.setItem;
prototype.setItem = function (this: Storage, name: string, value: string) {
  if (failing && name.startsWith(`${key}:entry:`))
    throw new DOMException("Storage is full", "QuotaExceededError");
  setItem.call(this, name, value);
};
afterEach(() => {
  failing = false;
  storage.clear();
});
/** Makes every typed value write to browser storage fail. */
function failStorage() {
  failing = true;
}

/** Opens the hook for a workout. `saved` collects what it saves to the account. */
async function open() {
  const saved: Workout[] = [];
  let workout = started;
  const current: { inputs?: Inputs } = {};
  function Editor() {
    current.inputs = useWorkoutInputs({
      workout,
      units: "kg",
      storageKey: key,
      save: (next) => {
        saved.push(next);
        workout = next;
        return true;
      },
    });
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(() => root.render(createElement(Editor)));
  const inputs = () => {
    if (!current.inputs) throw Error("The editor didn't render");
    return current.inputs;
  };
  return {
    saved,
    inputs,
    type: (field: string, text: string) =>
      act(() => inputs().setText(field, text)),
    /** Whether leaving now asks, after saving the valid values. */
    asks: async () => {
      let asks = false;
      await act(() => {
        asks = inputs().memoryOnly && inputs().losesOnClose();
      });
      return asks;
    },
    close: () => act(() => root.unmount()),
  };
}

test("leaving doesn't ask while browser storage keeps the typed values", async () => {
  const editor = await open();
  // Over the limit, so it can't be saved to the account, but storage keeps it.
  await editor.type("0:0:value", "700");
  expect(editor.inputs().memoryOnly).toBe(false);
  expect(await editor.asks()).toBe(false);
  await editor.close();
});

test("leaving doesn't ask once every value held in memory is saved", async () => {
  const editor = await open();
  failStorage();
  await editor.type("0:0:value", "9");
  expect(editor.inputs().storageError).not.toBe("");
  expect(editor.inputs().memoryOnly).toBe(true);
  expect(await editor.asks()).toBe(false);
  expect(editor.saved.at(-1)?.exercises[0]?.sets[0]?.value).toBe(9);
  await editor.close();
});

test("leaving asks while a value is neither saved nor kept, after saving the valid ones", async () => {
  const editor = await open();
  failStorage();
  await editor.type("0:0:value", "700");
  await editor.type("0:1:value", "9");
  expect(await editor.asks()).toBe(true);
  // The valid value is saved before the question.
  expect(editor.saved.at(-1)?.exercises[0]?.sets[1]?.value).toBe(9);
  expect(editor.inputs().typed("0:1:value")).toBeUndefined();
  expect(editor.inputs().typed("0:0:value")).toBe("700");
  await editor.close();
});

test("a value storage kept before it failed doesn't ask", async () => {
  const editor = await open();
  await editor.type("0:0:value", "700");
  failStorage();
  // A second field fails to store, then is saved, leaving only the kept value.
  await editor.type("0:1:value", "9");
  expect(editor.inputs().memoryOnly).toBe(true);
  expect(await editor.asks()).toBe(false);
  await editor.close();
});

test("a kept value another tab has since replaced asks", async () => {
  const editor = await open();
  await editor.type("0:0:value", "700");
  // Another tab keeps 800, which reopening the workout would restore.
  new WorkoutInputStorage(storage, key).write({
    "0:0:value": { text: "800", base: "8", units: "kg" },
  });
  failStorage();
  await editor.type("0:0:value", "701");
  await editor.type("0:0:value", "700");
  expect(await editor.asks()).toBe(true);
  await editor.close();
});
