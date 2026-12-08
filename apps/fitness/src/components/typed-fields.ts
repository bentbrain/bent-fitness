import { useEffect, useState } from "react";

/**
 * Whether `field` holds a value other than the one it opened with, or a
 * number still being typed, which reads as empty.
 */
function typed(field: Element) {
  if (field instanceof HTMLInputElement)
    return field.type === "checkbox" || field.type === "radio"
      ? field.checked !== field.defaultChecked
      : field.value !== field.defaultValue || field.validity.badInput;
  if (field instanceof HTMLTextAreaElement)
    return field.value !== field.defaultValue;
  if (field instanceof HTMLSelectElement) return selectChanged(field);
  return false;
}

/**
 * Whether `select` shows other options than a reset would: those marked
 * `selected`, or for a single choice with none marked, the first it offers.
 */
function selectChanged(select: HTMLSelectElement) {
  const options = [...select.options];
  const marked = (option: HTMLOptionElement) => option.hasAttribute("selected");
  if (select.multiple)
    return options.some((option) => option.selected !== marked(option));
  const opened =
    options.findLast(marked) ?? options.find((option) => !option.disabled);
  return opened !== undefined && !opened.selected;
}

/** Whether any field in `root` holds typed values: see `typed`. */
export function holdsTypedValues(root: ParentNode) {
  return [...root.querySelectorAll("input, textarea, select")].some(typed);
}

/**
 * Whether the page's content holds typed values, kept current as the
 * person types, a form resets, and fields come and go.
 */
export function usePageTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let queued = false;
    // A form resets its values after its reset event, so the check waits.
    const check = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        const content = document.querySelector("[data-slot=content]");
        setTyping(content ? holdsTypedValues(content) : false);
      });
    };
    for (const type of ["input", "change", "reset"])
      document.addEventListener(type, check, true);
    const fields = new MutationObserver(check);
    fields.observe(document.body, { childList: true, subtree: true });
    check();
    return () => {
      for (const type of ["input", "change", "reset"])
        document.removeEventListener(type, check, true);
      fields.disconnect();
    };
  }, []);
  return typing;
}
