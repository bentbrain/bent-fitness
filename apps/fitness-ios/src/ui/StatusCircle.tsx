import { planStateLabel, planStateTones } from "@bent/fitness-contracts/logbook";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";
import { withUniwind } from "uniwind";
import { useColor } from "./charts";
import { useMotionAllowed } from "./motion";

const AnimatedView = withUniwind(Animated.View);

const sizeClass = { 16: "size-4", 20: "size-5", 24: "size-6" } as const;

const toneColor = {
  muted: "--color-foreground-muted",
  emphasis: "--color-primary",
  done: "--color-done",
  missed: "--color-missed",
} as const;

const surfaceColor = {
  card: "--color-card",
  screen: "--color-screen",
  volt: "--color-volt",
} as const;

/** The in-progress ring turns once every 8 seconds, and holds still with Reduce Motion on. */
function useTurn(active: boolean) {
  const motion = useMotionAllowed();
  const turn = useRef(new Animated.Value(0)).current;
  const spinning = active && motion;
  useEffect(() => {
    if (!spinning) {
      turn.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: 8000, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [spinning, turn]);
  return spinning ? turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) : null;
}

/**
 * The Logbook status circle: one shape per state, so it reads without
 * colour. Planned is an empty circle, in progress a dashed one that turns
 * slowly, done has a centre dot, not recorded is struck through, skipped
 * has a bar and a rest day is a dash. `added` puts a plus badge at the top
 * right, knocked out of `surface`. `session` draws the circle in that
 * session's colour instead of the state's. On a volt surface every state
 * draws in ink. The circle is an image labelled with the words it replaces; pass
 * `hidden` when the row's own label already says the state.
 */
export function StatusCircle({
  state,
  added = false,
  size = 20,
  surface = "card",
  label,
  hidden = false,
  session,
  testID,
}: {
  state: PlanState;
  added?: boolean;
  size?: 16 | 20 | 24;
  surface?: keyof typeof surfaceColor;
  label?: string;
  hidden?: boolean;
  session?: SessionKind;
  testID?: string;
}) {
  const onVolt = surface === "volt";
  const color = useColor(
    onVolt
      ? "--color-volt-foreground"
      : session
        ? (`--color-session-${session}` as const)
        : toneColor[planStateTones[state]],
  );
  const knockout = useColor(surfaceColor[surface]);
  const rotate = useTurn(state === "inProgress");
  const ring = <Circle cx={8} cy={8} r={6.25} fill="none" stroke={color} strokeWidth={1.5} />;
  const line = (d: string, width = 1.5) => (
    <Path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
  );
  const body = {
    planned: ring,
    inProgress: null,
    done: (
      <>
        {ring}
        <Circle cx={8} cy={8} r={3} fill={color} />
      </>
    ),
    notRecorded: (
      <>
        {ring}
        {line("M3.6 12.4 12.4 3.6")}
      </>
    ),
    skipped: (
      <>
        {ring}
        {line("M5 8h6")}
      </>
    ),
    rest: line("M5.25 8h5.5", 1.75),
  }[state];
  const accessibility = hidden
    ? ({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const)
    : ({
        accessible: true,
        accessibilityRole: "image",
        accessibilityLabel: label ?? planStateLabel(state, added),
      } as const);
  return (
    <View data-slot="status-circle" testID={testID} className="shrink-0" {...accessibility}>
      <View className={`relative ${sizeClass[size]}`}>
        {state === "inProgress" ? (
          <AnimatedView
            className="absolute inset-0"
            // eslint-disable-next-line no-restricted-syntax -- the turn is an animated value.
            style={rotate ? { transform: [{ rotate }] } : undefined}
          >
            <Svg width={size} height={size} viewBox="0 0 16 16">
              <Circle
                cx={8}
                cy={8}
                r={6.25}
                fill="none"
                stroke={color}
                strokeWidth={1.75}
                strokeDasharray="2.6 2.31"
                strokeLinecap="butt"
              />
            </Svg>
          </AnimatedView>
        ) : (
          <Svg width={size} height={size} viewBox="0 0 16 16">
            <G>{body}</G>
          </Svg>
        )}
        {added ? (
          <View className="absolute inset-0">
            <Svg width={size} height={size} viewBox="0 0 16 16">
              {/* The spec's badge, moved in by half a unit so the view doesn't clip it. */}
              <Circle cx={12.9} cy={3.1} r={3.1} fill={knockout} />
              <Path d="M12.9 1.5v3.2M11.3 3.1h3.2" stroke={color} strokeWidth={1.35} strokeLinecap="round" />
            </Svg>
          </View>
        ) : null}
      </View>
    </View>
  );
}
