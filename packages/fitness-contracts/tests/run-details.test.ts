import { describe, expect, test } from "bun:test";
import {
  maximumRunSeriesPoints,
  mergeRunDetails as mergeSent,
  routeMetres,
  runDetailsFor,
  runDetailsSchema,
  runDetailsSummary,
  workoutDistanceContract,
  type RunDetails,
} from "../src/run-details";
import { pendingView, sameEditedData } from "../src/domain";

const full: RunDetails = {
  movingSeconds: 600,
  elapsedSeconds: 620,
  heartRate: { average: 150, maximum: 170 },
  cadence: 170,
  ascentMetres: 12,
  steps: [
    {
      index: 0,
      name: "Fast",
      metric: "distance",
      target: 1000,
      seconds: 290,
      metres: 1000,
      ending: "targetReached",
      heartRate: 165,
    },
  ],
  splits: [
    { seconds: 290, metres: 1000, heartRate: 148, ascentMetres: 5 },
    { seconds: 310, metres: 1000, heartRate: 152, ascentMetres: 7 },
  ],
  series: [
    { t: 0, m: 0, hr: 140, el: 0, cad: 168 },
    { t: 600, m: 2000, hr: 160, el: 12, cad: 172 },
  ],
};
/** The same run read without heart rate, cadence or altitude access. */
const workoutOnly: RunDetails = {
  movingSeconds: 600,
  elapsedSeconds: 620,
  steps: [
    {
      index: 0,
      name: "Fast",
      metric: "distance",
      target: 1000,
      seconds: 290,
      metres: 1000,
      ending: "targetReached",
    },
  ],
  splits: [
    { seconds: 290, metres: 1000 },
    { seconds: 310, metres: 1000 },
  ],
  series: [
    { t: 0, m: 0 },
    { t: 600, m: 2000 },
  ],
};

/** Run details with every optional field. */
const everything: RunDetails = {
  ...full,
  distanceMetres: 2010,
  energyKcal: 120,
  descentMetres: 11,
  powerWatts: 250,
  strideMetres: 1.1,
  groundContactMs: 240,
  verticalOscillationCm: 8.5,
  weather: { celsius: 19, humidityPercent: 60, condition: "Clear" },
  effort: 6,
  splits: full.splits.map((split) => ({ ...split, descentMetres: 2 })),
  steps: (full.steps ?? []).map((step) => ({
    ...step,
    pace: { fast: 240, slow: 260 },
  })),
};

/** Merges details sent again, which must leave details to store. */
function mergeRunDetails(stored: RunDetails, sent: unknown) {
  const merged = mergeSent(stored, sent);
  if (!merged) throw new Error("Expected merged details.");
  return merged;
}

