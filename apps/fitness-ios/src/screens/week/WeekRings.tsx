import { completedActivity, formatShortDate, totals } from "@bent/fitness-contracts/domain";
import { weekCopy, weekRings } from "@bent/fitness-contracts/week";
import { Pressable, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { useColor } from "../../ui/charts";
import { haptic } from "../../ui/haptics";
import { AppText } from "../../ui/Text";
import { ringTextScale, TotalsRing, useRingSize } from "../../ui/TotalsRing";
import { activeWorkout } from "./logic";
import { useWeekNavigation } from "./navigation";

const size = 52;
const stroke = 6;

/** The day's food as one arc in the emphasis colour, with the kcal in the centre. */
function FoodArc({ calories, target }: { calories: number; target: number }) {
  const emphasis = useColor("--color-primary");
  const track = useColor("--color-border");
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = target > 0 ? Math.min(1, calories / target) : 0;
  // Grows with Larger Text, like the totals rings, so the kcal fits.
  const drawn = useRingSize(size);
  return (
    <View className="items-center justify-center">
      <Svg width={drawn} height={drawn} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
        {share > 0 ? (
          // The arc starts at 12 o'clock.
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={emphasis}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${share * circumference} ${circumference}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <AppText textRole="micro" weight="semibold" numeric maxFontSizeMultiplier={ringTextScale}>
          {Math.round(calories)}
        </AppText>
      </View>
    </View>
  );
}

function RingName({ children }: { children: string }) {
  return (
    <AppText
      textRole="label"
      weight="medium"
      tone="secondary"
      className="mt-1.5"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {children}
    </AppText>
  );
}

/**
 * The week's totals as rings: strength and runs with one segment per
 * session in its colour, and the selected day's food as an arc that opens Food.
 */
export function WeekRings({ monday }: { monday: string }) {
  const { settings, sync, today, date } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const { strength, runs } = weekRings(
    settings,
    completedActivity(sync.records),
    monday,
    today,
    activeWorkout(sync.records)?.data,
  );
  const food = totals(sync.records, date);
  const foodLabel = `Food ${date === today ? "today" : formatShortDate(date)}: ${Math.round(food.calories)} of ${settings.calories} kcal, ${Math.round(food.protein)} of ${settings.protein} g protein`;
  return (
    <View className="flex-row flex-wrap justify-around gap-y-3 pt-1" testID="week-totals">
      <View className="items-center">
        <TotalsRing
          title={weekCopy.strength}
          segments={strength}
          size={size}
          stroke={stroke}
          testID="week-ring-strength"
        />
        <RingName>{weekCopy.strength}</RingName>
      </View>
      <View className="items-center">
        <TotalsRing title={weekCopy.runs} segments={runs} size={size} stroke={stroke} testID="week-ring-runs" />
        <RingName>{weekCopy.runs}</RingName>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={foodLabel}
        accessibilityHint="Opens Food."
        onPress={() => {
          haptic("selection");
          navigation.navigate("FoodTab", { screen: "Food" });
        }}
        className="items-center active:opacity-70"
        testID="week-food"
      >
        <FoodArc calories={food.calories} target={settings.calories} />
        <RingName>{weekCopy.kcal}</RingName>
      </Pressable>
    </View>
  );
}
