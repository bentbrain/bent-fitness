import { settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import { contractSixteenRecords, contractSixteenSettings } from "./contract-16-records";

/** Settings that use a field from every records contract up to 17 that adds one. */
export const contractSeventeenSettings: Settings = {
  ...contractSixteenSettings,
  // Contract 17
  daysPerWeek: 4,
  availableEquipment: ["dumbbells", "wall-chair-counter"],
  customExercises: [
    {
      id: "custom-step-down",
      name: "Step-down",
      equipment: ["wall-chair-counter"],
      load: "bodyweight",
      pattern: "lunge",
      muscles: ["quads", "glutes"],
      mode: "reps",
      side: true,
      sets: 2,
      min: 6,
      max: 10,
      rest: 90,
      setup: "Stand on a low step beside a counter, one hand resting on it.",
      steps: ["Lower the free heel to the floor.", "Press back up through the standing foot."],
      avoid: "Avoid letting the standing knee cave inward.",
    },
  ],
};

/**
 * Synthetic records a build that declares 17 keeps, with a field from
 * every records contract after 6 that adds one to a record.
 */
export const contractSeventeenRecords: RecordEntry[] = [
  { id: settingsId, revision: 10, updatedAt: "2026-11-20T00:00:00.000Z", data: contractSeventeenSettings },
  ...contractSixteenRecords.slice(1),
];
