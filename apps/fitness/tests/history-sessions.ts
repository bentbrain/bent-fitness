import type { RecordEntry } from "@bent/fitness-contracts/domain";

/**
 * Synthetic finished sessions for History: `count` sessions, one a day
 * counting back from `last`, alternating a two-exercise workout and a run.
 */
export function syntheticSessions(count: number, last = "2026-03-20") {
  const end = Date.parse(`${last}T00:00:00Z`);
  return Array.from({ length: count }, (_, index): RecordEntry => {
    const date = new Date(end - index * 86_400_000).toISOString().slice(0, 10);
    const updatedAt = `${date}T09:00:00.000Z`;
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
    if (index % 2)
      return {
        id,
        revision: 1,
        updatedAt,
        data: {
          kind: "run",
          date,
          unplanned: true,
          minutes: 30,
          distanceKm: 5,
          notes: "",
        },
      };
    const set = {
      loadKg: 40,
      value: 8,
      right: null,
      done: true,
      skipped: false,
      rir: 2,
      controlled: true,
    };
    return {
      id,
      revision: 1,
      updatedAt,
      data: {
        kind: "workout",
        date,
        routineId: "00000000-0000-4000-8000-00000000a000",
        name: "Strength A",
        startedAt: `${date}T08:00:00.000Z`,
        finishedAt: `${date}T08:45:00.000Z`,
        exercises: [
          {
            prescription: {
              id: "squat",
              name: "Squat",
              sets: 2,
              min: 6,
              max: 10,
              mode: "reps",
              side: false,
              rest: 90,
            },
            sets: [set, set],
          },
          {
            prescription: {
              id: "row",
              name: "Row",
              sets: 2,
              min: 6,
              max: 10,
              mode: "reps",
              side: false,
              rest: 90,
            },
            sets: [set, set],
          },
        ],
        notes: "",
        restUntil: null,
      },
    };
  });
}
