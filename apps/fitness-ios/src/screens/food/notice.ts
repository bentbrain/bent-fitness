import { useSyncExternalStore } from "react";
import { withMealRemoval } from "@bent/fitness-contracts/removed-meal";
import type { FoodNotice } from "@bent/fitness-contracts/removed-meal";

/**
 * The Food screen's latest status message. The meal sheet sets it when it
 * saves, so the message shows on the Food screen after the sheet closes.
 * `unsaved` is food that was logged but wasn't added to Saved meals, which
 * the Food screen offers to add again alongside any pending Undo.
 */
let current: FoodNotice = { message: "" };
const listeners = new Set<() => void>();

export function setFoodNotice(message: string, offer: Omit<FoodNotice, "message"> = {}) {
  current = { message, ...offer };
  for (const listener of listeners) listener();
}

export function showRemoval(removal: NonNullable<FoodNotice["removal"]>) {
  const { message, ...offer } = withMealRemoval(current, removal);
  setFoodNotice(message, offer);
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
