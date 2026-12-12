import { formatDate } from "./domain";
import type { Entity } from "./domain";

type Meal = Extract<Entity, { kind: "meal" }>;

/**
 * A logged meal the person just removed. After the removal syncs, Undo uses
 * a fixed new ID so pressing it twice adds the meal back once.
 */
export type RemovedMeal = { id: string; restoreId: string; data: Meal };

/** Saved meals retries and removal notices can be active together. */
export type FoodNotice = {
  message: string;
  unsaved?: Meal;
  removal?: { message: string; removed?: RemovedMeal; warning?: boolean };
};

export function withMealRemoval(
  notice: FoodNotice,
  removal: NonNullable<FoodNotice["removal"]>,
): FoodNotice {
  return { ...(notice.unsaved ? notice : { message: "" }), removal };
}

/** The wording both apps use for taking back a removal. */
export const removedMealCopy = { undo: "Undo" } as const;

/** The message after a logged meal is removed. */
export function removedMealMessage(meal: Pick<Meal, "name" | "date">) {
  return `Removed ${meal.name} from ${formatDate(meal.date)}.`;
}

/**
 * What happened when Undo was pressed: the meal was added back, the removed
 * entry is on its day again (as when another device's version was kept), or
 * the save failed.
 */
export type RestoredMeal = "restored" | "present" | "notRestored";

/**
 * Adds a removed meal back to its day with the same date, amounts,
 * nutrients and nutrition source. A queued removal still has a revision.
 * Queue Undo against that revision so keeping a conflicting cloud version
 * discards both changes. After sync, the deleted record leaves the device.
 */
export function restoreMeal(
  sync: {
    latest: (id: string) => { revision: number; data: Entity | null };
    put: (data: Meal, id: string, expectedRevision: number) => boolean;
  },
  removed: RemovedMeal,
): RestoredMeal {
  const original = sync.latest(removed.id);
  if (original.data) return "present";
  if (sync.latest(removed.restoreId).data) return "restored";
  const id = original.revision ? removed.id : removed.restoreId;
  return sync.put(removed.data, id, original.revision)
    ? "restored"
    : "notRestored";
}

/** The message after Undo. */
export function restoredMealMessage(
  meal: Pick<Meal, "name" | "date">,
  restored: RestoredMeal,
) {
  if (restored === "notRestored") return `${meal.name} wasn't added back.`;
  if (restored === "present")
    return `${meal.name} is already on ${formatDate(meal.date)}.`;
  return `Added ${meal.name} back to ${formatDate(meal.date)}.`;
}
