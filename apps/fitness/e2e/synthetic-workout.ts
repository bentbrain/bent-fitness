/**
 * A synthetic account for the browser harnesses: starting settings and a
 * Strength A workout, saved to memory, with no sign-in.
 *
 * Supported one-arm row, the third exercise, has a field per side, so its
 * sets show four fields: weight, left reps, right reps and reps left. Its
 * first set weighs 12.25 kg and its second 112.5 kg.
 */
import { appContract } from "@bent/fitness-contracts";
import {
  createWorkout,
  defaultSettings,
  settingsId,
} from "@bent/fitness-contracts/domain";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import type { Transport } from "../src/sync";

export const owner = "user_synthetic_workout";
export const date = "2026-01-05";
export const workoutId = "00000000-0000-4000-8000-0000000000f1";
export const settings = defaultSettings(date, "UTC");
const [routine] = settings.routines;
if (!routine) throw new Error("The starting settings have no routine.");
const started = createWorkout(settings, routine, date, false, []);
const loads = [12.25, 112.5];
export const workout: Workout = {
  ...started,
  exercises: started.exercises.map((exercise) =>
    exercise.prescription.side
      ? {
          ...exercise,
          sets: exercise.sets.map((set, index) => ({
            ...set,
            loadKg: loads[index] ?? set.loadKg,
          })),
        }
      : exercise,
  ),
};

/** Keeps the account's records in memory, applying each save. */
export function memoryTransport(saved: Workout): Transport {
  const updatedAt = new Date().toISOString();
  let records: RecordEntry[] = [
    { id: settingsId, revision: 1, data: settings, updatedAt },
    { id: workoutId, revision: 1, data: saved, updatedAt },
  ];
  return {
    load: () => Promise.resolve({ owner, records, contract: appContract }),
    save: (request) => {
      const record = request.data
        ? {
            id: request.id,
            revision: request.revision + 1,
            data: request.data,
            updatedAt: new Date().toISOString(),
          }
        : null;
      records = [
        ...records.filter(({ id }) => id !== request.id),
        ...(record ? [record] : []),
      ];
      return Promise.resolve({ status: "saved", first: true, record });
    },
  };
}

/**
 * Draws a harness in its own root. The public page stays in the document,
 * out of sight, so its own React root keeps the nodes it drew.
 */
export function harnessContainer() {
  for (const child of document.body.children)
    if (child instanceof HTMLElement) child.hidden = true;
  const container = document.createElement("div");
  container.dataset.slot = "workout-harness";
  document.body.append(container);
  return container;
}
