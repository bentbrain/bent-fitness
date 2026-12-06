import { describe, expect, test } from "bun:test";
import {
  dragPosition,
  flickVelocity,
  projectedDistance,
  releaseVelocity,
  rubberBand,
  settleDetent,
  springBackDistance,
} from "../src/ui/sheetMotion";

// Expanded at 0, compact 300 points lower, closed off screen at 420.
const detents = [0, 300, 420];
const expanded = 0;
const compact = 1;
const closed = 2;

describe("rubberBand", () => {
  test("gives way less the further the finger goes", () => {
    const small = rubberBand(20, 800);
    const large = rubberBand(200, 800);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(20);
    expect(large).toBeLessThan(200);
    expect(large - small).toBeLessThan(180);
  });

  test("never reaches the sheet's size", () => {
    expect(rubberBand(1_000_000, 800)).toBeLessThan(800);
  });

  test("does nothing before the limit", () => {
    expect(rubberBand(0, 800)).toBe(0);
    expect(rubberBand(-10, 800)).toBe(0);
    expect(rubberBand(10, 0)).toBe(0);
  });
});

describe("dragPosition", () => {
  test("follows the finger between the limits", () => {
    expect(dragPosition(300, -120, 0, 420, 800)).toBe(180);
    expect(dragPosition(300, 80, 0, 420, 800)).toBe(380);
  });

  test("rubber-bands above the tallest detent", () => {
    const position = dragPosition(0, -100, 0, 420, 800);
    expect(position).toBeLessThan(0);
    expect(position).toBeGreaterThan(-100);
  });

  test("rubber-bands below the lowest allowed detent", () => {
    const position = dragPosition(300, 100, 0, 300, 800);
    expect(position).toBeGreaterThan(300);
    expect(position).toBeLessThan(400);
  });
});

describe("settleDetent", () => {
  test("springs back after a short, slow drag", () => {
    expect(settleDetent(detents, compact, 300 - (springBackDistance - 1), -0.05)).toBe(compact);
    expect(settleDetent(detents, compact, 300 + (springBackDistance - 1), 0.05)).toBe(compact);
    expect(settleDetent(detents, expanded, 6, 0)).toBe(expanded);
  });

  test("settles on the detent nearest where the sheet stops", () => {
    expect(settleDetent(detents, compact, 120, 0)).toBe(expanded);
    expect(settleDetent(detents, compact, 200, 0)).toBe(compact);
    expect(settleDetent(detents, compact, 380, 0)).toBe(closed);
    expect(settleDetent(detents, expanded, 200, 0)).toBe(compact);
  });

  test("a slow release halfway returns to the nearer detent", () => {
    expect(settleDetent(detents, compact, 340, 0.02)).toBe(compact);
  });

  test("a flick moves one detent even after a short drag", () => {
    expect(settleDetent(detents, compact, 290, -flickVelocity)).toBe(expanded);
    expect(settleDetent(detents, compact, 305, flickVelocity)).toBe(closed);
    expect(settleDetent(detents, expanded, 4, flickVelocity)).toBe(compact);
  });

  test("a flick goes the way it points from where the sheet is", () => {
    // Pulled most of the way to closed, then flicked back up.
    expect(settleDetent(detents, compact, 410, -0.4)).toBe(compact);
    // Raised almost to expanded, then flicked back down.
    expect(settleDetent(detents, compact, 20, 0.4)).toBe(compact);
    // Pulled down from expanded past compact, then flicked back up.
    expect(settleDetent(detents, expanded, 330, -0.4)).toBe(compact);
  });

  test("velocity carries the sheet past the halfway point", () => {
    // Released 140 points up from compact, still rising: it coasts on to expanded.
    expect(settleDetent(detents, compact, 160, -0.3)).toBe(expanded);
    // Released at the same place, but falling back.
    expect(settleDetent(detents, compact, 160, 0.3)).toBe(compact);
  });

  test("moves at most one detent per drag", () => {
    expect(settleDetent(detents, expanded, 100, 3)).toBe(compact);
    expect(settleDetent(detents, closed, 420, -3)).toBe(compact);
  });

  test("stays within the detents at either end", () => {
    expect(settleDetent(detents, expanded, -40, -2)).toBe(expanded);
    expect(settleDetent(detents, closed, 460, 2)).toBe(closed);
    expect(settleDetent([0, 300], compact, 360, 2)).toBe(compact);
  });

  test("handles a sheet with one detent", () => {
    expect(settleDetent([0], 0, 80, 2)).toBe(0);
  });
});

describe("projectedDistance", () => {
  test("projects in the direction of travel", () => {
    expect(projectedDistance(1)).toBeGreaterThan(0);
    expect(projectedDistance(-1)).toBeLessThan(0);
    expect(projectedDistance(0)).toBe(0);
  });
});

describe("releaseVelocity", () => {
  test("keeps the speed of a finger that lifts while moving", () => {
    expect(releaseVelocity(0.5, 16)).toBe(0.5);
  });

  test("drops the speed of a finger that stopped before lifting", () => {
    expect(releaseVelocity(0.5, 200)).toBe(0);
    // A short pull held still springs back instead of closing the sheet.
    expect(settleDetent(detents, compact, 308, releaseVelocity(0.5, 200))).toBe(compact);
  });
});
