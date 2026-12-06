import { ringArcPath, ringFillAt, ringFillDuration, ringLaps, ringPoint } from "@bent/fitness-contracts/food-rings";
import { useEffect, useId, useMemo, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import Svg, { Circle, Defs, Mask, Path, RadialGradient, Stop } from "react-native-svg";
import { useColor } from "../../ui/charts";
import { AppText } from "../../ui/Text";
import type { TextTone } from "../../ui/Text";
import { ringTextScale, useRingSize } from "../../ui/TotalsRing";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import type { daySummary } from "./meals";

const size = 148;
const centre = size / 2;
const outerStroke = 12;
const innerStroke = 10;
const outerRadius = (size - outerStroke) / 2;
// A 5 point gap separates the two rings.
const innerRadius = outerRadius - outerStroke / 2 - 5 - innerStroke / 2;

/** Blends two #rrggbb colours, `t` of the way from `a` to `b`. */
function mix(a: string | undefined, b: string | undefined, t: number) {
  const channels = (hex: string | undefined) =>
    hex && /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : null;
  const [x, y] = [channels(a), channels(b)];
  if (!x || !y) return a;
  return `#${x
    .map((v, i) =>
      Math.round(v + ((y[i] ?? v) - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * Milliseconds since the rings started filling. With Reduce Motion on, or
 * once every ring has filled, it is Infinity so the rings draw complete.
 * The rings fill once, when the screen opens.
 */
function useFillClock(longest: number) {
  const [elapsed, setElapsed] = useState(0);
  // Only the first reading matters: later totals draw without the fill.
  const [duration] = useState(longest);
  useEffect(() => {
    let active = true;
    let frame: number | undefined;
    const done = () => {
      if (active) setElapsed(Infinity);
    };
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!active) return;
      if (reduced) return done();
      const start = performance.now();
      const tick = (now: number) => {
        if (!active) return;
        if (now - start >= duration) return done();
        setElapsed(now - start);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, done);
    return () => {
      active = false;
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [duration]);
  return elapsed;
}

type Tones = {
  /** The first lap's colour. */
  lap: string | undefined;
  /** The tone the second lap starts from. */
  deep?: string | undefined;
  /** The third lap's pale line, which also lightens the second lap's tip. */
  pale?: string | undefined;
  opacity?: number;
};

/**
 * One ring from 12 o'clock over its faint track. Past the target it laps
 * over itself: the second lap starts a clear step deeper than the first and
 * deepens toward its end, where a slightly lighter round tip casts a soft
 * shadow onto the lap below. The third lap is a thin pale line along the middle of the
 * ring. Three laps at most; the legend carries anything beyond.
 */
function LapRing({
  radius,
  stroke,
  ratio,
  tones,
  track,
  shadow,
}: {
  radius: number;
  stroke: number;
  ratio: number;
  tones: Tones;
  track: string | undefined;
  shadow: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const laps = useMemo(() => ringLaps(ratio), [ratio]);
  const tone = (share: number) => mix(tones.deep, "#000000", share);
  const cap = laps.cap ? ringPoint(centre, radius, laps.cap.angle) : null;
  // The shadow falls just ahead of the tip, onto the lap below.
  const ahead = laps.cap
    ? ringPoint(centre, radius, laps.cap.angle + ((stroke * 0.55) / radius) * (180 / Math.PI))
    : null;
  return (
    <>
      <Circle cx={centre} cy={centre} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
      {laps.first >= 360 ? (
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={tones.lap}
          strokeOpacity={tones.opacity ?? 1}
          strokeWidth={stroke}
        />
      ) : laps.first > 0 ? (
        <Path
          d={ringArcPath(centre, radius, 0, laps.first)}
          fill="none"
          stroke={tones.lap}
          strokeOpacity={tones.opacity ?? 1}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
      ) : null}
      {laps.segments.map((segment, index) => (
        <Path
          key={index}
          d={ringArcPath(centre, radius, segment.from, segment.to)}
          fill="none"
          stroke={tone(segment.mix)}
          strokeWidth={stroke}
        />
      ))}
      {laps.cap && cap && ahead ? (
        <>
          <Defs>
            <RadialGradient id={`shadow${id}`}>
              <Stop offset="0" stopColor={shadow} stopOpacity={0.6} />
              <Stop offset="1" stopColor={shadow} stopOpacity={0} />
            </RadialGradient>
            <Mask id={`ring${id}`}>
              <Circle cx={centre} cy={centre} r={radius} fill="none" stroke="#ffffff" strokeWidth={stroke} />
            </Mask>
          </Defs>
          <Circle cx={ahead.x} cy={ahead.y} r={stroke * 1.1} fill={`url(#shadow${id})`} mask={`url(#ring${id})`} />
          <Circle cx={cap.x} cy={cap.y} r={stroke / 2} fill={mix(tone(laps.cap.mix), tones.pale, laps.cap.lift)} />
        </>
      ) : null}
      {laps.third && laps.third.sweep >= 360 ? (
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={tones.pale}
          strokeWidth={stroke * laps.third.width}
        />
      ) : laps.third ? (
        <Path
          d={ringArcPath(centre, radius, 0, laps.third.sweep)}
          fill="none"
          stroke={tones.pale}
          strokeWidth={stroke * laps.third.width}
          strokeLinecap="round"
        />
      ) : null}
    </>
  );
}

