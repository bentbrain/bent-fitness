import type { KetExpression } from "./ket";

/** Bounce's actions are authored at 30 frames per second. */
export const ketFrameMs = 1000 / 30;

/**
 * Each pose has an exit to a shared planted stance and an entry from it. A
 * change of pose plays the current pose's exit, then the next pose's entry,
 * frame by frame as drawn: nothing is interpolated.
 */
export type KetActions<Frame> = {
  /** Each pose's still drawing: the last frame of its entry and the first of its exit. */
  held: Record<KetExpression, Frame>;
  enter: Record<KetExpression, readonly Frame[]>;
  exit: Record<KetExpression, readonly Frame[]>;
};

// Eyes stay shut for four frames, drawn on twos like the rig's blinks.
const blinkFrames = 4;
// A pat jumps once and holds the landing for 0.4 seconds before returning.
const patHoldFrames = 12;
// A late frame advances at most this far, so a stalled tab doesn't skip a move.
const longestStepMs = 70;
// Rounding in frame times must not hold a frame for an extra tick.
const epsilon = 1e-6;

export type KetPosition = {
  from: KetExpression;
  move?: { entering: boolean; elapsed: number };
};

export function createKetPlayer<Frame>(
  actions: KetActions<Frame>,
  expression: KetExpression,
  {
    from = expression,
    move,
    replay = false,
    random = Math.random,
  }: Partial<KetPosition> & { replay?: boolean; random?: () => number } = {},
) {
  let here = from;
  let wanted = expression;
  let detour: KetExpression | undefined;
  let action: readonly Frame[] | undefined;
  let entering = move?.entering ?? false;
  let elapsed = move?.elapsed ?? 0;
  let hold = 0;
  let last: number | undefined;
  let blinkAt: number | undefined;
  let blinkUntil = -Infinity;
  let shown: Frame | undefined;
  let shownShut = 0;

  const next = () => detour ?? wanted;
  const held = () => actions.held[here];
  const blinkGap = () => ketFrameMs * (105 + 90 * random());

  function depart() {
    action = actions.exit[here];
    entering = false;
    elapsed = 0;
  }
  // Two different pages can share a pose. Take a step through the planted
  // stance on arrival without restarting on ordinary updates to this page.
  if (move) action = entering ? actions.enter[here] : actions.exit[here];
  else if (here !== wanted || replay) depart();

  function settle() {
    action = undefined;
    elapsed = 0;
    if (detour !== undefined && here === detour) hold = patHoldFrames;
    else if (next() !== here) depart();
  }

  function step(frames: number) {
    if (hold > 0) {
      hold = Math.max(0, hold - frames);
      if (hold > 0) return;
      detour = undefined;
      if (next() !== here) depart();
      return;
    }
    if (!action) return;
    elapsed += frames;
    for (;;) {
      const end = action.length - 1;
      if (elapsed + epsilon < end) return;
      if (entering) {
        elapsed -= end;
        settle();
        if (!action) return;
        continue;
      }
      // The exit reached the planted stance. The latest choice enters now.
      elapsed -= end;
      here = next();
      action = actions.enter[here];
      entering = true;
    }
  }

  function frame(): Frame {
    if (!action) return held();
    return (
      action[Math.min(Math.floor(elapsed + epsilon), action.length - 1)] ??
      held()
    );
  }
  function shut(now: number) {
    return !action && now < blinkUntil ? 3 : 0;
  }

  return {
    /** Move to `expression`. A choice made during an entry waits for it to land. */
    go(expression: KetExpression) {
      wanted = expression;
      if (!action && hold === 0 && detour === undefined && here !== wanted)
        depart();
    },
    /** A pat makes Bounce jump, then return to the current expression. */
    pat() {
      if (action || detour !== undefined) return;
      detour = "celebrate";
      depart();
    },
    /** Advance to `now` in milliseconds. Returns whether the drawing changed. */
    advance(now: number) {
      if (last !== undefined)
        step(Math.min(longestStepMs, Math.max(0, now - last)) / ketFrameMs);
      last = now;
      if (action) blinkAt = undefined;
      else if (blinkAt === undefined) blinkAt = now + blinkGap();
      else if (now >= blinkAt) {
        blinkUntil = now + blinkFrames * ketFrameMs;
        blinkAt = now + blinkGap();
      }
      const changed = frame() !== shown || shut(now) !== shownShut;
      shown = frame();
      shownShut = shut(now);
      return changed;
    },
    /** The drawing to show: an authored frame of the current action or the held pose. */
    frame,
    /** Eyes closed by an idle blink: 1 for the right eye, 2 for the left. */
    shut,
    /** The pose Bounce is in, or is leaving. */
    pose: () => here,
    /** Whether Bounce holds its pose, with no action or landing still to play. */
    settled: () => !action && hold === 0,
    /** A new heading continues the current movement with its own destination and clock. */
    position: (): KetPosition => ({
      from: here,
      move: action ? { entering, elapsed } : undefined,
    }),
    /** Milliseconds until the drawing next changes by itself. */
    idle(now: number) {
      if (action || hold > 0) return 0;
      if (now < blinkUntil) return blinkUntil - now;
      return blinkAt === undefined ? 0 : Math.max(0, blinkAt - now);
    },
  };
}
