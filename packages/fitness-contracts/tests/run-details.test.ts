import { describe, expect, test } from "bun:test";
import {
  mergeRunDetails,
  runDetailsSchema,
  runDetailsSummary,
  type RunDetails,
} from "../src/run-details";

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

  test("splits and points take the new ones when their number changes", () => {
    const longer: RunDetails = {
      ...workoutOnly,
      splits: [...workoutOnly.splits, { seconds: 100, metres: 300 }],
      series: [...workoutOnly.series, { t: 700, m: 2300 }],
    };
    const merged = mergeRunDetails(full, longer);
    expect(merged.splits).toEqual(longer.splits);
    expect(merged.series).toEqual(longer.series);
    expect(merged.heartRate).toEqual(full.heartRate);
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
