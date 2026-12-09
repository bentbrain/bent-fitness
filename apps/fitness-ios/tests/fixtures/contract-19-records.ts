import { settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import { contractSeventeenRecords, contractSeventeenSettings } from "./contract-17-records";

/** Settings that use a field from every records contract up to 19 that adds one. */
export const contractNineteenSettings: Settings = {
  ...contractSeventeenSettings,
  // Contract 19: the week kept before the routines changed lists the
  // routines it took turns through. The week before it lists none.
  planHistory: [
    ...(contractSeventeenSettings.planHistory ?? []),
    {
      until: "2026-11-17",
      schedule: contractSeventeenSettings.schedule,
      routines: contractSeventeenSettings.routines.slice(0, 1),
    },
  ],
  planChangedOn: "2026-11-18",
};

/**
 * Synthetic records a build that declares 19 keeps, with a field from
 * every records contract after 6 that adds one to a record.
 */
export const contractNineteenRecords: RecordEntry[] = [
  { id: settingsId, revision: 11, updatedAt: "2026-11-20T00:00:00.000Z", data: contractNineteenSettings },
  ...contractSeventeenRecords.slice(1),
];
