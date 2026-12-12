import { expect, test } from "bun:test";
import { createKetMotion } from "../src/ket-motion";
import type { KetExpression } from "../src/ket";

const centre = { x: 0, y: 0 };
function track(expression: KetExpression) {
  return createKetMotion(expression, false, () => 0);
}

test("a pat briefly delights Ket, then the workout expression returns", () => {
  const focus = track("focus");
  const pat = { ...centre, patAt: 5000 };
  expect(focus(5, pat, 5000).joy).toBe(0);
  const peak = focus(5.21, pat, 5210);
  expect(peak.joy).toBe(1);
  expect(peak.lift).toBeGreaterThan(0.5);
  expect(peak.eyes).toEqual([1, 1, 1, 0]);
  expect(focus(6.2, pat, 6200)).toEqual(track("focus")(6.2, centre));
});

test("a celebration makes a single hop and settles into a wink", () => {
  const celebrate = track("celebrate");
  expect(celebrate(0.21, centre).lift).toBeGreaterThan(0.5);
  expect(celebrate(0.53, centre).lift).toBe(
    track("default")(0.53, centre).lift,
  );
  for (const time of [1, 2, 5, 10]) {
    const pose = celebrate(time, centre);
    expect(pose.lift).toBe(track("default")(time, centre).lift);
    expect(pose.eyes).toEqual([0, 1, 1, 0]);
  }
});

test("a wink keeps one lid closed and rest stays asleep through blinks", () => {
  const wink = track("wink");
  const rest = track("rest");
  expect(wink(0, centre).eyes.slice(0, 2)).toEqual([0, 1]);
  expect(wink(1.33, centre).eyes[0]).toBeGreaterThan(0.99);
  expect(wink(1.6, centre).eyes.slice(0, 2)).toEqual([0, 1]);
  for (const time of [0, 1.33, 1.6]) {
    expect(rest(time, centre).eyes).toEqual([1, 1, 0, 0]);
  }
});

test("gaze follows a drag and stays inside the mesh's motion limits", () => {
  const nudge = track("nudge");
  const first = nudge(0, centre);
  for (let i = 1; i <= 90; i++) {
    const pose = nudge(i / 30, { x: 3, y: -5 });
    expect(pose.x).toBeGreaterThan(first.x);
    expect(pose.y).toBeGreaterThan(first.y);
    for (const value of [pose.yaw, pose.pitch, pose.roll, pose.lift]) {
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
    }
  }
});
