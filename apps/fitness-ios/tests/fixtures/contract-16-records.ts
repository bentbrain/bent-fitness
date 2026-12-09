import { defaultSettings, settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import type { StructuredRun } from "@bent/fitness-contracts/running";

const date = "2026-11-20";
const planSessionId = "00000000-0000-4000-8000-0000000000c1";
const intervals: StructuredRun = {
  name: "Track 400s",
  steps: [
    { name: "Fast", metric: "distance", target: 400 },
    { name: "Jog", metric: "time", target: 90 },
    { name: "Fast", metric: "distance", target: 400 },
  ],
  repeats: [{ first: 0, length: 2, count: 2, skipLast: true }],
};
const base = defaultSettings("2026-11-02", "Australia/Brisbane");

/** Settings that use a field from every records contract up to 16 that adds one. */
export const contractSixteenSettings: Settings = {
  ...base,
  // Contract 7
  extraSessions: { [date]: [{ type: "run", id: planSessionId, run: intervals }] },
  // Contract 9
  watchSpeech: false,
  // Contract 12, on a weekly and a dated run
  weeklyRuns: { Tuesday: intervals },
  dayPlans: { "2026-11-21": { type: "run", routine: null, run: intervals } },
  // Contract 16
  planHistory: [{ until: "2026-11-10", schedule: ["rest", "run", "rest", "rest", "strength", "rest", "rest"] }],
  planChangedOn: "2026-11-11",
  droppedStrengthDays: { startDate: "2026-11-02", until: "2026-11-03", count: 1 },
};

/**
 * Synthetic records a build that declares 16 keeps, with a field from
 * every records contract after 6 that adds one to a record.
 */
export const contractSixteenRecords: RecordEntry[] = [
  { id: settingsId, revision: 9, updatedAt: "2026-11-20T00:00:00.000Z", data: contractSixteenSettings },
  {
    id: "00000000-0000-4000-8000-0000000000c2",
    revision: 2,
    updatedAt: "2026-11-20T02:00:00.000Z",
    data: {
      kind: "run",
      date,
      minutes: 31,
      distanceKm: 5.2,
      notes: "",
      // Contract 7
      planSessionId,
      // Contract 11
      details: { version: 1, movingSeconds: 1800, averageHeartRate: 152, ascentMetres: 40 },
      // Contract 14
      planned: { name: "Track 400s", structured: true },
      // Contract 16
      recordedAt: "2026-11-20T01:29:00.000Z",
    },
  },
  {
    id: "00000000-0000-4000-8000-0000000000c3",
    revision: 1,
    updatedAt: "2026-11-20T03:00:00.000Z",
    // Contract 8
    data: {
      kind: "regular",
      name: "Yoghurt",
      calories: 130,
      protein: 13,
      servingGrams: 140,
      nutrition: { source: "label", confidence: "high" },
    },
  },
  {
    id: "00000000-0000-4000-8000-0000000000c4",
    revision: 1,
    updatedAt: "2026-11-20T04:00:00.000Z",
    data: { kind: "weight", date, kg: 80 },
  },
];
