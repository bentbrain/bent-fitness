import { expect, test } from "bun:test";
import type { Exercise, RecordEntry, Workout } from "../src/domain";
import { workoutComparison, workoutSeconds } from "../src/workout-comparison";

const exercise = (
  id: string,
  name: string,
  mode: Exercise["mode"] = "reps",
  extra: Partial<Exercise> = {},
) =>
  ({
    id,
    name,
    sets: 2,
    min: 8,
    max: 12,
    mode,
    side: false,
    rest: 90,
    ...extra,
  }) satisfies Exercise;

const squat = exercise("squat", "Goblet squat");
const bench = exercise("bench", "Flat dumbbell bench press");
const plank = exercise("plank", "Forearm plank", "seconds");
const band = exercise("custom-pull", "Band pull-apart", "reps", {
  load: "band",
});

type Sets = [number, number][];
/** Each exercise with its sets as [kg, reps or seconds], all done. */
const workout = (
  date: string,
  minutes: number,
  exercises: [Exercise, Sets | "skipped"][],
  routineId = "routine-a",
): Workout => ({
  kind: "workout",
  date,
  routineId,
  name: routineId === "routine-a" ? "Strength A" : "Strength B",
  startedAt: `${date}T07:00:00.000Z`,
  finishedAt: new Date(
    Date.parse(`${date}T07:00:00.000Z`) + minutes * 60_000,
  ).toISOString(),
  exercises: exercises.map(([prescription, sets]) => ({
    prescription: { ...prescription, sets: 2 },
    sets: (sets === "skipped"
      ? [
          [0, 0],
          [0, 0],
        ]
      : sets
    ).map(([loadKg, value]) => ({
      loadKg,
      value: sets === "skipped" ? prescription.min : value,
      right: null,
      done: sets !== "skipped",
      skipped: sets === "skipped",
      rir: 2,
      controlled: true,
    })),
  })),
  notes: "",
  restUntil: null,
});

const entry = (id: string, data: RecordEntry["data"]): RecordEntry => ({
  id,
  revision: 1,
  updatedAt: "2026-11-20T08:00:00.000Z",
  data,
});

const units = { units: "kg" as const, exerciseLinks: {} };

const earlier = workout("2026-11-02", 50, [
  [
    squat,
    [
      [20, 10],
      [20, 10],
    ],
  ],
  [
    bench,
    [
      [16, 8],
      [16, 9],
    ],
  ],
  [
    plank,
    [
      [0, 40],
      [0, 35],
    ],
  ],
  [
    band,
    [
      [0, 15],
      [0, 15],
    ],
  ],
]);
const later = workout("2026-11-06", 46, [
  [
    plank,
    [
      [0, 45],
      [0, 40],
    ],
  ],
  [
    squat,
    [
      [22, 10],
      [22, 8],
    ],
  ],
  [
    bench,
    [
      [16, 10],
      [16, 10],
    ],
  ],
  [
    band,
    [
      [0, 15],
      [0, 14],
    ],
  ],
]);

test("duration changes use the seconds shown on both clocks", () => {
  function duration(previous: string, current: string) {
    const records = [
      entry("w1", {
        ...earlier,
        finishedAt: earlier.date + "T07:" + previous + "Z",
      }),
      entry("w2", {
        ...later,
        finishedAt: later.date + "T07:" + current + "Z",
      }),
    ];
    return workoutComparison(records, "w2", units)?.rows[0];
  }
  expect(duration("46:00", "46:20")).toMatchObject({
    value: "46:20",
    change: "+20 sec",
  });
  expect(duration("46:00", "45:30")?.change).toBe("−30 sec");
  expect(duration("46:00", "47:30")?.change).toBe("+1 min 30 sec");
  expect(duration("46:00.490", "46:00.510")?.change).toBe("+1 sec");
  expect(duration("45:59.510", "46:00.490")?.change).toBe("No change");
});

