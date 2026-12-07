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

/** The most laps a Food ring draws; past them the note carries the multiple. */
export const ringMaxLaps = 4;

/** Light mode blends overlapping laps by multiplying them; dark mode screens them. */
export type RingMode = "light" | "dark";

/** A ring's colour, the page colour its laps fade from, and the theme. */
export type RingColours = { colour: string; fade: string; mode: RingMode };

/** A short arc of the ring, in degrees clockwise from 12 o'clock, and its colour. */
export type RingArc = { from: number; to: number; colour: string };

/** A round end at `angle` degrees clockwise from 12 o'clock, and its colour. */
export type RingCap = { angle: number; colour: string };

export type RingLaps = {
  /** The start's round end, drawn under the arcs while the ring is short of one lap. */
  start: RingCap | null;
  /** The ring as short arcs, each in the colour of every lap over it, blended. */
  arcs: RingArc[];
  /** The round end of each lap short of a full lap, in lap order, drawn over the arcs. */
  ends: RingCap[];
  /** Whether the ratio runs past the laps drawn, leaving the note to carry it. */
  beyond: boolean;
};

/** How far each lap's start sits from its colour toward the page. */
const startPaleness = 0.73;
/** The curve each lap's colour follows from its pale start to its tip. */
const fadeCurve = 2.73;
/** The degrees each arc covers. */
const arcDegrees = 1.5;
/** Each arc runs this far under the next, so no seam shows between them. */
const arcOverlap = 0.6;

type Channels = [number, number, number];

/** A #rrggbb colour as channels from 0 to 1. */
function channels(hex: string): Channels {
  const value = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return [value(1), value(3), value(5)];
}

/** Channels from 0 to 1 as a #rrggbb colour. */
function toHex(colour: Channels) {
  return `#${colour
    .map((v) =>
      Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** `t` of the way from `a` to `b`. */
function mix(a: Channels, b: Channels, t: number): Channels {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** `top` laid over `below`: multiplied in light mode, screened in dark mode. */
function blend(below: Channels, top: Channels, mode: RingMode): Channels {
  const each = (a: number, b: number) =>
    mode === "light" ? a * b : 1 - (1 - a) * (1 - b);
  return [
    each(below[0], top[0]),
    each(below[1], top[1]),
    each(below[2], top[2]),
  ];
}

/**
 * How a Food ring draws `ratio` of its target in one colour, up to
 * `maxLaps` laps. Each lap fades from a pale start, `startPaleness` of the
 * way to the page colour, to full colour at its tip, along an eased curve.
 * Where laps overlap their colours blend: multiplied in light mode and
 * screened in dark mode. react-native-svg has no blend modes, so both apps
 * draw these same arcs and ends.
 */
export function ringLaps(
  ratio: number,
  { colour, fade, mode }: RingColours,
  maxLaps = ringMaxLaps,
): RingLaps {
  const total = Math.min(Math.max(ratio, 0), maxLaps);
  const beyond = ratio > maxLaps;
  const laps: number[] = [];
  for (let left = total; left > 1e-6; left -= 1)
    laps.push(Math.min(left, 1) * 360);
  if (!laps.length) return { start: null, arcs: [], ends: [], beyond };
  const full = channels(colour);
  const pale = mix(full, channels(fade), startPaleness);
  const lapColour = (lap: number, angle: number) => {
    const sweep = laps[lap] ?? 360;
    const fraction = Math.min(1, Math.max(0, angle / sweep));
    return mix(pale, full, fraction ** fadeCurve);
  };
  // The colour at `angle` of every lap up to `last` that reaches it, blended in lap order.
  const at = (angle: number, last = laps.length - 1) => {
    let shade: Channels | null = null;
    for (let lap = 0; lap <= last; lap++) {
      if (angle > (laps[lap] ?? 0) + 1e-9) continue;
      const own = lapColour(lap, angle);
      shade = shade ? blend(shade, own, mode) : own;
    }
    return toHex(shade ?? pale);
  };
  const end = laps[0] ?? 0;
  const arcs: RingArc[] = [];
  for (let from = 0; from < end - 1e-9; from += arcDegrees) {
    const to = Math.min(from + arcDegrees, end);
    arcs.push({
      from,
      to: Math.min(to + arcOverlap, end),
      colour: at((from + to) / 2),
    });
  }
  const start =
    laps.length === 1 && end < 359.9
      ? { angle: 0, colour: toHex(lapColour(0, 0)) }
      : null;
  const ends = laps.flatMap((sweep, lap) =>
    sweep < 359.9 ? [{ angle: sweep, colour: at(sweep - 0.01, lap) }] : [],
  );
  return { start, arcs, ends, beyond };
}

/** A Food ring's centre-line radius and stroke width. */
export type RingTrack = { radius: number; width: number };

/**
 * The calorie (outer) and protein (inner) rings in a square `size` units
 * across. In a 200-unit box the calorie ring is 17 units wide, touching a
 * circle of radius 96; the protein ring is 0.85 times as wide, inside a gap
 * of 0.35 times the calorie ring's width, at least 4 units.
 */
export function foodRingTracks(size: number): {
  outer: RingTrack;
  inner: RingTrack;
} {
  const scale = size / 200;
  const width = 17;
  const gap = Math.max(4, width * 0.35);
  const outer = 96 - width / 2;
  const inner = outer - width - gap;
  return {
    outer: { radius: outer * scale, width: width * scale },
    inner: { radius: inner * scale, width: width * 0.85 * scale },
  };
}

/**
 * Whether the calorie total in the rings' centre keeps the calorie ring's
 * colour. Up to six digits it is large text, which needs 3:1. The iPhone
 * shrinks a total of seven digits or more to fit the centre, so both apps
 * give it the darker text shade, whatever the text size.
 */
export function centreTotalKeepsRingColour(total: number) {
  return Math.round(total) < 1_000_000;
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
export function ringFillDuration(ratio: number, maxLaps = ringMaxLaps) {
  return 900 + 400 * (Math.min(Math.max(ratio, 1), maxLaps) - 1);
}

/**
 * The ratio a ring filling toward `ratio` shows `elapsed` ms in, easing out
 * toward the laps it draws, then `ratio` itself once filled.
 */
export function ringFillAt(
  ratio: number,
  elapsed: number,
  maxLaps = ringMaxLaps,
) {
  const t = Math.min(
    Math.max(elapsed / ringFillDuration(ratio, maxLaps), 0),
    1,
  );
  return t >= 1 ? ratio : Math.min(ratio, maxLaps) * (1 - (1 - t) ** 3);
}
