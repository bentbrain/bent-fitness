import { describe, expect, test } from "bun:test";
import { addDays } from "../src/domain";
import {
  defaultWeightChartRange,
  weightAverages,
  weightChartPoints,
  weightChartRanges,
} from "../src/progress";

// Synthetic daily weigh-ins from 1 Jan 2026, 0.1 kg heavier each day.
const days = (count: number, from = "2026-01-01") =>
  Array.from({ length: count }, (_, i) => ({
    date: addDays(from, i),
    kg: 70 + i / 10,
  }));

describe("bodyweight chart", () => {
  test("averages up to 7 weigh-ins ending on each date", () => {
    const averaged = weightAverages([
      { date: "2026-11-01", kg: 80 },
      { date: "2026-11-02", kg: 82 },
      { date: "2026-11-03", kg: 79 },
    ]);
    expect(averaged.map((w) => [w.average, w.count])).toEqual([
      [80, 1],
      [81, 2],
      [241 / 3, 3],
    ]);
    const week = weightAverages(days(9));
    expect(week.map((w) => w.count)).toEqual([1, 2, 3, 4, 5, 6, 7, 7, 7]);
    // 2 Jan to 8 Jan: 70.1 to 70.7.
    expect(week[7]?.average).toBeCloseTo(70.4);
    expect(weightAverages([])).toEqual([]);
  });

  test("the 60 newest weigh-ins keep averages from the ones before them", () => {
    expect(weightChartPoints(days(60), "latest")[0]).toMatchObject({
      date: "2026-01-01",
      count: 1,
    });
    // With 61, the first charted weigh-in (2 Jan) averages 1 and 2 Jan.
    const points = weightChartPoints(days(61), "latest");
    expect(points).toHaveLength(60);
    expect(points[0]).toMatchObject({ date: "2026-01-02", count: 2 });
    expect(points[0]?.average).toBeCloseTo(70.05);
    expect(points[1]).toMatchObject({ date: "2026-01-03", count: 3 });
    expect(points.slice(5).every((w) => w.count === 7)).toBe(true);
  });

  test("ranges run back from the newest weigh-in", () => {
    // 1 Jan to 30 Jun 2026.
    const year = days(181);
    expect(year.at(-1)?.date).toBe("2026-06-30");
    const first = (range: Parameters<typeof weightChartPoints>[1]) =>
      weightChartPoints(year, range)[0];
    expect(first("4w")).toMatchObject({ date: "2026-06-03", count: 7 });
    expect(weightChartPoints(year, "4w")).toHaveLength(28);
    expect(first("3m")?.date).toBe("2026-03-31");
    expect(first("6m")?.date).toBe("2026-01-01");
    expect(weightChartPoints(year, "all")).toHaveLength(181);
    // 31 May back three months is 28 Feb.
    expect(weightChartPoints(days(151), "3m")[0]?.date).toBe("2026-03-01");
    // Gaps leave fewer weigh-ins, still counted from the full history.
    const sparse = [
      { date: "2025-10-01", kg: 80 },
      { date: "2026-02-20", kg: 79 },
      { date: "2026-03-01", kg: 78 },
    ];
    expect(weightChartPoints(sparse, "4w")).toMatchObject([
      { date: "2026-02-20", count: 2, average: 79.5 },
      { date: "2026-03-01", count: 3, average: 79 },
    ]);
    expect(weightChartPoints([], "3m")).toEqual([]);
  });

  test("opens on the latest 60 and names each range", () => {
    expect(defaultWeightChartRange).toBe("latest");
    expect(weightChartRanges.map((range) => range.label)).toEqual([
      "Last 60",
      "4 weeks",
      "3 months",
      "6 months",
      "All time",
    ]);
  });
});
