import { describe, expect, test } from "bun:test";
import {
  centreTotalKeepsRingColour,
  foodRingTracks,
  ringArcPath,
  ringFillAt,
  ringFillDuration,
  ringLaps,
  ringPoint,
  targetStatus,
} from "../src/food-rings";

// Liam's ring colours on the page, in light and dark mode.
const light = { fade: "#f4f4f0", mode: "light" } as const;
const dark = { fade: "#0b0c09", mode: "dark" } as const;
const kcal = { colour: "#1288b2", ...light };
const kcalOver = { colour: "#e11d48", ...light };
const kcalOverDark = { colour: "#fb7185", ...dark };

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
    // On target, the ring is one full lap with no round end.
    expect(
      ringLaps(targetStatus(2750.4, 2750, "calories").ratio, kcal).ends,
    ).toEqual([]);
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
      ringLaps(targetStatus(141.49, 140.75, "protein").ratio, kcal).ends,
    ).toHaveLength(1);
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
  // Expected colours come from the ring playground with the chosen settings.
  test("nothing eaten draws only the track", () => {
    expect(ringLaps(0, kcal)).toEqual({
      start: null,
      arcs: [],
      ends: [],
      beyond: false,
    });
  });

  test("under the target, the lap fades from a pale start to its colour", () => {
    const { start, arcs, ends } = ringLaps(0.5, kcal);
    // 73% of the way from the colour to the page.
    expect(start).toEqual({ angle: 0, colour: "#b7d7df" });
    expect(arcs.length).toBe(120);
    expect(arcs[0]).toEqual({ from: 0, to: 2.1, colour: "#b7d7df" });
    expect(arcs.at(-1)).toEqual({ from: 178.5, to: 180, colour: "#1489b3" });
    expect(ends).toEqual([{ angle: 180, colour: "#1288b2" }]);
  });

  test("a single lap at or under the target draws in both themes for both rings", () => {
    const rings = [
      { colour: "#1288b2", ...light },
      { colour: "#15803d", ...light },
      { colour: "#38bdf8", ...dark },
      { colour: "#30d183", ...dark },
    ];
    for (const ring of rings)
      for (const ratio of [0.004, 0.669, 1]) {
        // Filled, as the rings draw with Reduce Motion or once the fill ends.
        const { arcs, ends } = ringLaps(ringFillAt(ratio, Infinity), ring);
        expect(arcs.length).toBeGreaterThan(0);
        expect(arcs.at(-1)?.to).toBeCloseTo(ratio * 360);
        expect(ends.length).toBe(ratio < 1 ? 1 : 0);
        for (const arc of arcs) expect(arc.colour).toMatch(/^#[0-9a-f]{6}$/);
      }
  });

  test("on the target, one full lap with no ends", () => {
    const { start, arcs, ends } = ringLaps(1, kcal);
    expect(start).toBe(null);
    expect(ends).toEqual([]);
    expect(arcs.length).toBe(240);
    expect(arcs.at(-1)?.to).toBe(360);
  });

  test("laps multiply where they overlap in light mode", () => {
    const { start, arcs, ends } = ringLaps(1.3, kcalOver);
    expect(start).toBe(null);
    expect(arcs[0]?.colour).toBe("#e08895");
    // Under the second lap at 90°, and past its end at 150°.
    expect(arcs[60]).toEqual({ from: 90, to: 92.1, colour: "#d73f59" });
    expect(arcs[100]?.colour).toBe("#eeabb7");
    expect(arcs.at(-1)?.colour).toBe("#e11e49");
    expect(ends.length).toBe(1);
    expect(ends[0]?.angle).toBeCloseTo(108);
    expect(ends[0]?.colour).toBe("#d21536");
  });

  test("laps screen where they overlap in dark mode", () => {
    const { arcs, ends } = ringLaps(1.3, kcalOverDark);
    expect(arcs[0]?.colour).toBe("#81484e");
    expect(arcs[60]?.colour).toBe("#cf707e");
    expect(arcs[100]?.colour).toBe("#5c2e33");
    expect(ends[0]?.colour).toBe("#fc889b");
  });

  test("draws four laps at most and leaves the rest to the note", () => {
    const most = ringLaps(3.8, kcalOver);
    expect(most.beyond).toBe(false);
    expect(most.ends.length).toBe(1);
    expect(most.ends[0]?.angle).toBeCloseTo(288);
    expect(most.ends[0]?.colour).toBe("#a80209");
    const four = ringLaps(4, kcalOver);
    expect(four.ends).toEqual([]);
    expect(ringLaps(5.1, kcalOver)).toEqual({ ...four, beyond: true });
    expect(ringLaps(2.5, kcalOver, 2)).toMatchObject({
      ends: [],
      beyond: true,
    });
  });

  test("arcs run in order, never cross 12 o'clock, and overlap the next", () => {
    const { arcs } = ringLaps(2.7, kcalOver);
    arcs.forEach((arc, index) => {
      expect(arc.from).toBeCloseTo(index * 1.5);
      expect(arc.to).toBeGreaterThan(arc.from);
      expect(arc.to).toBeLessThanOrEqual(360);
    });
  });
});

describe("foodRingTracks", () => {
  test("the calorie ring is 17 wide in a 200 box, protein 0.85 of it inside a gap", () => {
    const { outer, inner } = foodRingTracks(200);
    expect(outer).toEqual({ radius: 87.5, width: 17 });
    // The gap is 0.35 of 17, which is more than 4.
    expect(inner.radius).toBeCloseTo(87.5 - 17 - 5.95);
    expect(inner.width).toBeCloseTo(14.45);
  });

  test("scales to each app's ring size", () => {
    const { outer, inner } = foodRingTracks(180);
    expect(outer.radius).toBeCloseTo(78.75);
    expect(outer.width).toBeCloseTo(15.3);
    expect(inner.radius).toBeCloseTo(58.095);
    expect(inner.width).toBeCloseTo(13.005);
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

  test("fills in 0.9 s, longer for each lap over, easing out", () => {
    expect(ringFillDuration(0.4)).toBe(900);
    expect(ringFillDuration(2)).toBe(1300);
    expect(ringFillDuration(9)).toBe(2100);
    expect(ringFillAt(1.3, 0)).toBe(0);
    expect(ringFillAt(1.3, 10_000)).toBe(1.3);
    expect(ringFillAt(1, 450)).toBeCloseTo(0.875);
    // Past four laps the fill eases toward the four laps it draws.
    expect(ringFillAt(9, 850)).toBeCloseTo(ringFillAt(4, 850));
    expect(ringFillAt(9, 2099)).toBeLessThan(4);
    expect(ringFillAt(9, 2100)).toBe(9);
  });
});

describe("centreTotalKeepsRingColour", () => {
  test("a total keeps the ring's colour up to six digits", () => {
    // Large text may use the ring's colour at 3:1; a longer total shrinks and takes the darker shade.
    expect(centreTotalKeepsRingColour(0)).toBe(true);
    expect(centreTotalKeepsRingColour(2750)).toBe(true);
    expect(centreTotalKeepsRingColour(999_999.4)).toBe(true);
    expect(centreTotalKeepsRingColour(999_999.5)).toBe(false);
    expect(centreTotalKeepsRingColour(1_000_000)).toBe(false);
  });
});
