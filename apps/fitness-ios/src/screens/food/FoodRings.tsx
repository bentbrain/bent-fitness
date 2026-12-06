import {
  centreTotalKeepsRingColour,
  foodRingTracks,
  ringArcPath,
  ringFillAt,
  ringFillDuration,
  ringLaps,
  ringPoint,
} from "@bent/fitness-contracts/food-rings";
import type { TargetStatus } from "@bent/fitness-contracts/food-rings";
import { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, useColorScheme, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useColor } from "../../ui/charts";
import { AppText } from "../../ui/Text";
import type { TextTone } from "../../ui/Text";
import { ringTextScale, useRingSize } from "../../ui/TotalsRing";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import type { daySummary } from "./meals";

const size = 148;
const centre = size / 2;
const tracks = foodRingTracks(size);
// The centre total and its caption fit a box this share of the ring across, so they
// stay inside the protein ring's opening with room at the corners.
const centreWidth = (0.8 * 2 * (tracks.inner.radius - tracks.inner.width / 2)) / size;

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

/** A Food ring's colour, as a text tone, a mark class and its colour token. */
type RingColour = "kcal" | "kcalOver" | "protein" | "proteinReached";

/** Small text in a shade of each ring's colour that meets 4.5:1; large text keeps the ring's colour. */
const ringText: Record<RingColour, TextTone> = {
  kcal: "kcalText",
  kcalOver: "kcalOverText",
  protein: "protein",
  proteinReached: "proteinReached",
};

const ringMark: Record<RingColour, string> = {
  kcal: "bg-kcal",
  kcalOver: "bg-kcal-over",
  protein: "bg-protein",
  proteinReached: "bg-protein-reached",
};

/** The calorie ring's colour: blue up to the target, rose once over it. */
function kcalColour(status: TargetStatus): RingColour {
  return status.state === "over" ? "kcalOver" : "kcal";
}

/** The protein ring's colour: green, a brighter green in dark mode once reached. */
function proteinColour(status: TargetStatus): RingColour {
  return status.state === "under" ? "protein" : "proteinReached";
}

/**
 * One ring from 12 o'clock over its faint track. Each lap fades from a pale
 * start to full colour at its round end, and laps blend where they overlap:
 * multiplied in light mode and screened in dark mode. The colours come from
 * `ringLaps`, so the website draws the same ones. Four laps at most; the
 * legend carries anything beyond.
 */
function LapRing({
  radius,
  width,
  ratio,
  colour,
  fade,
  dark,
  track,
}: {
  radius: number;
  width: number;
  ratio: number;
  colour: string | undefined;
  fade: string | undefined;
  dark: boolean;
  track: string | undefined;
}) {
  const laps = useMemo(
    () => (colour && fade ? ringLaps(ratio, { colour, fade, mode: dark ? "dark" : "light" }) : null),
    [ratio, colour, fade, dark],
  );
  const start = laps?.start ? ringPoint(centre, radius, laps.start.angle) : null;
  return (
    <>
      <Circle cx={centre} cy={centre} r={radius} fill="none" stroke={track} strokeWidth={width} />
      {laps?.start && start ? <Circle cx={start.x} cy={start.y} r={width / 2} fill={laps.start.colour} /> : null}
      {laps?.arcs.map((arc, index) => (
        <Path
          key={index}
          d={ringArcPath(centre, radius, arc.from, arc.to)}
          fill="none"
          stroke={arc.colour}
          strokeWidth={width}
        />
      ))}
      {laps?.ends.map((end, index) => {
        const { x, y } = ringPoint(centre, radius, end.angle);
        return <Circle key={index} cx={x} cy={y} r={width / 2} fill={end.colour} />;
      })}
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
 * Kcal is blue up to the target and rose once over it; protein is green.
 * The rings fill once when the screen opens, or draw complete with Reduce
 * Motion. Tracked nutrients follow in the legend.
 */
export function FoodRings({ summary }: { summary: ReturnType<typeof daySummary> }) {
  const large = useLargeText();
  const drawn = useRingSize(size);
  const dark = useColorScheme() === "dark";
  const color = {
    kcal: useColor("--color-kcal"),
    kcalOver: useColor("--color-kcal-over"),
    protein: useColor("--color-protein"),
    proteinReached: useColor("--color-protein-reached"),
    fade: useColor("--color-ring-fade"),
    track: useColor("--color-border"),
  };
  const { calories, protein, nutrients } = summary;
  const elapsed = useFillClock(
    Math.max(ringFillDuration(calories.status.ratio), ringFillDuration(protein.status.ratio)),
  );
  // Colours follow the final totals, so a ring never changes colour as it fills.
  const kcal = kcalColour(calories.status);
  const proteinTone = proteinColour(protein.status);
  const ring = { fade: color.fade, dark, track: color.track };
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
            {...tracks.outer}
            ratio={ringFillAt(calories.status.ratio, elapsed)}
            colour={color[kcal]}
            {...ring}
          />
          <LapRing
            {...tracks.inner}
            ratio={ringFillAt(protein.status.ratio, elapsed)}
            colour={color[proteinTone]}
            {...ring}
          />
        </Svg>
        <View className="absolute inset-0 items-center justify-center">
          <View
            className="items-center"
            // eslint-disable-next-line no-restricted-syntax -- the width follows the ring's drawn size, which grows with the text size.
            style={{ width: drawn * centreWidth }}
          >
            <AppText
              textRole="display"
              weight="bold"
              tone={centreTotalKeepsRingColour(calories.value) ? kcal : ringText[kcal]}
              numeric
              className="font-mono"
              maxFontSizeMultiplier={ringTextScale}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.5}
            >
              {calories.value}
            </AppText>
            <AppText
              textRole="caption"
              weight={calories.over ? "semibold" : "regular"}
              tone={calories.over ? ringText[kcal] : "muted"}
              maxFontSizeMultiplier={ringTextScale}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.5}
              testID="food-rings-centre"
            >
              {calories.over ? `${calories.status.over} over` : `of ${calories.target}`}
            </AppText>
          </View>
        </View>
      </View>
      <View className={cn("gap-3", large ? "self-stretch" : "flex-1")}>
        <Entry
          label="kcal"
          value={calories.value}
          target={calories.target}
          spoken={`Calories: ${calories.value} of ${calories.target} kcal. ${calories.note}.`}
          mark={ringMark[kcal]}
          tone={ringText[kcal]}
          note={{ text: calories.note, tone: ringText[kcal] }}
          testID="food-calories"
        />
        <Entry
          label="Protein · g"
          value={protein.value}
          target={protein.target}
          spoken={`Protein: ${protein.value} of ${protein.target} g. ${protein.note}.`}
          mark={ringMark[proteinTone]}
          tone={ringText[proteinTone]}
          note={{ text: protein.note, tone: ringText[proteinTone] }}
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
