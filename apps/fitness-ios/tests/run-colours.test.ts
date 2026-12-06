import { describe, expect, test } from "bun:test";
import { mixHex, paceRampColour, splitBarShares, stepTrackScale } from "../src/screens/progress/runColours";

describe("run results colours", () => {
  test("mixes two colours", () => {
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("#102030", "#102030", 0.3)).toBe("#102030");
    expect(mixHex("#000000", "#ffffff", 2)).toBe("#ffffff");
  });

  test("a pace takes its place on the ramp", () => {
    const ramp = ["#000000", "#808080", "#ffffff"] as const;
    const range = { fast: 260, slow: 340 };
    expect(paceRampColour(340, range, ramp)).toBe("#000000");
    expect(paceRampColour(300, range, ramp)).toBe("#808080");
    expect(paceRampColour(260, range, ramp)).toBe("#ffffff");
    expect(paceRampColour(400, range, ramp)).toBe("#000000");
    expect(paceRampColour(200, range, ramp)).toBe("#ffffff");
  });

  test("split bars share one speed scale", () => {
    const [fast, slow] = splitBarShares([281, 360]);
    expect(fast).toBeGreaterThan(0.85);
    expect(slow).toBeLessThan(fast!);
    expect(slow).toBeGreaterThan(0.08);
    expect(splitBarShares([])).toEqual([]);
  });

  test("the step track runs from slow to fast with a label each minute", () => {
    const scale = stepTrackScale([281, 290, 275, 372, 330]);
    expect(scale.slow).toBe(405);
    expect(scale.fast).toBe(240);
    expect(scale.ticks).toEqual([360, 300]);
    expect(scale.at(405)).toBe(0);
    expect(scale.at(240)).toBe(1);
  });

  test("a near-standstill step doesn't stretch the track or flood it with labels", () => {
    // Three minutes over 0.1 m is 1,800,000 s/km.
    const scale = stepTrackScale([281, 290, 1_800_000, 372]);
    expect(scale.slow).toBe(405);
    expect(scale.ticks.length).toBeLessThanOrEqual(4);
    expect(scale.at(1_800_000)).toBe(0);
    const wide = stepTrackScale([150, 1100]);
    expect(wide.ticks.length).toBeLessThanOrEqual(4);
    expect(wide.ticks.every((tick) => tick % 60 === 0)).toBe(true);
  });

  test("a slow recovery target and the pace inside it keep their place on the track", () => {
    // A 21:00–23:00 /km recovery run at 22:00 /km.
    const scale = stepTrackScale([1320], [1260, 1380]);
    expect(scale.slow).toBeGreaterThan(1380);
    expect(scale.fast).toBeLessThan(1260);
    expect(scale.at(1260) - scale.at(1380)).toBeGreaterThan(0.3);
    expect(scale.at(1320)).toBeGreaterThan(scale.at(1380));
    expect(scale.at(1320)).toBeLessThan(scale.at(1260));
    // A near-standstill pace still doesn't stretch it.
    expect(stepTrackScale([1320, 1_800_000], [1260, 1380]).slow).toBe(scale.slow);
  });
});
