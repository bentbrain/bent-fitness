import { describe, expect, test } from "bun:test";
import type { RunDetails } from "../src/run-details";
import {
  estimatedMaxHeartRate,
  heartRateZones,
  paceText,
  runResultsCopy,
  runSeries,
  seriesAverage,
  seriesSummary,
  splitRows,
  stepPaceTones,
  stepRows,
} from "../src/run-results";

/** 5.4 km: four steady kilometres, one fast, and 400 m to finish. */
const details: RunDetails = {
  movingSeconds: 1500,
  elapsedSeconds: 1560,
  splits: [
    { seconds: 300, metres: 1000, heartRate: 140, ascentMetres: 4 },
    { seconds: 290, metres: 1000, heartRate: 148 },
    { seconds: 240, metres: 1000, heartRate: 172 },
    { seconds: 300, metres: 1000, heartRate: 150 },
    { seconds: 290, metres: 1000, heartRate: 152 },
    { seconds: 80, metres: 400, heartRate: 160 },
  ],
  series: Array.from({ length: 51 }, (_, index) => ({
    t: index * 30,
    m: index * 108,
    hr: index < 25 ? 130 : 175,
    el: index % 10,
    cad: 170,
  })),
  steps: [
    {
      index: 0,
      name: "Warm up",
      metric: "time",
      target: 600,
      seconds: 600,
      metres: 2000,
      ending: "targetReached",
      heartRate: 138,
    },
    {
      index: 1,
      name: "Fast",
      metric: "distance",
      target: 1000,
      pace: { fast: 230, slow: 250 },
      seconds: 240,
      metres: 1000,
      ending: "targetReached",
    },
    {
      index: 2,
      name: "Easy",
      metric: "distance",
      target: 3000,
      pace: { fast: 300, slow: 330 },
      seconds: 660,
      metres: 2400,
      ending: "runEnded",
    },
  ],
};

