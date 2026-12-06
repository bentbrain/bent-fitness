import { describe, expect, test } from "bun:test";
import {
  ringArcPath,
  ringFillAt,
  ringFillDuration,
  ringLaps,
  ringPoint,
  targetStatus,
} from "../src/food-rings";

describe("targetStatus", () => {
  test("calories under, on and over the target", () => {
    expect(targetStatus(1840, 2750, "calories")).toEqual({
      ratio: 1840 / 2750,
      state: "under",
      left: 910,
      over: 0,
      note: "910 kcal left",
    });
    expect(targetStatus(2750, 2750, "calories")).toMatchObject({
      state: "onTarget",
      left: 0,
      over: 0,
      note: "On target",
    });
    expect(targetStatus(3575, 2750, "calories")).toMatchObject({
      ratio: 1.3,
      state: "over",
      over: 825,
      note: "825 kcal over",
    });
  });

  test("compare whole kcal, so one kcal over is over", () => {
    expect(targetStatus(2750.4, 2750, "calories").state).toBe("onTarget");
    expect(targetStatus(2749.6, 2750, "calories").state).toBe("onTarget");
    expect(targetStatus(2751, 2750, "calories")).toMatchObject({
      state: "over",
      note: "1 kcal over",
    });
    expect(targetStatus(2749, 2750, "calories").note).toBe("1 kcal left");
    // Either side of the rounding the screen shows.
    expect(targetStatus(2750.4, 2750, "calories")).toMatchObject({
      ratio: 1,
      state: "onTarget",
      note: "On target",
    });
    expect(targetStatus(2750.5, 2750, "calories")).toMatchObject({
      state: "over",
      over: 1,
      note: "1 kcal over",
    });
    expect(targetStatus(2749.5, 2750, "calories")).toMatchObject({
      ratio: 1,
      state: "onTarget",
    });
    expect(targetStatus(2749.4, 2750, "calories")).toMatchObject({
      state: "under",
      note: "1 kcal left",
    });
    expect(ringLaps(targetStatus(2750.4, 2750, "calories").ratio).cap).toBe(
      null,
    );
  });

  test("a fractional protein target compares the difference in whole grams", () => {
    expect(targetStatus(140.51, 141.49, "protein")).toMatchObject({
      state: "under",
      left: 1,
      note: "1 g to go",
    });
    expect(targetStatus(140.51, 141.49, "protein").ratio).toBeLessThan(1);
    expect(targetStatus(141.49, 140.75, "protein")).toMatchObject({
      state: "over",
      over: 1,
      note: "Target reached, 1 g over",
    });
    expect(
      ringLaps(targetStatus(141.49, 140.75, "protein").ratio).cap,
    ).not.toBe(null);
    expect(targetStatus(141.2, 140.9, "protein")).toMatchObject({
      ratio: 1,
      state: "onTarget",
      note: "Target reached",
    });
  });

  test("protein to go, reached and over", () => {
    expect(targetStatus(92, 140, "protein")).toMatchObject({
      state: "under",
      note: "48 g to go",
    });
    expect(targetStatus(140, 140, "protein")).toMatchObject({
      state: "onTarget",
      note: "Target reached",
    });
    expect(targetStatus(182, 140, "protein")).toMatchObject({
      state: "over",
      over: 42,
      note: "Target reached, 42 g over",
    });
  });

  test("from twice the target the note gives the multiple", () => {
    expect(targetStatus(5499, 2750, "calories").note).toBe("2749 kcal over");
    expect(targetStatus(5500, 2750, "calories").note).toBe(
      "2750 kcal over · 2× target",
    );
    expect(targetStatus(6875, 2750, "calories").note).toBe(
      "4125 kcal over · 2.5× target",
    );
    expect(targetStatus(350, 140, "protein").note).toBe(
      "Target reached, 210 g over · 2.5× target",
    );
  });

  test("an empty day and a missing target", () => {
    expect(targetStatus(0, 2750, "calories")).toMatchObject({
      ratio: 0,
      note: "2750 kcal left",
    });
    expect(targetStatus(100, 0, "protein").ratio).toBe(0);
  });
});