test("compares a workout with the routine's previous session", () => {
  const records = [
    entry("w1", earlier),
    // Another routine between them doesn't count.
    entry(
      "w2",
      workout(
        "2026-11-04",
        30,
        [
          [
            squat,
            [
              [30, 5],
              [30, 5],
            ],
          ],
        ],
        "b",
      ),
    ),
    entry("w3", later),
  ];
  expect(workoutComparison(records, "w3", units)).toEqual({
    previous: { id: "w1", date: "2026-11-02" },
    title: "Since Mon 2 Nov",
    rows: [
      {
        key: "duration",
        label: "Duration",
        value: "46:00",
        change: "−4 min",
        better: false,
        spoken: "Duration 46:00, −4 min since Mon 2 Nov",
      },
      // This workout's order, by best set.
      {
        key: "plank:seconds:single",
        label: "Forearm plank",
        value: "45 s",
        change: "+5 s",
        better: true,
        spoken: "Forearm plank 45 s, +5 s since Mon 2 Nov",
      },
      {
        key: "squat:reps:single",
        label: "Goblet squat",
        value: "22 kg × 10",
        change: "+2 kg",
        better: true,
        spoken: "Goblet squat 22 kg × 10, +2 kg since Mon 2 Nov",
      },
      {
        key: "bench:reps:single",
        label: "Flat dumbbell bench press",
        value: "16 kg × 10",
        change: "+1 rep",
        better: true,
        spoken: "Flat dumbbell bench press 16 kg × 10, +1 rep since Mon 2 Nov",
      },
      {
        key: "custom-pull:reps:single:band",
        label: "Band pull-apart",
        value: "15 reps",
        change: "No change",
        better: false,
        spoken: "Band pull-apart 15 reps, no change since Mon 2 Nov",
      },
    ],
  });
});

test("the routine's first session compares with nothing", () => {
  const records = [
    entry(
      "w2",
      workout(
        "2026-11-01",
        30,
        [
          [
            squat,
            [
              [30, 5],
              [30, 5],
            ],
          ],
        ],
        "b",
      ),
    ),
    entry("w1", earlier),
  ];
  expect(workoutComparison(records, "w1", units)).toEqual({
    previous: null,
    title: "First Strength A in History. Your next one will show what changed.",
    rows: [],
  });
  // An earlier session of the routine compares with the one before it, not a later one.
  expect(
    workoutComparison([...records, entry("w3", later)], "w1", units)?.previous,
  ).toBeNull();
});

test("leaves out exercises either session didn't complete", () => {
  const records = [
    entry(
      "w1",
      workout("2026-11-02", 50, [
        [squat, "skipped"],
        [
          bench,
          [
            [16, 8],
            [16, 8],
          ],
        ],
      ]),
    ),
    entry(
      "w3",
      workout("2026-11-06", 50, [
        [
          squat,
          [
            [22, 10],
            [22, 10],
          ],
        ],
        [
          bench,
          [
            [14, 12],
            [14, 12],
          ],
        ],
        [
          plank,
          [
            [0, 30],
            [0, 30],
          ],
        ],
      ]),
    ),
  ];
  expect(
    workoutComparison(records, "w3", units)?.rows.map((row) => [
      row.label,
      row.change,
      row.better,
    ]),
  ).toEqual([
    ["Duration", "No change", false],
    // A lighter best set reads as the load change.
    ["Flat dumbbell bench press", "−2 kg", false],
  ]);
});

test("uses corrected results and skips removed workouts", () => {
  const first = workout("2026-10-30", 40, [
    [
      squat,
      [
        [18, 10],
        [18, 10],
      ],
    ],
  ]);
  const records = [
    entry("w0", first),
    entry("w1", earlier),
    entry("w3", later),
    entry("c1", {
      kind: "workoutCorrection",
      workoutId: "w1",
      replacement: null,
      reason: "Removed from history",
    }),
    entry("c3", {
      kind: "workoutCorrection",
      workoutId: "w3",
      replacement: workout("2026-11-06", 46, [
        [
          squat,
          [
            [24, 9],
            [24, 9],
          ],
        ],
      ]),
      reason: "Typo",
    }),
  ];
  expect(workoutComparison(records, "w3", units)).toMatchObject({
    previous: { id: "w0", date: "2026-10-30" },
    rows: [
      { label: "Duration", change: "+6 min" },
      { label: "Goblet squat", value: "24 kg × 9", change: "+6 kg" },
    ],
  });
  // A removed workout has no comparison.
  expect(workoutComparison(records, "w1", units)).toBeUndefined();
});

test("shows loads in the account's units", () => {
  const rows = workoutComparison(
    [entry("w1", earlier), entry("w3", later)],
    "w3",
    { units: "lb", exerciseLinks: {} },
  )?.rows;
  expect(rows?.find((row) => row.label === "Goblet squat")).toMatchObject({
    value: "48.5 lb × 10",
    change: "+4.41 lb",
  });
});

test("counts a workout's length from start to finish", () => {
  expect(workoutSeconds(later)).toBe(46 * 60);
  expect(workoutSeconds({ ...later, finishedAt: null })).toBeUndefined();
  expect(
    workoutSeconds({ ...later, finishedAt: later.startedAt }),
  ).toBeUndefined();
});
