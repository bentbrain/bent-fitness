import { expect, test } from "bun:test";
import { createKetPlayer, ketFrameMs } from "../src/ket-motion";
import type { KetActions } from "../src/ket-motion";
import type { KetExpression } from "../src/ket";

const expressions: KetExpression[] = [
  "default",
  "nudge",
  "focus",
  "rest",
  "wink",
  "celebrate",
];

function each<T>(make: (expression: KetExpression, length: number) => T) {
  // Actions of 3 to 8 frames, one length per pose.
  return {
    default: make("default", 3),
    nudge: make("nudge", 4),
    focus: make("focus", 5),
    rest: make("rest", 6),
    wink: make("wink", 7),
    celebrate: make("celebrate", 8),
  };
}

// Synthetic actions: each frame names its action and index, and every action
// meets the others at the shared "stance" frame.
const actions: KetActions<string> = {
  held: each((expression) => `${expression}:held`),
  enter: each((expression, length) => [
    "stance",
    ...Array.from(
      { length: length - 2 },
      (_, i) => `in-${expression}:${i + 1}`,
    ),
    `${expression}:held`,
  ]),
  exit: each((expression, length) => [
    `${expression}:held`,
    ...Array.from(
      { length: length - 2 },
      (_, i) => `out-${expression}:${i + 1}`,
    ),
    "stance",
  ]),
};

/** Every frame the player shows, one per 30 fps tick, until it settles. */
function play(
  player: ReturnType<typeof createKetPlayer<string>>,
  start = 0,
  limit = 120,
) {
  const frames: string[] = [];
  for (let tick = 0; tick < limit; tick++) {
    player.advance(start + tick * ketFrameMs);
    frames.push(player.frame());
    if (player.idle(start + tick * ketFrameMs) > 0) break;
  }
  return frames;
}

test("every change of pose plays the authored exit, then the authored entry", () => {
  for (const from of expressions) {
    for (const to of expressions) {
      if (from === to) continue;
      const player = createKetPlayer(actions, to, { from, random: () => 0 });
      const frames = play(player);
      expect(frames).toEqual([
        ...actions.exit[from],
        ...actions.enter[to].slice(1),
      ]);
      expect(player.pose()).toBe(to);
    }
  }
});

test("a choice during the exit changes the entry; one during the entry waits", () => {
  const player = createKetPlayer(actions, "nudge", {
    from: "default",
    random: () => 0,
  });
  player.advance(0);
  player.advance(ketFrameMs);
  player.go("focus");
  const exit = play(player, 2 * ketFrameMs);
  expect(exit.at(-1)).toBe("focus:held");
  expect(exit).not.toContain("in-nudge:1");

  const queued = createKetPlayer(actions, "rest", {
    from: "default",
    random: () => 0,
  });
  for (let tick = 0; tick <= 3; tick++) queued.advance(tick * ketFrameMs);
  expect(queued.frame()).toBe("in-rest:1");
  queued.go("wink");
  const rest = play(queued, 4 * ketFrameMs);
  expect(rest).toContain("rest:held");
  expect(rest.at(-1)).toBe("wink:held");
});

test("a pat jumps once and lands back in the current pose", () => {
  const player = createKetPlayer(actions, "focus", { random: () => 0 });
  player.advance(0);
  player.pat();
  const frames = play(player, ketFrameMs, 200);
  expect(frames).toContain("celebrate:held");
  expect(frames.at(-1)).toBe("focus:held");
  expect(frames.filter((frame) => frame === "stance")).toHaveLength(2);

  const celebrating = createKetPlayer(actions, "celebrate", {
    random: () => 0,
  });
  celebrating.advance(0);
  celebrating.pat();
  const jump = play(celebrating, ketFrameMs, 200);
  expect(jump).toContain("out-celebrate:1");
  expect(jump.at(-1)).toBe("celebrate:held");
});

test("a settled pose blinks for four frames every 3.5 to 6.5 seconds", () => {
  const player = createKetPlayer(actions, "default", { random: () => 0 });
  player.advance(0);
  expect(player.shut(0)).toBe(0);
  const blink = 105 * ketFrameMs;
  expect(player.idle(0)).toBeCloseTo(blink);
  expect(player.advance(blink)).toBe(true);
  expect(player.shut(blink)).toBe(3);
  expect(player.shut(blink + 3.9 * ketFrameMs)).toBe(3);
  expect(player.shut(blink + 4 * ketFrameMs)).toBe(0);
  expect(player.frame()).toBe("default:held");

  const slow = createKetPlayer(actions, "default", { random: () => 1 });
  slow.advance(0);
  expect(slow.idle(0)).toBeCloseTo(195 * ketFrameMs);
});

test("a late frame moves at most a little over two frames", () => {
  const player = createKetPlayer(actions, "default", {
    from: "celebrate",
    random: () => 0,
  });
  player.advance(0);
  player.advance(5000);
  expect(player.frame()).toBe("out-celebrate:2");
});
