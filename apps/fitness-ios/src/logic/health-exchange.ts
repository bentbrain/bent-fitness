import { z } from "zod";
import {
  healthFoodSchema,
  localDate,
  nutrients,
  trainingRecords,
  unplannedWorkoutSessionId,
  workoutSchema,
} from "@bent/fitness-contracts/domain";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import type { HealthPage } from "@bent/fitness-contracts";
import type { HealthDirection } from "../../modules/fitness-health";

export const foodKeys = ["calories", "protein", ...nutrients] as const;
type HealthKey = (typeof foodKeys)[number] | "strength";
const changes = z.object({
  anchor: z.string().min(1),
  more: z.boolean(),
  removed: z.array(z.uuid()),
  added: z.array(
    z.object({
      id: z.uuid(),
      start: z.number(),
      end: z.number().optional(),
      duration: z.number().optional(),
      name: z.string().optional(),
      group: z.uuid().optional(),
      amount: z.number().optional(),
    }),
  ),
});

export function importChanges(raw: string, key: HealthKey, timezone: string, now = Date.now()) {
  const { added, removed, anchor, more } = changes.parse(JSON.parse(raw));
  const entries: HealthPage["added"] = [];
  let skipped = 0;
  let future = false;
  for (const sample of added) {
    if (sample.start > now || (sample.end ?? sample.start) > now) {
      future = true;
      continue;
    }
    const date = localDate(timezone, new Date(sample.start));
    const result =
      key === "strength"
        ? workoutSchema.safeParse({
            kind: "workout",
            date,
            routineId: sample.id,
            planSessionId: unplannedWorkoutSessionId,
            name: "Strength training · Apple Health",
            startedAt: new Date(sample.start).toISOString(),
            finishedAt: sample.end ? new Date(sample.end).toISOString() : null,
            healthDuration: sample.duration,
            exercises: [],
            notes: "",
            restUntil: null,
          })
        : healthFoodSchema.safeParse({
            kind: "healthFood",
            date,
            name: sample.name,
            group: sample.group,
            [key]: sample.amount,
          });
    if (result.success) entries.push({ id: sample.id, data: result.data });
    else skipped++;
  }
  return { added: entries, removed: key === "strength" ? [] : removed, anchor, more, future, skipped };
}

/** Only share the measurements needed by HealthKit. Exclude Health matches
 * even if the user subsequently renamed a run or changed its distance. */
export function exportEntries(
  records: RecordEntry[],
  linked: string[],
  choices: HealthDirection[],
  timezone: string,
  now = Date.now(),
) {
  const imported = new Set(linked);
  const today = localDate(timezone, new Date(now));
  const entries = [];
  for (const { id, data, revision, updatedAt } of trainingRecords(records)) {
    if (imported.has(id) || !("date" in data) || data.date > today) continue;
    const base = { id, revision, date: data.date };
    if (data.kind === "meal" && choices.includes("writeFood")) {
      const values = Object.fromEntries(foodKeys.flatMap((key) => (data[key] === undefined ? [] : [[key, data[key]]])));
      entries.push({ ...base, direction: "writeFood", name: data.name, values, start: Date.parse(updatedAt) });
    } else if (data.kind === "weight" && choices.includes("writeWeight")) {
      entries.push({ ...base, direction: "writeWeight", values: { kg: data.kg }, start: Date.parse(updatedAt) });
    } else if (data.kind === "run" && !data.details && choices.includes("writeRun")) {
      const seconds = data.minutes * 60;
      const end = Date.parse(data.recordedAt ?? updatedAt);
      const start = end - seconds * 1000;
      entries.push({ ...base, direction: "writeRun", seconds, km: data.distanceKm, start });
    } else if (
      data.kind === "workout" &&
      !data.healthDuration &&
      data.finishedAt &&
      choices.includes("writeStrength")
    ) {
      const start = Date.parse(data.startedAt);
      const seconds = (Date.parse(data.finishedAt) - start) / 1000;
      // Logging an earlier session measures typing time, not workout time.
      if (
        seconds > 0 &&
        localDate(timezone, new Date(start)) === data.date &&
        data.exercises.some((e) => e.sets.some((s) => s.done))
      )
        entries.push({ ...base, direction: "writeStrength", start, seconds });
    }
  }
  return entries;
}
