import { useSyncExternalStore } from "react";
import type { Meal } from "./meals";

/**
 * The Food screen's latest status message. The meal sheet sets it when it
 * saves, so the message shows on the Food screen after the sheet closes.
 * `unsaved` is food that was logged but wasn't added to Saved meals, which
 * the Food screen offers to add again.
 */
type FoodNotice = { message: string; unsaved?: Meal };
let current: FoodNotice = { message: "" };
const listeners = new Set<() => void>();

export function setFoodNotice(message: string, unsaved?: Meal) {
  current = { message, unsaved };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFoodNotice() {
  return useSyncExternalStore(subscribe, () => current);
}
