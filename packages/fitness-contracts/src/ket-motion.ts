import type { KetExpression } from "./ket";

export type KetTouch = { x: number; y: number; patAt?: number };

function clamp(value: number) {
  return Math.max(-1, Math.min(1, value));
}

function idleMotion(random: () => number) {
  const between = (low: number, high: number) => low + (high - low) * random();
  let blinkAt = between(1.25, 2.15);
  let blinkDuration = between(0.18, 0.28);
  const breath = between(1.15, 1.4);
  let previous = 0;
  return (seconds: number) => {
    if (seconds < previous) blinkAt = seconds + between(1.25, 2.15);
    previous = seconds;
    if (seconds > blinkAt + blinkDuration) {
      blinkAt = seconds + between(4.5, 7);
      blinkDuration = between(0.18, 0.28);
    }
    const progress = (seconds - blinkAt) / blinkDuration;
    const lid = Math.max(0, Math.min(progress / 0.44, (1 - progress) / 0.56));
    return {
      breath: Math.sin(seconds * breath),
      closure: lid * lid * (3 - 2 * lid),
    };
  };
}

function motionTrack(random: () => number) {
  const idle = idleMotion(random);
  let look = { x: 0, y: 0 };
  return (seconds: number, target: { x: number; y: number }) => {
    look = {
      x: look.x + (clamp(target.x) - look.x) * 0.16,
      y: look.y + (clamp(target.y) - look.y) * 0.16,
    };
    return { movement: idle(seconds), look };
  };
}

// A heading can get a new GL surface when its route opens. Keep the figure's
// rhythm and gaze in the same track while the surface or expression changes.
const headingMotion = motionTrack(Math.random);
let headingStart: number | undefined;

function headingSeconds(now: number) {
  return (now - (headingStart ??= now)) / 1000;
}

type Features = [number, number, number, number];

// Half width, smile depth, shape (smile, round, laugh) and tilt.
const mouths: Record<KetExpression, Features> = {
  default: [0.32, 0, 2, 0],
  nudge: [0.132, 0, 1, 0],
  focus: [0.163, 0.058, 0, 0.12],
  wink: [0.32, 0, 2, 0],
  rest: [0.148, 0.06, 0, 0],
  celebrate: [0.32, 0, 2, 0],
};

function hop(seconds: number) {
  if (seconds < 0 || seconds > 0.5) return 0;
  const t = seconds / 0.5;
  return 4 * t * (1 - t);
}

export function createKetMotion(
  expression: KetExpression,
  continuous: boolean,
  random: () => number,
) {
  const animate = continuous ? headingMotion : motionTrack(random);
  const resting = expression === "rest";
  const focused = expression === "focus";
  const celebrating = expression === "celebrate";
  const winking = expression === "wink" || celebrating;
  const curious = expression === "nudge";
  return (seconds: number, target: KetTouch, now = performance.now()) => {
    const { movement, look } = animate(
      continuous ? headingSeconds(now) : seconds,
      target,
    );
    const sincePat =
      target.patAt === undefined ? Infinity : (now - target.patAt) / 1000;
    const joy = Math.max(
      0,
      Math.min(1, sincePat / 0.14, (1.15 - sincePat) / 0.32),
    );
    const jump = Math.max(hop(sincePat), celebrating ? hop(seconds) : 0);
    const closed = resting ? 1 : Math.max(joy, movement.closure);
    const eyes: Features = [
      closed,
      winking ? 1 : closed,
      winking ? 1 : joy,
      focused ? 1 - joy : 0,
    ];
    const mouth = mouths[expression];
    const tilt = curious ? 0.85 : winking ? -0.93 : 0.35;
    return {
      yaw: clamp((winking ? 0.71 : -0.25) + look.x * 0.65),
      pitch: 0.32 + look.y * 0.62,
      roll: clamp(tilt - 0.4 * look.x + 0.2 * jump),
      lift:
        (resting ? 0.18 : 0.085) * movement.breath * (1 - jump) + 0.55 * jump,
      x: 0.045 * look.x + (curious ? 0.045 : 0),
      y: -0.038 * look.y + (curious ? 0.045 : 0),
      eyes,
      mouth,
      joy,
    };
  };
}