describe("run details", () => {
  test("details sent again without measurements keep the stored ones", () => {
    const merged = mergeRunDetails(full, workoutOnly);
    expect(merged).toEqual(full);
    expect(runDetailsSchema.safeParse(merged).success).toBe(true);
  });

  test("new measurements replace stored ones", () => {
    const faster = {
      ...full,
      movingSeconds: 590,
      heartRate: { average: 155, maximum: 175 },
    };
    expect(mergeRunDetails(full, faster)).toEqual(faster);
    expect(mergeRunDetails(workoutOnly, full)).toEqual(full);
  });

  test("longer splits and series add to the stored ones", () => {
    const longer: RunDetails = {
      ...workoutOnly,
      splits: [...workoutOnly.splits, { seconds: 100, metres: 300 }],
      series: [...workoutOnly.series, { t: 700, m: 2300 }],
    };
    const merged = mergeRunDetails(full, longer);
    expect(merged.splits).toEqual([
      ...full.splits,
      { seconds: 100, metres: 300 },
    ]);
    expect(merged.series).toEqual([...full.series, { t: 700, m: 2300 }]);
    expect(merged.heartRate).toEqual(full.heartRate);
  });

  test("shorter splits and distances replace only the values they have", () => {
    const shorter: RunDetails = {
      ...workoutOnly,
      splits: [
        { seconds: 290, metres: 1000 },
        { seconds: 200, metres: 600 },
      ],
      series: [
        { t: 0, m: 0 },
        { t: 600, m: 1600 },
      ],
    };
    const merged = mergeRunDetails(full, shorter);
    expect(merged.splits).toEqual([
      full.splits[0],
      { seconds: 200, metres: 600, heartRate: 152, ascentMetres: 7 },
    ]);
    expect(merged.series[1]).toEqual({ ...full.series[1], m: 1600 });
  });

  test("a series on other times that would pass the point limit keeps the stored series", () => {
    const grid = (offset: number, hr: number): RunDetails => ({
      ...workoutOnly,
      movingSeconds: 1200,
      elapsedSeconds: 1200,
      series: Array.from({ length: maximumRunSeriesPoints }, (_, i) => ({
        t: i * 10 + offset,
        hr,
      })),
    });
    const stored = grid(0, 150);
    const merged = mergeRunDetails(stored, { ...grid(5, 160), cadence: 175 });
    expect(merged.series).toEqual(stored.series);
    expect(merged.cadence).toBe(175);
  });

  test("details read without distance keep the stored splits and distances", () => {
    const noDistance: RunDetails = {
      ...workoutOnly,
      splits: [],
      series: [{ t: 0, hr: 141 }, { t: 600 }],
    };
    expect(runDetailsSchema.safeParse(noDistance).success).toBe(true);
    const merged = mergeRunDetails(full, noDistance);
    expect(merged.splits).toEqual(full.splits);
    // The new heart rate reading replaces the stored one at that time.
    expect(merged.series).toEqual([
      { t: 0, m: 0, hr: 141, el: 0, cad: 168 },
      full.series[1],
    ]);
    expect(runDetailsSchema.safeParse(merged).success).toBe(true);
  });

  test("fewer planned steps keep the stored ones, and weather merges", () => {
    const fewer: RunDetails = {
      ...workoutOnly,
      steps: [],
      weather: { celsius: 20 },
    };
    const merged = mergeRunDetails(
      { ...full, weather: { celsius: 19, humidityPercent: 60 } },
      fewer,
    );
    expect(merged.steps).toEqual(full.steps);
    expect(merged.weather).toEqual({ celsius: 20, humidityPercent: 60 });
  });

  test("heart rate from two iPhones covering different halves is kept from both", () => {
    const grid = [0, 150, 300, 450, 600];
    const firstHalf: RunDetails = {
      ...workoutOnly,
      series: grid.map((t, i) => ({
        t,
        m: i * 500,
        ...(t < 300 ? { hr: 140 + i } : {}),
      })),
    };
    const secondHalf: RunDetails = {
      ...workoutOnly,
      series: grid.map((t, i) => ({
        t,
        m: i * 500,
        ...(t > 300 ? { hr: 160 + i } : {}),
      })),
    };
    const merged = mergeRunDetails(firstHalf, secondHalf);
    expect(merged.series.map((point) => point.hr)).toEqual([
      140,
      141,
      undefined,
      163,
      164,
    ]);
  });

  test("a coarser resend adds its readings without losing the stored points", () => {
    const fine: RunDetails = {
      ...workoutOnly,
      series: [0, 150, 300, 450, 600].map((t, i) => ({
        t,
        m: i * 500,
        hr: 140 + i,
      })),
    };
    const coarse: RunDetails = {
      ...workoutOnly,
      series: [
        { t: 0, cad: 160 },
        { t: 600, cad: 170 },
      ],
    };
    const merged = mergeRunDetails(fine, coarse);
    expect(merged.series.map((point) => point.t)).toEqual([
      0, 150, 300, 450, 600,
    ]);
    expect(merged.series.map((point) => point.m)).toEqual([
      0, 500, 1000, 1500, 2000,
    ]);
    expect(merged.series.map((point) => point.hr)).toEqual([
      140, 141, 142, 143, 144,
    ]);
    expect(merged.series[0]?.cad).toBe(160);
    expect(merged.series[4]?.cad).toBe(170);
    expect(runDetailsSchema.safeParse(merged).success).toBe(true);
  });

  test("planned steps are matched by index", () => {
    const [step] = full.steps ?? [];
    if (!step) throw new Error("Expected a step.");
    const merged = mergeRunDetails(
      { ...full, steps: [{ ...step, index: 0, heartRate: 140 }] },
      {
        ...workoutOnly,
        steps: [{ ...step, index: 1, name: "Easy", heartRate: undefined }],
      },
    );
    expect(merged.steps?.map((s) => [s.index, s.name, s.heartRate])).toEqual([
      [0, "Fast", 140],
      [1, "Easy", undefined],
    ]);
  });

  test("a resend leaving out or nulling any field, list item or whole list keeps every stored value", () => {
    const omissions: unknown[] = [];
    const visit = (value: unknown, path: (string | number)[]) => {
      if (Array.isArray(value)) {
        omissions.push(edited((at) => Reflect.set(at, "length", 0), path));
        if (value.length > 1)
          omissions.push(
            edited((at) => Reflect.set(at, "length", value.length - 1), path),
          );
        value.forEach((item, index) => visit(item, [...path, index]));
      } else if (value && typeof value === "object") {
        for (const [key, item] of Object.entries(value)) {
          omissions.push(edited((at) => Reflect.deleteProperty(at, key), path));
          omissions.push(edited((at) => Reflect.set(at, key, null), path));
          visit(item, [...path, key]);
        }
      }
    };
    /** `everything` with `change` applied to the value at `path`. */
    function edited(change: (at: object) => void, path: (string | number)[]) {
      const copy: unknown = structuredClone(everything);
      const at: unknown = path.reduce<unknown>(
        (node, key) =>
          node && typeof node === "object" ? Reflect.get(node, key) : undefined,
        copy,
      );
      if (at && typeof at === "object") change(at);
      return copy;
    }
    visit(everything, []);
    // Required fields too: a resend only has to fit once merged.
    for (const omission of omissions)
      expect(mergeRunDetails(everything, omission)).toEqual(everything);
    expect(omissions.length).toBeGreaterThan(100);
  });

  test("a null reading keeps the stored one while the rest of the send applies", () => {
    const sent = {
      ...workoutOnly,
      cadence: 172,
      heartRate: null,
      series: [{ t: 0, hr: null, cad: 165 }],
    };
    const merged = mergeRunDetails(full, sent);
    expect(merged.cadence).toBe(172);
    expect(merged.heartRate).toEqual(full.heartRate);
    expect(merged.series[0]).toEqual({ ...full.series[0], cad: 165 });
  });

  test("first details must match the contract on their own", () => {
    expect(mergeSent(undefined, full)).toEqual(full);
    expect(
      mergeSent(undefined, { ...full, movingSeconds: undefined }),
    ).toBeUndefined();
    expect(mergeSent(undefined, "details")).toBeUndefined();
  });

  test("series times and planned step indexes are each used once", () => {
    const series = [
      { t: 0, hr: 150 },
      { t: 0, m: 0 },
    ];
    expect(runDetailsSchema.safeParse({ ...workoutOnly, series }).success).toBe(
      false,
    );
    const [step] = full.steps ?? [];
    expect(
      runDetailsSchema.safeParse({ ...full, steps: [step, step] }).success,
    ).toBe(false);
    // A send repeating a time merges its points into one.
    const merged = mergeRunDetails(full, { ...workoutOnly, series });
    expect(merged.series[0]).toEqual({ ...full.series[0], hr: 150 });
  });

  test("series distances must not go backwards, with or without gaps", () => {
    const series = [{ t: 0, m: 500 }, { t: 300 }, { t: 600, m: 400 }];
    expect(runDetailsSchema.safeParse({ ...workoutOnly, series }).success).toBe(
      false,
    );
  });

  test("an edited run keeps its details summary while the edit is pending", () => {
    const run = {
      kind: "run" as const,
      date: "2026-12-05",
      minutes: 25,
      distanceKm: 5,
      notes: "",
    };
    const summary = { version: 2, movingSeconds: 1490 };
    const saved = { ...run, details: summary };
    expect(pendingView({ ...run, minutes: 26 }, saved)).toEqual({
      ...run,
      minutes: 26,
      details: summary,
    });
    // A run without a replaced version, or replacing one without details, has none.
    expect(pendingView(run, undefined)).toEqual(run);
    expect(pendingView(run, run)).toEqual(run);
    // A summary the change carries wins.
    const newer = { ...summary, version: 3 };
    expect(pendingView({ ...run, details: newer }, saved)).toEqual({
      ...run,
      details: newer,
    });
  });

  test("editors compare a run without its details summary", () => {
    const run = {
      kind: "run",
      date: "2026-12-05",
      distanceKm: 5,
      durationMinutes: 25,
    };
    const summary = { version: 2, movingSeconds: 1490 };
    expect(
      sameEditedData(
        { ...run, details: summary },
        { ...run, details: { ...summary, version: 3 } },
      ),
    ).toBe(true);
    expect(sameEditedData(run, { ...run, details: summary })).toBe(true);
    expect(sameEditedData(run, { ...run, distanceKm: 6 })).toBe(false);
    expect(
      sameEditedData(
        { kind: "meal", details: 1 },
        { kind: "meal", details: 2 },
      ),
    ).toBe(false);
  });

  test("a run's summary carries the figures run lists show", () => {
    expect(runDetailsSummary(full, 3)).toEqual({
      version: 3,
      movingSeconds: 600,
      averageHeartRate: 150,
      ascentMetres: 12,
    });
    expect(runDetailsSummary(workoutOnly, 1)).toEqual({
      version: 1,
      movingSeconds: 600,
    });
  });

  test("Fitness keeps the workout's distance once it stores contract 18", () => {
    const sent = { ...full, distanceMetres: 2010 };
    expect(runDetailsSchema.safeParse(sent).success).toBe(true);
    expect(runDetailsFor(workoutDistanceContract, sent)).toBe(sent);
    expect(runDetailsFor(workoutDistanceContract - 1, sent)).toEqual(full);
    // Details without it, and values that aren't details, go as they are.
    expect(runDetailsFor(workoutDistanceContract - 1, full)).toBe(full);
    expect(runDetailsFor(workoutDistanceContract - 1, null)).toBeNull();
    // Details stored with it keep it when a send leaves it out.
    expect(mergeRunDetails(sent, workoutOnly).distanceMetres).toBe(2010);
  });
});

