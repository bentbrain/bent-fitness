import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  createKetAnimation,
  ketHeldFrame,
  ketParts,
  ketView,
} from "../src/ket-live";
import { ketFrameMs } from "../src/ket-motion";
import type { KetFrame } from "../src/ket-live";
import type { KetExpression } from "../src/ket";

type Part = [string, number, number, number];
type Rig = {
  names: string[];
  art: Record<string, [number, number][]>;
  actions: Record<string, Part[][]>;
};
const rig: Rig = JSON.parse(
  readFileSync(
    new URL("../../../assets/fitness/ket/Source/ink.json", import.meta.url),
    "utf8",
  ),
);
const expressions: KetExpression[] = [
  "default",
  "nudge",
  "focus",
  "rest",
  "wink",
  "celebrate",
];
const rigAction = (kind: "in" | "out", expression: KetExpression) =>
  rig.actions[kind + expressions.indexOf(expression)] ?? [];

const coordinate = (value: number) => String(Number(value.toFixed(1)) || 0);
/** The rig's outline for a drawing, to a tenth of a unit. */
function rigPath(id: string) {
  const points = rig.art[id] ?? [];
  return (
    "M" +
    points.map(([x, y]) => `${coordinate(x)} ${coordinate(y)}`).join("L") +
    "Z"
  );
}

/** Asserts that `frame` draws the rig's parts at their positions and angles. */
function expectRigFrame(frame: KetFrame, parts: Part[]) {
  const shown = ketParts(frame);
  expect(shown.map((part) => part.d)).toEqual(parts.map(([id]) => rigPath(id)));
  parts.forEach(([, x, y, angle], index) => {
    const [shownX, shownY, shownAngle] = frame.slice(1 + index * 3);
    expect(Math.abs((shownX ?? NaN) - x)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(Math.abs((shownY ?? NaN) - y)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(Math.abs((shownAngle ?? NaN) - angle)).toBeLessThanOrEqual(
      0.005 + 1e-9,
    );
    expect(shown[index]?.transform).toBe(
      `translate(${shownX} ${shownY}) rotate(${shownAngle})`,
    );
  });
}

/** Every frame shown at 30 fps until the animation settles. */
function playthrough(animation: ReturnType<typeof createKetAnimation>) {
  const frames: KetFrame[] = [];
  for (let tick = 0; tick < 300; tick++) {
    const now = tick * ketFrameMs;
    animation.advance(now);
    frames.push(animation.frame());
    if (animation.idle(now) > 0) break;
  }
  return frames;
}

test("drawings keep the approved rig's outlines, with separate closed eyes", () => {
  expect(rig.names).toEqual([
    "Default",
    "Nudge",
    "Focus",
    "Rest",
    "Wink",
    "Celebrate",
  ]);
  const open = ketParts(ketHeldFrame("default"));
  const blinking = ketParts(ketHeldFrame("default"), 3);
  for (const [index, part] of open.entries()) {
    expect(part.d).toBe(rigPath(part.slot));
    expect(blinking[index]?.d).toBe(
      rigPath(part.eye ? part.slot + ".shut" : part.slot),
    );
  }
  expect(open.filter((part) => part.eye).map((part) => part.slot)).toEqual([
    "eye.R",
    "eye.L",
  ]);
});

test("each still is the rig's pose", () => {
  for (const expression of expressions) {
    expectRigFrame(
      ketHeldFrame(expression),
      rigAction("out", expression)[0] ?? [],
    );
  }
});

test("every pair of poses plays the authored exit and entry at 30 fps, without blending", () => {
  for (const from of expressions) {
    for (const to of expressions) {
      // A continuous heading starts from the pose the previous one showed.
      playthrough(createKetAnimation(from, { visit: Symbol() }));
      const animation = createKetAnimation(to, {
        visit: Symbol(),
        random: () => 0,
      });
      const frames = playthrough(animation);
      const exit = rigAction("out", from);
      const entry = rigAction("in", to);
      // Both actions meet in the same planted stance.
      expect(exit.at(-1)).toEqual(entry[0] ?? []);
      const authored = [...exit, ...entry.slice(1)];
      expect(frames).toHaveLength(authored.length);
      frames.forEach((frame, index) =>
        expectRigFrame(frame, authored[index] ?? []),
      );
      expect(animation.pose()).toBe(to);
    }
  }
});

test("each page visit moves through stance, even between two running headings", () => {
  playthrough(createKetAnimation("nudge", { visit: Symbol() }));
  for (const target of [
    "default",
    "nudge",
    "default",
    "default",
    "default",
    "nudge",
  ] as const) {
    const frames = playthrough(createKetAnimation(target, { visit: Symbol() }));
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.at(-1)).toEqual(ketHeldFrame(target));
  }
});

test("a quick return picks up the current frame during exit or entry", () => {
  for (const tick of [6, rigAction("out", "nudge").length + 3]) {
    playthrough(createKetAnimation("nudge", { visit: Symbol() }));
    const leaving = createKetAnimation("default", { visit: Symbol() });
    for (let i = 0; i <= tick; i++) leaving.advance(i * ketFrameMs);
    const returning = createKetAnimation("nudge", { visit: Symbol() });
    expect(returning.frame()).toEqual(leaving.frame());
    expect(playthrough(returning).at(-1)).toEqual(ketHeldFrame("nudge"));
  }
});

test("resizing a heading or updating it in place does not replay the move", () => {
  const visit = Symbol();
  playthrough(createKetAnimation("rest", { visit }));
  const compact = createKetAnimation("rest", { visit });
  compact.go("rest");
  expect(playthrough(compact)).toEqual([ketHeldFrame("rest")]);
  const card = createKetAnimation("focus");
  expect(playthrough(card)).toEqual([ketHeldFrame("focus")]);
  const next = createKetAnimation("default", { visit: Symbol() });
  expect(next.frame()).toEqual(ketHeldFrame("rest"));
});

test("every frame clears the edges of the transparent artwork", () => {
  const inset = ketView.size * 0.05;
  for (const action of Object.values(rig.actions)) {
    for (const frame of action) {
      for (const [id, x, y, angle] of frame) {
        const turn = (angle * Math.PI) / 180;
        for (const [px, py] of rig.art[id] ?? []) {
          // The rig's Y axis points up from the floor at 589.1 in viewBox units.
          const viewX = 330 + x + px * Math.cos(turn) - py * Math.sin(turn);
          const viewY = 589.1 - (y + px * Math.sin(turn) + py * Math.cos(turn));
          expect(Math.min(viewX, viewY)).toBeGreaterThanOrEqual(inset);
          expect(Math.max(viewX, viewY)).toBeLessThanOrEqual(
            ketView.size - inset,
          );
        }
      }
    }
  }
});
