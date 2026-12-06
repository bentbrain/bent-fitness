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
 * A short arc of the second lap, in degrees clockwise from 12 o'clock.
 * `mix` is the share of black blended into the ring's deep tone: 0 where
 * the second lap starts, up to 0.25 where a full second lap ends.
 */
export type RingSegment = { from: number; to: number; mix: number };

export type RingLaps = {
  /** The first lap's sweep in degrees from 12 o'clock, 0 to 360. */
  first: number;
  /** The second lap as short arcs, drawn in order over the first lap. */
  segments: RingSegment[];
  /**
   * The tip of the second lap while it is the last lap: a full-width circle
   * at `angle`, a small step lighter than the lap's end. Its colour is the
   * deep tone with `mix` of black, as at the lap's end, then blended `lift`
   * of the way toward the ring's pale tone. A third lap's pale line marks
   * the end instead.
   */
  cap: { angle: number; mix: number; lift: number } | null;
  /**
   * The third lap: a thin line in the ring's pale tone along the middle of
   * the ring, `width` of its stroke, from 12 o'clock to `sweep` degrees,
   * with a round cap.
   */
  third: { sweep: number; width: number } | null;
  /** Whether the ratio runs past the laps drawn, leaving the note to carry it. */
  beyond: boolean;
};

/** The degrees each segment of the second lap covers. */
const segmentDegrees = 3;
/** Each segment runs this far under the next, so no seam shows between them. */
const segmentOverlap = 0.7;
/** The blend toward black at the end of a full second lap. */
const deepestMix = 0.25;
/** The third lap's line, as a share of the ring's stroke. */
const thirdLapWidth = 1 / 3;
/** How far the second lap's tip blends from the lap's end toward its pale tone. */
const tipLift = 0.2;

/**
 * How a ring draws `ratio` of its target, up to `maxLaps` laps (three at
 * most): the first lap; the second as short arcs that start a step deeper
 * and deepen toward a slightly lighter tip; and the third as a thin pale
 * line along the middle of the ring. Both apps draw these, so the rings match.
 */
export function ringLaps(ratio: number, maxLaps = 3): RingLaps {
  const laps = Math.min(maxLaps, 3);
  const shown = Math.min(Math.max(ratio, 0), laps);
  const beyond = ratio > laps;
  const first = Math.min(shown, 1) * 360;
  if (shown <= 1)
    return { first, segments: [], cap: null, third: null, beyond };
  const end = Math.min(shown, 2) * 360;
  const mixAt = (angle: number) => ((angle - 360) / 360) * deepestMix;
  const segments: RingSegment[] = [];
  for (let a = 360; a < end; a += segmentDegrees) {
    const b = Math.min(a + segmentDegrees, end);
    segments.push({
      from: a - 360,
      to: Math.min(360, b - 360 + (b < end ? segmentOverlap : 0)),
      mix: mixAt((a + b) / 2),
    });
  }
  if (shown <= 2)
    return {
      first,
      segments,
      cap: { angle: end - 360, mix: mixAt(end), lift: tipLift },
      third: null,
      beyond,
    };
  return {
    first,
    segments,
    cap: null,
    third: { sweep: (shown - 2) * 360, width: thirdLapWidth },
    beyond,
  };
}

/**
 * The SVG path of an arc on a circle centred at (`centre`, `centre`), from
 * `from` to `to` degrees clockwise from 12 o'clock. Past half a lap it
 * draws two arcs through the middle, so a sweep just short of a full lap
 * never starts and ends at the same rounded point. Draw a full lap as a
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
  const arc = (angle: number) => `A${radius} ${radius} 0 0 1 ${point(angle)}`;
  if (to - from <= 180) return `M${point(from)} ${arc(to)}`;
  return `M${point(from)} ${arc((from + to) / 2)} ${arc(to)}`;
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