describe("route metres", () => {
  const twoKilometres = { ...workoutOnly, splits: [], series: [] };

  test("the workout's own distance comes first", () => {
    expect(routeMetres({ ...full, distanceMetres: 2010 }, 5)).toBe(2010);
  });

  test("without it, the splits or the series, then the run's distance", () => {
    expect(routeMetres(full, 5)).toBe(2000);
    expect(routeMetres({ ...full, splits: [] }, 5)).toBe(2000);
    expect(routeMetres({ ...full, distanceMetres: 0 }, 5)).toBe(2000);
    expect(routeMetres(twoKilometres, 2.5)).toBe(2500);
    expect(routeMetres(twoKilometres, 0)).toBeUndefined();
  });

  test("two workouts that start together and last as long are told apart by the workout's distance", () => {
    // A run logged by hand as 5 km, whose details came from a 5.2 km
    // workout, with a 4.8 km workout beside it in Health. The splits and
    // series hold no distance, so without the workout's own total the route
    // matches on 5 km, as far from one workout as the other.
    const logged = 5;
    const details = { ...twoKilometres, movingSeconds: 1500 };
    expect(routeMetres(details, logged)).toBe(5000);
    expect(routeMetres({ ...details, distanceMetres: 5200 }, logged)).toBe(
      5200,
    );
    expect(routeMetres({ ...details, distanceMetres: 4800 }, logged)).toBe(
      4800,
    );
  });
});