describe("ringLaps", () => {
  test("under the target draws one lap and nothing over it", () => {
    const empty = { segments: [], cap: null, third: null, beyond: false };
    expect(ringLaps(0)).toEqual({ first: 0, ...empty });
    expect(ringLaps(0.5)).toEqual({ first: 180, ...empty });
    expect(ringLaps(1)).toEqual({ first: 360, ...empty });
  });

  test("130% laps a third of the way round from a step in shade", () => {
    const { first, segments, cap, third } = ringLaps(1.3);
    expect(first).toBe(360);
    expect(segments.length).toBe(36);
    expect(segments[0]).toMatchObject({ from: 0, to: 3.7 });
    expect(segments[0]?.mix).toBeCloseTo((1.5 / 360) * 0.25);
    expect(segments.at(-1)).toMatchObject({ from: 105, to: 108 });
    expect(cap?.angle).toBeCloseTo(108);
    expect(cap?.mix).toBeCloseTo(0.075);
    expect(cap?.lift).toBe(0.2);
    expect(third).toBe(null);
  });

  test("the second lap deepens toward a slightly lighter tip", () => {
    const { segments, cap } = ringLaps(2);
    const mixes = segments.map((segment) => segment.mix);
    expect(mixes).toEqual([...mixes].sort((a, b) => a - b));
    expect(segments.length).toBe(120);
    expect(mixes.at(-1)).toBeCloseTo((358.5 / 360) * 0.25);
    expect(cap).toEqual({ angle: 360, mix: 0.25, lift: 0.2 });
  });

  test("the third lap is a thin line over a full second lap", () => {
    const two = ringLaps(2);
    const laps = ringLaps(2.5);
    expect(laps.segments).toEqual(two.segments);
    expect(laps.cap).toBe(null);
    expect(laps.third?.sweep).toBeCloseTo(180);
    expect(laps.third?.width).toBeCloseTo(1 / 3);
  });

  test("stops after three laps and leaves the rest to the note", () => {
    const three = ringLaps(3);
    expect(three.beyond).toBe(false);
    expect(three.third?.sweep).toBe(360);
    const more = ringLaps(4.2);
    expect(more.beyond).toBe(true);
    expect(more).toEqual({ ...three, beyond: true });
    expect(ringLaps(2.5, 2)).toMatchObject({ third: null, beyond: true });
  });

  test("segments never cross 12 o'clock", () => {
    for (const segment of ringLaps(2.99).segments) {
      expect(segment.from).toBeGreaterThanOrEqual(0);
      expect(segment.to).toBeLessThanOrEqual(360);
      expect(segment.to).toBeGreaterThan(segment.from);
    }
  });
});

describe("ring drawing", () => {
  test("arcs run clockwise from 12 o'clock", () => {
    expect(ringPoint(74, 68, 0)).toEqual({ x: 74, y: 6 });
    expect(ringPoint(74, 68, 90).x).toBeCloseTo(142);
    expect(ringArcPath(74, 68, 0, 90)).toBe(
      "M74.00 6.00 A68 68 0 0 1 142.00 74.00",
    );
    expect(ringArcPath(74, 68, 0, 270)).toBe(
      "M74.00 6.00 A68 68 0 0 1 122.08 122.08 A68 68 0 0 1 6.00 74.00",
    );
  });

  test("a lap just short of full still draws", () => {
    // 8249.99 kcal against 2750 leaves the third lap a hair short of 360°.
    const sweep = ringLaps(targetStatus(8249.99, 2750, "calories").ratio).third
      ?.sweep;
    expect(sweep).toBeLessThan(360);
    const late = ringLaps(ringFillAt(3, 1699)).third?.sweep;
    expect(late).toBeLessThan(360);
    for (const angle of [sweep ?? 0, late ?? 0]) {
      const path = ringArcPath(74, 68, 0, angle);
      const points = [...path.matchAll(/(?:M|0 0 1 )(\S+ \S+)/g)].map(
        (match) => match[1],
      );
      // Start and end can round to the same point, but each half joins two.
      expect(points.length).toBe(3);
      expect(points[1]).not.toBe(points[0]);
      expect(points[2]).not.toBe(points[1]);
    }
  });

  test("fills in 0.9 s, longer for each lap over, easing out", () => {
    expect(ringFillDuration(0.4)).toBe(900);
    expect(ringFillDuration(2)).toBe(1300);
    expect(ringFillDuration(9)).toBe(1700);
    expect(ringFillAt(1.3, 0)).toBe(0);
    expect(ringFillAt(1.3, 10_000)).toBe(1.3);
    expect(ringFillAt(1, 450)).toBeCloseTo(0.875);
    // Past three laps the fill eases toward the three laps it draws.
    expect(ringFillAt(9, 850)).toBeCloseTo(ringFillAt(3, 850));
    expect(ringFillAt(9, 1699)).toBeLessThan(3);
    expect(ringFillAt(9, 1700)).toBe(9);
  });
});
