import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useColor } from "../../ui/charts";
import { AppText } from "../../ui/Text";
import type { TextTone } from "../../ui/Text";
import { ringTextScale, useRingSize } from "../../ui/TotalsRing";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import type { daySummary } from "./meals";

const size = 148;
const outerStroke = 12;
const innerStroke = 10;
const outerRadius = (size - outerStroke) / 2;
// A 5 point gap separates the two rings.
const innerRadius = outerRadius - outerStroke / 2 - 5 - innerStroke / 2;

/** One ring from 12 o'clock, over its faint track. */
function Arc({
  radius,
  stroke,
  share,
  color,
  opacity,
  track,
}: {
  radius: number;
  stroke: number;
  share: number;
  color: string | undefined;
  opacity: number;
  track: string | undefined;
}) {
  const circumference = 2 * Math.PI * radius;
  const centre = size / 2;
  return (
    <>
      <Circle cx={centre} cy={centre} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
      {share > 0 ? (
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={color}
          strokeOpacity={opacity}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${share * circumference} ${circumference}`}
          transform={`rotate(-90 ${centre} ${centre})`}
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
 * targets, with the kcal in the centre and a legend beside. Kcal over the
 * target turns the missed colour, and protein that reaches its target turns
 * the done colour. Tracked nutrients follow in the legend.
 */
export function FoodRings({ summary }: { summary: ReturnType<typeof daySummary> }) {
  const large = useLargeText();
  const drawn = useRingSize(size);
  const emphasis = useColor("--color-primary");
  const missed = useColor("--color-missed");
  const done = useColor("--color-done");
  const track = useColor("--color-border");
  const { calories, protein, nutrients } = summary;
  return (
    <View className={cn("gap-5", large ? "flex-col items-center" : "flex-row items-center")} testID="food-totals">
      <View
        className="items-center justify-center"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="food-rings"
      >
        <Svg width={drawn} height={drawn} viewBox={`0 0 ${size} ${size}`}>
          <Arc
            radius={outerRadius}
            stroke={outerStroke}
            share={calories.progress}
            color={calories.over ? missed : emphasis}
            opacity={1}
            track={track}
          />
          <Arc
            radius={innerRadius}
            stroke={innerStroke}
            share={protein.progress}
            color={protein.reached ? done : emphasis}
            opacity={protein.reached ? 1 : 0.55}
            track={track}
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
          <AppText textRole="caption" tone="muted" maxFontSizeMultiplier={ringTextScale}>
            {`of ${calories.target}`}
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
          testID="food-calories"
        />
        <Entry
          label="Protein · g"
          value={protein.value}
          target={protein.target}
          spoken={`Protein: ${protein.value} of ${protein.target} g. ${protein.note}.`}
          mark={protein.reached ? "bg-done" : "bg-primary/55"}
          tone={protein.reached ? "done" : "default"}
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
