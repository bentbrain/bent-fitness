import { Window } from "happy-dom";
import { afterAll, expect, test } from "bun:test";

// The check reads fields in a document; happy-dom supplies one.
const browser = new Window({ url: "https://fitness.bent.build/" });
const names = [
  "window",
  "document",
  "navigator",
  "Event",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "HTMLSelectElement",
  "MutationObserver",
] as const;
// Globals Bun lacks are removed again afterwards, so later test files can
// supply their own.
const added = names.filter((name) => !(name in globalThis));
const previous = Object.fromEntries(
  names.map((name) => [name, Reflect.get(globalThis, name)]),
);
for (const name of names)
  Reflect.set(globalThis, name, Reflect.get(browser, name));
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(async () => {
  for (const name of names)
    if (added.includes(name)) Reflect.deleteProperty(globalThis, name);
    else Reflect.set(globalThis, name, previous[name]);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await browser.happyDOM.close();
});

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { holdsTypedValues, usePageTyping } =
  await import("../src/components/typed-fields");

/** A form with each kind of field, as the page opened it. */
function openForm() {
  const form = document.createElement("form");
  form.innerHTML = `
    <input name="name" value="">
    <input name="date" type="date" value="2026-01-05">
    <input name="calories" type="number" value="">
    <input name="regular" type="checkbox">
    <textarea name="notes"></textarea>
    <select name="units"><option value="kg" selected>kg</option><option value="lb">lb</option></select>`;
  return form;
}
const field = <T extends Element>(form: HTMLFormElement, selector: string) => {
  const found = form.querySelector(selector);
  if (!found) throw new Error(`Expected ${selector}`);
  return found as unknown as T;
};

test("fields hold typed values once they differ from how the page opened them", () => {
  const form = openForm();
  expect(holdsTypedValues(form)).toBe(false);
  for (const [selector, type] of [
    ["[name=name]", (f: HTMLInputElement) => (f.value = "Toast")],
    ["[name=date]", (f: HTMLInputElement) => (f.value = "2026-01-06")],
    ["[name=regular]", (f: HTMLInputElement) => (f.checked = true)],
  ] as const) {
    const typedForm = openForm();
    type(field<HTMLInputElement>(typedForm, selector));
    expect(holdsTypedValues(typedForm)).toBe(true);
  }
  const notes = openForm();
  field<HTMLTextAreaElement>(notes, "textarea").value = "Felt easy";
  expect(holdsTypedValues(notes)).toBe(true);
  const units = openForm();
  field<HTMLSelectElement>(units, "select").value = "lb";
  expect(holdsTypedValues(units)).toBe(true);
  // A value typed back to the one the page opened with holds nothing.
  const back = openForm();
  const name = field<HTMLInputElement>(back, "[name=name]");
  name.value = "Toast";
  name.value = "";
  expect(holdsTypedValues(back)).toBe(false);
});

test("the page reports typed values as they come and go", async () => {
  let typing: boolean | undefined;
  function Probe() {
    typing = usePageTyping();
    return null;
  }
  const content = document.createElement("main");
  content.dataset.slot = "content";
  document.body.append(content);
  const form = openForm();
  content.append(form);
  const root = createRoot(document.createElement("div"));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  expect(typing).toBe(false);
  const name = field<HTMLInputElement>(form, "[name=name]");
  await act(async () => {
    name.value = "Toast";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  });
  expect(typing).toBe(true);
  // A reset, as after a save, clears it.
  await act(async () => {
    form.reset();
    await settle();
  });
  expect(typing).toBe(false);
  // A form that goes, as when the page opens it again, takes its values
  // with it.
  await act(async () => {
    name.value = "Eggs";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  });
  expect(typing).toBe(true);
  await act(async () => {
    form.remove();
    await settle();
  });
  expect(typing).toBe(false);
  await act(async () => root.unmount());
  content.remove();
});
