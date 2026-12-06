import { roundedTargetRemaining } from "./domain";

/** A daily target the Food rings show. */
export type FoodTarget = "calories" | "protein";

/** Where the day's total sits against its target, in whole units. */
export type TargetState = "under" | "onTarget" | "over";

export type TargetStatus = {
  /** The day's total over the target, unclamped: 1.3 is 30% over. 0 without a target. */
  ratio: number;
  state: TargetState;
  /** Whole units still to eat; 0 once the target is reached. */
  left: number;
  /** Whole units past the target; 0 until then. */
  over: number;
  /** The legend's note, such as "910 kcal left" or "825 kcal over". */
  note: string;
};

const unit: Record<FoodTarget, string> = { calories: "kcal", protein: "g" };

/** The ratio from which the note also gives the multiple of the target. */
const multipleFrom = 2;

/** "2.5× target", rounded to a tenth. */
function multiple(ratio: number) {
  return `${Math.round(ratio * 10) / 10}× target`;
}

/**
 * The day's `value` against its `target`, in whole units. A total that
 * rounds to a whole target is on target, and anything past it is over; a
 * fractional target is on target within half a unit. Calories over the target are a
 * caution; protein at or over its target is reached. From twice the target
 * the note adds the multiple, as in "4125 kcal over · 2.5× target".
 */
export function targetStatus(
  value: number,
  target: number,
  kind: FoodTarget,
): TargetStatus {
  // The screen shows the total rounded and the target as set. A whole
  // target compares with the rounded total, so the two read alike; a
  // fractional one rounds the difference itself.
  const difference = Number.isInteger(target)
    ? target - Math.round(value)
    : roundedTargetRemaining(target, value);
  const left = Math.max(difference, 0);
  const over = Math.max(-difference, 0);
  const state: TargetState =
    difference > 0 ? "under" : difference < 0 ? "over" : "onTarget";
  // On target fills exactly one lap, whatever fraction of a unit is left over.
  const ratio = target <= 0 ? 0 : state === "onTarget" ? 1 : value / target;
  const amount = (n: number) => `${n} ${unit[kind]}`;
  const times = ratio >= multipleFrom ? ` · ${multiple(ratio)}` : "";
  const notes: Record<FoodTarget, Record<TargetState, string>> = {
    calories: {
      under: `${amount(left)} left`,
      onTarget: "On target",
      over: `${amount(over)} over${times}`,
    },
    protein: {
      under: `${amount(left)} to go`,
      onTarget: "Target reached",
      over: `Target reached, ${amount(over)} over${times}`,
    },
  };
  return { ratio, state, left, over, note: notes[kind][state] };
}

/**
 * A short arc of a lap past the target, in degrees clockwise from 12
 * o'clock. `mix` is the share of the foreground colour blended into the
 * ring's deep tone: 0 where the second lap starts, up to 0.5 at the end of
 * the last lap drawn.
 */
export type RingSegment = { from: number; to: number; mix: number };

export type RingLaps = {
  /** The first lap's sweep in degrees from 12 o'clock, 0 to 360. */
  first: number;
  /** The laps past the target as short arcs, drawn in order over the first lap. */
  segments: RingSegment[];
  /** Where the last lap ends and its tone there, once the ring has gone past full. */
  cap: { angle: number; mix: number } | null;
  /** Whether the ratio runs past the laps drawn, leaving the note to carry it. */
  beyond: boolean;
};

/** The degrees each segment of an extra lap covers. */
const segmentDegrees = 3;
/** Each segment runs this far under the next, so no seam shows between them. */
const segmentOverlap = 0.7;
/** The blend toward the foreground colour at the end of the last lap. */
const deepestMix = 0.5;

/**
 * How a ring draws `ratio` of its target: the first lap, then each lap past
 * the target as short arcs whose tone deepens from the ring's deep tone,
 * up to `maxLaps` laps. Both apps draw these, so the rings match.
 */
export function ringLaps(ratio: number, maxLaps = 3): RingLaps {
  const shown = Math.min(Math.max(ratio, 0), maxLaps);
  const first = Math.min(shown, 1) * 360;
  if (shown <= 1)
    return { first, segments: [], cap: null, beyond: ratio > maxLaps };
  const end = shown * 360;
  const span = (maxLaps - 1) * 360;
  const mixAt = (angle: number) => ((angle - 360) / span) * deepestMix;
  const segments: RingSegment[] = [];
  for (let a = 360; a < end; a += segmentDegrees) {
    const b = Math.min(a + segmentDegrees, end);
    const lap = 360 * Math.floor(a / 360);
    segments.push({
      from: a - lap,
      to: Math.min(360, b - lap + (b < end ? segmentOverlap : 0)),
      mix: mixAt((a + b) / 2),
    });
  }
  return {
    first,
    segments,
    cap: { angle: end % 360 || 360, mix: mixAt(end) },
    beyond: ratio > maxLaps,
  };
}

/**
 * The SVG path of an arc on a circle centred at (`centre`, `centre`), from
 * `from` to `to` degrees clockwise from 12 o'clock. Draw a full lap as a
 * circle instead.
 */
export function ringArcPath(
  centre: number,
  radius: number,
  from: number,
  to: number,
) {
  const point = (angle: number) => {
    const { x, y } = ringPoint(centre, radius, angle);
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };
  return `M${point(from)} A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`;
}

/** The point at `angle` degrees clockwise from 12 o'clock on the ring. */
export function ringPoint(centre: number, radius: number, angle: number) {
  const radians = (angle * Math.PI) / 180;
  return {
    x: centre + radius * Math.sin(radians),
    y: centre - radius * Math.cos(radians),
  };
}

/** How long a ring takes to fill on load: 0.9 s, and 0.4 s more for each lap past the target. */
export function ringFillDuration(ratio: number, maxLaps = 3) {
  return 900 + 400 * (Math.min(Math.max(ratio, 1), maxLaps) - 1);
}

/**
 * The ratio a ring filling toward `ratio` shows `elapsed` ms in, easing out
 * toward the laps it draws, then `ratio` itself once filled.
 */
export function ringFillAt(ratio: number, elapsed: number, maxLaps = 3) {
  const t = Math.min(
    Math.max(elapsed / ringFillDuration(ratio, maxLaps), 0),
    1,
  );
  return t >= 1 ? ratio : Math.min(ratio, maxLaps) * (1 - (1 - t) ** 3);
}