describe("run results", () => {
  test("paces read as minutes and seconds a kilometre", () => {
    expect(paceText(312.4)).toBe("5:12 /km");
    expect(paceText(240)).toBe("4:00 /km");
  });

  test("splits mark the fastest whole kilometre and scale each bar to it", () => {
    const rows = splitRows(details);
    expect(rows.map((row) => row.label)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "0.4",
    ]);
    // The last 400 m at 3:20 /km is faster, but a part kilometre isn't a split to beat.
    expect(rows.map((row) => row.fastest)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(rows[2]!.share).toBe(1);
    expect(rows[0]!.share).toBeCloseTo(0.8);
    expect(rows[5]!.share).toBe(1);
    expect(rows[2]!.spoken).toBe(
      "Kilometre 3, 4:00 a kilometre, 172 bpm, fastest split",
    );
    expect(rows[0]!.spoken).toBe(
      "Kilometre 1, 5:00 a kilometre, 140 bpm, 4 m up",
    );
  });

  test("series run over distance, with pace from neighbouring points", () => {
    const pace = runSeries(details, "pace");
    expect(pace?.axis).toBe("distance");
    expect(pace?.points[0]).toEqual({ x: 0.108, y: 30 / 0.108 });
    const heart = runSeries(details, "heartRate");
    expect(heart?.points).toHaveLength(51);
    expect(heart?.points.at(-1)).toEqual({ x: 5.4, y: 175 });
  });

  test("a pace spike is smoothed away and impossible paces are left out", () => {
    const spiky: RunDetails = {
      ...details,
      series: [
        { t: 0, m: 0 },
        { t: 30, m: 100 },
        { t: 60, m: 200 },
        { t: 90, m: 400 },
        { t: 120, m: 500 },
        { t: 150, m: 600 },
        { t: 180, m: 601 },
      ],
    };
    const pace = runSeries(spiky, "pace");
    // 200 m in 30 s (2:30 /km) is a spike the median takes out; 1 m in 30 s is off the scale.
    expect(pace?.points.map((point) => point.y)).toEqual([
      300, 300, 300, 300, 300,
    ]);
  });

  test("each chart reads its range and an average from the run's totals", () => {
    const pace = runSeries(details, "pace")!;
    // The average is moving time over distance, not the smoothed series.
    expect(seriesAverage(details, "pace", 5.4)).toBeCloseTo(1500 / 5.4);
    expect(seriesSummary(details, "pace", pace, 5.4)).toBe(
      "Pace from 4:38 to 4:38 a kilometre, average 4:38 a kilometre, over 5.4 km",
    );
    const heart = runSeries(details, "heartRate")!;
    expect(
      seriesSummary(
        { ...details, heartRate: { average: 152, maximum: 175 } },
        "heartRate",
        heart,
        5.4,
      ),
    ).toBe("Heart rate from 130 to 175 bpm, average 152 bpm, over 5.4 km");
    const climb = runSeries(details, "elevation")!;
    expect(
      seriesSummary({ ...details, ascentMetres: 36 }, "elevation", climb, 5.4),
    ).toBe("Elevation from 0 to 9 metres, 36 metres climbed, over 5.4 km");
  });

  test("a run without distance draws over time and has no pace", () => {
    const indoors: RunDetails = {
      ...details,
      splits: [],
      series: details.series.map((point) => ({
        t: point.t,
        hr: point.hr,
        el: point.el,
        cad: point.cad,
      })),
    };
    expect(runSeries(indoors, "pace")).toBeNull();
    expect(runSeries(indoors, "heartRate")?.axis).toBe("time");
    expect(runSeries(indoors, "heartRate")?.points.at(-1)?.x).toBe(25);
  });

  test("zones come from an age-estimated maximum, and no age means no zones", () => {
    expect(estimatedMaxHeartRate(31)).toBe(189);
    expect(heartRateZones(details, null)).toBeNull();
    const zones = heartRateZones(details, 31);
    expect(zones?.maxHeartRate).toBe(189);
    expect(zones?.zones.map((zone) => zone.from)).toEqual([
      95, 113, 132, 151, 170,
    ]);
    // 130 bpm is zone 2 (69%) and 175 bpm zone 5 (93%), about half the run each.
    expect(zones?.zones[1]!.seconds).toBe(735);
    expect(zones?.zones[4]!.seconds).toBe(765);
    expect(zones?.zones.reduce((sum, zone) => sum + zone.share, 0)).toBeCloseTo(
      1,
    );
    expect(runResultsCopy.zonesFrom(189)).toBe(
      "Zones from an estimated maximum heart rate of 189\u00a0bpm (220 minus your age).",
    );
  });

  test("planned steps show the plan, what happened and the pace against its range", () => {
    const rows = stepRows(details);
    expect(
      rows.map((row) => [row.target, row.actual, row.reached, row.paceTarget]),
    ).toEqual([
      ["10 min", "2.00 km", true, undefined],
      ["1 km", "4:00", true, "onTarget"],
      // 2.4 km in 11:00 is 4:35 /km, faster than the planned 5:00–5:30.
      ["3 km", "11:00", false, "faster"],
    ]);
    expect(rows.map((row) => row.paceSpoken)).toEqual([
      "5:00 a kilometre",
      "4:00 a kilometre, within the target",
      "4:35 a kilometre, 25 seconds faster than the target",
    ]);
    expect(rows[2]!.ending).toBe("Run ended in this step");
  });

  test("a step slower than its range says by how much", () => {
    const step = details.steps![1]!;
    const slower = (seconds: number) =>
      stepRows({ ...details, steps: [{ ...step, seconds }] })[0]!;
    expect(slower(257)).toMatchObject({
      paceTarget: "slower",
      paceSpoken: "4:17 a kilometre, 7 seconds slower than the target",
    });
    expect(slower(251).paceSpoken).toBe(
      "4:11 a kilometre, 1 second slower than the target",
    );
    expect(stepPaceTones).toEqual({
      onTarget: "done",
      slower: "missed",
      faster: "missed",
    });
  });
});
