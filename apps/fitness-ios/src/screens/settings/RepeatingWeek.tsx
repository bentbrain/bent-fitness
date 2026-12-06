import type { SessionKind } from "@bent/fitness-contracts/logbook";
import type { Settings } from "@bent/fitness-contracts/domain";
import { Pressable, View } from "react-native";
import Svg, { ClipPath, Defs, G, Polygon, Rect } from "react-native-svg";
import { useColor } from "../../ui/charts";
import { haptic } from "../../ui/haptics";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { repeatingWeek } from "@bent/fitness-contracts/repeating-week";
import type { RepeatingDay } from "@bent/fitness-contracts/repeating-week";

function useSessionColors(): Record<SessionKind, string | undefined> {
  return {
    a: useColor("--color-session-a"),
    b: useColor("--color-session-b"),
    c: useColor("--color-session-c"),
    run: useColor("--color-session-run"),
    other: useColor("--color-session-other"),
  };
}

/**
 * A 20-point cell split diagonally, from the bottom left to the top right,
 * into one band per session: the first fills the top left.
 */
function SplitCell({ kinds }: { kinds: SessionKind[] }) {
  const colors = useSessionColors();
  const size = 20;
  const span = (size * 2) / kinds.length;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <ClipPath id="repeating-week-cell">
          {/* rounded-md, as the plain cell. */}
          <Rect width={size} height={size} rx={6} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#repeating-week-cell)">
        {kinds.map((kind, index) => {
          const from = span * index;
          const to = span * (index + 1);
          return <Polygon key={kind} points={`${from},0 ${to},0 0,${to} 0,${from}`} fill={colors[kind]} />;
        })}
      </G>
    </Svg>
  );
}

function DayCell({ day }: { day: RepeatingDay }) {
  if (day.type === "rest") return <StatusCircle state="rest" size={20} hidden />;
  // Routines past the third share one colour, so a day draws each colour once.
  const [first = "other", ...rest] = [...new Set(day.sessions.map(({ kind }) => kind))];
  if (!rest.length) return <SessionSwatch kind={first} size="cell" />;
  return <SplitCell kinds={[first, ...rest]} />;
}

/**
 * The repeating week drawn as seven cells: each day's session colour, a
 * day whose routine alternates split diagonally in both colours, and a
 * dash for rest. It reads as one sentence, such as "Mon, Strength A and
 * Strength B; Tue, Run; …". With `onPress` the whole card opens the
 * repeating week; `caption` adds a line under the cells.
 */
export function RepeatingWeek({
  settings,
  onPress,
  caption,
  className,
  testID,
}: {
  settings: Settings;
  onPress?: () => void;
  caption?: string;
  className?: string;
  testID?: string;
}) {
  const days = repeatingWeek(settings);
  const large = useLargeText();
  const label = `Repeating week: ${days.map((day) => day.label).join("; ")}`;
  const content = (
    <>
      <View className={cn("flex-row gap-1.5", large && "flex-wrap")}>
        {days.map((day) => (
          <View
            key={day.weekday}
            className={cn(
              "items-center gap-2 rounded-xl bg-card-alt py-2.5 border-continuous",
              large ? "basis-[30%]" : "flex-1",
            )}
            testID={`repeating-week-${day.weekday.toLowerCase()}`}
          >
            <AppText
              textRole="micro"
              weight="bold"
              tone="muted"
              className="tracking-wide uppercase"
              numberOfLines={1}
              maxFontSizeMultiplier={1.8}
            >
              {day.weekday}
            </AppText>
            <View className="size-5 items-center justify-center">
              <DayCell day={day} />
            </View>
          </View>
        ))}
      </View>
      {caption ? (
        <AppText textRole="footnote" tone="muted" className="px-1">
          {caption}
        </AppText>
      ) : null}
    </>
  );
  const surface = "gap-3 rounded-group border border-border bg-grouped-card p-3 border-continuous";
  if (!onPress)
    return (
      <View
        data-slot="repeating-week"
        className={cn(surface, className)}
        accessible
        accessibilityLabel={label}
        testID={testID}
      >
        {content}
      </View>
    );
  return (
    <Pressable
      data-slot="repeating-week"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the repeating week"
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className={cn(surface, "active:bg-card-alt", className)}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}
