import { describe, expect, test } from "bun:test";
import type { RunDetails } from "../src/run-details";
import {
  estimatedMaxHeartRate,
  heartRateZoneOf,
  heartRateZoneStartsFor,
  heartRateZones,
  paceColourRange,
  paceText,
  runResultsCopy,
  runSeries,
  runStepBands,
  runTrack,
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
      "0.40",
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
      "Kilometre 1, 5:00 a kilometre, 140 bpm, up 4 m",
    );
    expect(rows[5]!.spoken).toMatch(/^Last 400 metres, /);
  });

  test("a part split reads its exact distance and the net climb it shows", () => {
    const [, row] = splitRows({
      ...details,
      splits: [
        { seconds: 300, metres: 1000 },
        { seconds: 200, metres: 640, ascentMetres: 3, descentMetres: 12 },
      ],
    });
    expect(row!.label).toBe("0.64");
    expect(row!.elevationChange).toBe(-9);
    expect(row!.spoken).toBe("Last 640 metres, 5:13 a kilometre, down 9 m");
  });

  test("a heart rate on a zone's first beat counts in that zone everywhere", () => {
    // At age 31 zone 3 starts at 132 bpm and zone 2 ends at 131.
    const zones = heartRateZones(
      {
        ...details,
        series: [
          { t: 0, hr: 132 },
          { t: 60, hr: 132 },
        ],
      },
      31,
    );
    expect(zones?.zones[1]!.to).toBe(131);
    expect(zones?.zones[2]!.from).toBe(132);
    expect(zones?.zones[2]!.seconds).toBe(60);
    expect(heartRateZoneOf(132, heartRateZoneStartsFor(189))).toBe(3);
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

  test("one track holds every measure at the same moments, for one scrubber", () => {
    const track = runTrack(details)!;
    expect(track.axis).toBe("distance");
    expect(track.end).toBeCloseTo(5.4);
    expect(track.points).toHaveLength(51);
    // The first point has no pace; the rest are 30 s over 108 m.
    expect(track.points[0]!.pace).toBeUndefined();
    expect(track.points[10]).toMatchObject({
      x: 1.08,
      t: 300,
      hr: 130,
      el: 0,
      cad: 170,
    });
    expect(track.points[10]!.pace).toBeCloseTo(277.78, 1);
    const timeOnly = runTrack({
      ...details,
      series: details.series.map((point) => {
        const { hr, el, cad, t } = point;
        return { t, hr, el, cad };
      }),
    })!;
    expect(timeOnly.axis).toBe("time");
    expect(timeOnly.end).toBe(25);
    expect(timeOnly.points.some((point) => point.pace !== undefined)).toBe(
      false,
    );
    expect(
      runTrack({ ...details, series: details.series.slice(0, 1) }),
    ).toBeNull();
  });

  test("step bands sit end to end along the run, numbering repeated paced steps", () => {
    expect(runStepBands(details, "distance")).toEqual([
      { index: 0, from: 0, to: 2 },
      {
        index: 1,
        from: 2,
        to: 3,
        pace: { fast: 230, slow: 250 },
        label: "Fast",
      },
      {
        index: 2,
        from: 3,
        to: 5.4,
        pace: { fast: 300, slow: 330 },
        label: "Easy",
      },
    ]);
    const fast = details.steps![1]!;
    const repeats = runStepBands(
      {
        ...details,
        steps: [fast, { ...fast, index: 1 }, { ...fast, index: 2 }],
      },
      "time",
    );
    expect(repeats.map((band) => [band.label, band.from, band.to])).toEqual([
      ["Fast 1", 0, 4],
      ["Fast 2", 4, 8],
      ["Fast 3", 8, 12],
    ]);
  });

  test("the pace colours span the run's paces, at least 30 seconds apart", () => {
    const steady = runTrack(details)!;
    // Every point is 4:38 /km, so the range opens to 30 s around it.
    expect(paceColourRange(steady)).toEqual({ fast: 260, slow: 290 });
    const mixed = {
      ...steady,
      points: steady.points.map((point, index) => ({
        ...point,
        pace: index % 2 ? 250 : 400,
      })),
    };
    expect(paceColourRange(mixed)).toEqual({ fast: 250, slow: 400 });
  });

  test("zones have ranges and names, and a heart rate finds its zone", () => {
    const zones = heartRateZones(details, 36)!;
    expect(zones.zones.map((zone) => [zone.name, zone.from, zone.to])).toEqual([
      ["Recovery", 92, 109],
      ["Easy", 110, 128],
      ["Aerobic", 129, 146],
      ["Threshold", 147, 165],
      ["Maximum", 166, undefined],
    ]);
    const starts = zones.zones.map((zone) => zone.from);
    expect(
      [80, 92, 128, 129, 166, 200].map((bpm) => heartRateZoneOf(bpm, starts)),
    ).toEqual([1, 1, 2, 3, 5, 5]);
  });

  test("splits say which is partial and how much each one climbed", () => {
    const rows = splitRows({
      ...details,
      splits: details.splits.map((split, index) =>
        index === 1 ? { ...split, descentMetres: 6 } : split,
      ),
    });
    expect(rows.map((row) => [row.partial, row.elevationChange])).toEqual([
      [false, 4],
      [false, -6],
      [false, undefined],
      [false, undefined],
      [false, undefined],
      [true, undefined],
    ]);
  });

  test("paced steps give their range and how far off they were", () => {
    const rows = stepRows(details);
    expect(rows.map((row) => [row.paceRange, row.offSeconds])).toEqual([
      [undefined, undefined],
      ["3:50–4:10", undefined],
      ["5:00–5:30", 25],
    ]);
  });
});
