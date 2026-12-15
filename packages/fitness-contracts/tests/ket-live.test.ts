import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  createKetAnimation,
  createKetHeading,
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
function playthrough(animation: {
  advance(now: number): boolean;
  frame(): KetFrame;
  idle(now: number): number;
}) {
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

test("the SVG matrix matches the camera's origin", () => {
  const [a, b, c, d, e, f] = ketView.matrix;
  expect(`translate(${e} ${f}) scale(${a + c} ${b + d})`).toBe(ketView.origin);
  for (const part of ketParts(ketHeldFrame("default")))
    expect(part.transform).toBe(
      `translate(${part.x} ${part.y}) rotate(${part.angle})`,
    );
});

// A clock shared by the mounted headings below, one 30 fps tick at a time.
let clock = 0;
/** Frames a visible heading shows until it settles, or for `ticks` frames. */
function run(
  heading: ReturnType<typeof createKetHeading>,
  ticks = 300,
  onTick?: () => void,
) {
  const frames: KetFrame[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    clock += ketFrameMs;
    heading.advance(clock);
    frames.push(heading.frame());
    onTick?.();
    if (heading.idle(clock) > 0) break;
  }
  return frames;
}

/** A mounted page title, as an iPhone tab keeps one, and how often it redraws out of view. */
function mountTitle(expression: KetExpression, visit = Symbol()) {
  const heading = createKetHeading(expression, {
    visit,
    random: () => 0,
  });
  const title = { heading, visit, redraws: 0, stop: () => {} };
  title.stop = heading.follow(() => title.redraws++);
  return title;
}

/** Asserts a visit plays `from`'s exit and `to`'s entry as authored. */
function expectVisit(
  frames: KetFrame[],
  from: KetExpression,
  to: KetExpression,
) {
  const authored = [...rigAction("out", from), ...rigAction("in", to).slice(1)];
  expect(frames).toHaveLength(authored.length);
  frames.forEach((frame, index) =>
    expectRigFrame(frame, authored[index] ?? []),
  );
}

test("tabs start each visit, first or return, from the drawing already on screen", () => {
  const week = mountTitle("nudge");
  week.heading.show(week.visit);
  run(week.heading);
  expect(week.heading.frame()).toBe(ketHeldFrame("nudge"));

  // Food mounts out of view and shows the pose Bounce holds on Week.
  const food = mountTitle("default");
  expect(food.heading.frame()).toBe(ketHeldFrame("nudge"));

  // Native tabs show Food before its focus arrives: the visit must not jump.
  week.heading.hide();
  const firstVisit = food.heading.frame();
  food.heading.show(Symbol());
  expect(food.heading.frame()).toBe(firstVisit);
  expectVisit(run(food.heading), "nudge", "default");
  // Week, out of view, takes the pose Bounce came to rest in on Food.
  expect(week.heading.frame()).toBe(ketHeldFrame("default"));
  expect(week.redraws).toBe(1);

  food.heading.hide();
  const returnVisit = week.heading.frame();
  week.heading.show(Symbol());
  expect(week.heading.frame()).toBe(returnVisit);
  expectVisit(run(week.heading), "default", "nudge");
  expect(food.heading.frame()).toBe(ketHeldFrame("nudge"));

  // Two tabs with the same pose still plant both feet on each visit.
  week.heading.hide();
  const exercises = mountTitle("nudge");
  exercises.heading.show(Symbol());
  expectVisit(run(exercises.heading), "nudge", "nudge");
  for (const title of [week, food, exercises]) title.stop();
});

test("a quick return continues the move the tab was showing", () => {
  const week = mountTitle("nudge");
  const food = mountTitle("default");
  week.heading.show(week.visit);
  run(week.heading);
  week.heading.hide();
  food.heading.show(Symbol());
  run(food.heading, 6);
  const leftOnFood = food.heading.frame();

  // Back to Week before Food settles, then to Food again.
  food.heading.hide();
  const onWeek = week.heading.frame();
  week.heading.show(Symbol());
  expect(week.heading.frame()).toBe(onWeek);
  run(week.heading, 4);
  week.heading.hide();
  food.heading.show(Symbol());
  expect(food.heading.frame()).toBe(leftOnFood);
  expect(run(food.heading).at(-1)).toBe(ketHeldFrame("default"));
  week.stop();
  food.stop();
});

test("titles out of view stay still through a jump and expression changes", () => {
  const week = mountTitle("nudge");
  const food = mountTitle("default");
  week.heading.show(week.visit);
  run(week.heading);
  expect(food.heading.frame()).toBe(ketHeldFrame("nudge"));

  // A tap jumps on the visible title only. Its landing hold isn't a rest.
  food.redraws = 0;
  week.heading.pat(clock);
  const jump = run(week.heading, 300, () =>
    expect(food.heading.frame()).toBe(ketHeldFrame("nudge")),
  );
  expect(jump).toContain(ketHeldFrame("celebrate"));
  expect(food.redraws).toBe(0);

  // Food's pose changes while it's out of view; the next visit moves there.
  food.heading.go("rest", clock);
  food.heading.pat(clock);
  expect(food.heading.frame()).toBe(ketHeldFrame("nudge"));
  week.heading.hide();
  food.heading.show(Symbol());
  expectVisit(run(food.heading), "nudge", "rest");
  week.stop();
  food.stop();
});

test("the large and compact titles share a visit without replaying it", () => {
  const large = mountTitle("focus");
  large.heading.show(large.visit);
  run(large.heading, 5);

  // Scrolling mounts the compact title partway through the move.
  const compact = mountTitle("focus", large.visit);
  expect(compact.heading.frame()).toBe(large.heading.frame());
  large.heading.hide();
  compact.heading.show(large.visit);
  run(compact.heading);
  expect(compact.heading.frame()).toBe(ketHeldFrame("focus"));

  // Scrolling back up brings the large title back in the same pose.
  compact.heading.hide();
  compact.stop();
  large.heading.show(large.visit);
  expect(run(large.heading)).toEqual([ketHeldFrame("focus")]);
  large.stop();
});

test("Bounce without a visit resumes in place and ignores page visits", () => {
  const card = createKetHeading("wink", { random: () => 0 });
  card.show(undefined);
  run(card);
  card.hide();
  const page = mountTitle("default");
  page.heading.show(Symbol());
  run(page.heading);
  expect(card.frame()).toBe(ketHeldFrame("wink"));
  page.heading.hide();
  card.show(undefined);
  expect(run(card)).toEqual([ketHeldFrame("wink")]);
  page.stop();
});
