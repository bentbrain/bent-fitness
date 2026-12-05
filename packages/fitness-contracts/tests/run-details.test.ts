import { describe, expect, test } from "bun:test";
import {
  mergeRunDetails,
  runDetailsSchema,
  runDetailsSummary,
  type RunDetails,
} from "../src/run-details";
import { sameEditedData } from "../src/domain";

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

  test("longer splits and series replace stored ones, keeping fields they lack", () => {
    const longer: RunDetails = {
      ...workoutOnly,
      splits: [...workoutOnly.splits, { seconds: 100, metres: 300 }],
      series: [...workoutOnly.series, { t: 700, m: 2300 }],
    };
    const merged = mergeRunDetails(full, longer);
    expect(merged.splits).toEqual(longer.splits);
    expect(merged.series.map((point) => [point.t, point.m])).toEqual(
      longer.series.map((point) => [point.t, point.m]),
    );
    // Heart rate, elevation and cadence come from the stored point at the
    // same share of the run.
    expect(merged.series.map((point) => point.hr)).toEqual([140, 160, 160]);
    expect(merged.heartRate).toEqual(full.heartRate);
    expect(runDetailsSchema.safeParse(merged).success).toBe(true);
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
    // One heart rate reading is less than the stored two, so both stay.
    expect(merged.series).toEqual(full.series);
    expect(runDetailsSchema.safeParse(merged).success).toBe(true);
  });

  test("splits and distances covering less of the run keep the stored ones", () => {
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
    expect(merged.splits).toEqual(full.splits);
    expect(merged.series).toEqual(full.series);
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

  test("series distances must not go backwards, with or without gaps", () => {
    const series = [{ t: 0, m: 500 }, { t: 300 }, { t: 600, m: 400 }];
    expect(runDetailsSchema.safeParse({ ...workoutOnly, series }).success).toBe(
      false,
    );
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
});