/** A legend entry: its ring's colour, name, and the amount against its target. */
function Entry({
  label,
  value,
  target,
  spoken,
  mark,
  tone,
  note,
  detail,
  testID,
}: {
  label: string;
  value: number;
  target: number | null;
  spoken: string;
  /** The ring's colour as a background class, or none for a nutrient without a ring. */
  mark?: string;
  tone: TextTone;
  /** How the amount reads against the target, such as "825 kcal over". */
  note?: { text: string; tone: TextTone };
  detail?: string;
  testID: string;
}) {
  return (
    <View className="gap-0.5" accessible accessibilityLabel={spoken} testID={testID}>
      <View className="flex-row items-center gap-1.5">
        {mark ? <View className={cn("h-1 w-3.5 rounded-full", mark)} /> : null}
        <AppText textRole="label" tone="muted">
          {label}
        </AppText>
      </View>
      <AppText numeric className="font-mono">
        <AppText textRole="headline" weight="bold" tone={tone} className="font-mono">
          {value}
        </AppText>
        {target === null ? null : (
          <AppText textRole="footnote" tone="muted" className="font-mono">
            {`  /  ${target}`}
          </AppText>
        )}
      </AppText>
      {note ? (
        <AppText textRole="caption" weight="semibold" tone={note.tone} testID={`${testID}-note`}>
          {note.text}
        </AppText>
      ) : null}
      {detail ? (
        <AppText textRole="caption" tone="muted">
          {detail}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * The day's kcal (outer ring) and protein (inner ring) against their
 * targets, with the kcal in the centre and a legend beside. Past a target a
 * ring laps over itself, and each legend entry says how far over it is.
 * Kcal over the target is a caution in the missed colour; protein that
 * reaches its target is good, in the done colour. Under the target both
 * rings stay neutral. The rings fill once when the screen opens, or draw
 * complete with Reduce Motion. Tracked nutrients follow in the legend.
 */
export function FoodRings({ summary }: { summary: ReturnType<typeof daySummary> }) {
  const large = useLargeText();
  const drawn = useRingSize(size);
  const color = {
    primary: useColor("--color-primary"),
    missed: {
      lap: useColor("--color-missed-lap"),
      deep: useColor("--color-missed-deep"),
      pale: useColor("--color-missed-pale"),
    },
    done: { lap: useColor("--color-done"), deep: undefined },
    doneOver: {
      lap: useColor("--color-done-lap"),
      deep: useColor("--color-done-deep"),
      pale: useColor("--color-done-pale"),
    },
    track: useColor("--color-border"),
    shadow: "#000000",
  };
  const { calories, protein, nutrients } = summary;
  const elapsed = useFillClock(
    Math.max(ringFillDuration(calories.status.ratio), ringFillDuration(protein.status.ratio)),
  );
  // Colours follow the final totals, so a ring never changes colour as it fills.
  const kcalTones: Tones = calories.status.state === "over" ? color.missed : { lap: color.primary };
  const proteinTones: Tones =
    protein.status.state === "over"
      ? color.doneOver
      : protein.status.state === "onTarget"
        ? color.done
        : { lap: color.primary, opacity: 0.55 };
  const ring = { track: color.track, shadow: color.shadow };
  return (
    <View className={cn("gap-5", large ? "flex-col items-center" : "flex-row items-center")} testID="food-totals">
      <View
        className="items-center justify-center"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="food-rings"
      >
        <Svg width={drawn} height={drawn} viewBox={`0 0 ${size} ${size}`}>
          <LapRing
            radius={outerRadius}
            stroke={outerStroke}
            ratio={ringFillAt(calories.status.ratio, elapsed)}
            tones={kcalTones}
            {...ring}
          />
          <LapRing
            radius={innerRadius}
            stroke={innerStroke}
            ratio={ringFillAt(protein.status.ratio, elapsed)}
            tones={proteinTones}
            {...ring}
          />
        </Svg>
        <View className="absolute inset-0 items-center justify-center">
          <AppText
            textRole="display"
            weight="bold"
            tone={calories.over ? "missed" : "default"}
            numeric
            className="font-mono"
            maxFontSizeMultiplier={ringTextScale}
          >
            {calories.value}
          </AppText>
          <AppText
            textRole="caption"
            weight={calories.over ? "semibold" : "regular"}
            tone={calories.over ? "missed" : "muted"}
            maxFontSizeMultiplier={ringTextScale}
            testID="food-rings-centre"
          >
            {calories.over ? `${calories.status.over} over` : `of ${calories.target}`}
          </AppText>
        </View>
      </View>
      <View className={cn("gap-3", large ? "self-stretch" : "flex-1")}>
        <Entry
          label="kcal"
          value={calories.value}
          target={calories.target}
          spoken={`Calories: ${calories.value} of ${calories.target} kcal. ${calories.note}.`}
          mark={calories.over ? "bg-missed" : "bg-primary"}
          tone={calories.over ? "missed" : "default"}
          note={{ text: calories.note, tone: calories.over ? "missed" : "muted" }}
          testID="food-calories"
        />
        <Entry
          label="Protein · g"
          value={protein.value}
          target={protein.target}
          spoken={`Protein: ${protein.value} of ${protein.target} g. ${protein.note}.`}
          mark={protein.reached ? "bg-done" : "bg-primary/55"}
          tone={protein.reached ? "done" : "default"}
          note={{ text: protein.note, tone: protein.reached ? "done" : "muted" }}
          testID="food-protein"
        />
        {nutrients.length ? (
          <View className="flex-row flex-wrap gap-x-5 gap-y-3" testID="food-nutrients">
            {nutrients.map((item) => (
              <Entry
                key={item.nutrient}
                label={`${item.label} · g`}
                value={item.value}
                target={item.target}
                spoken={[
                  `${item.label}: ${item.value} g${item.target === null ? ", no target" : ` of ${item.target} g`}`,
                  item.note,
                  item.coverage,
                ]
                  .filter(Boolean)
                  .join(". ")
                  .concat(".")}
                tone={item.tone}
                detail={item.coverage}
                testID={`food-${item.nutrient}`}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
