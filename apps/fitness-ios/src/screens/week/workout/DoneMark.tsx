import { useEffect, useLayoutEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { useColor } from "../../../ui/charts";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The ring's length in the 16-unit view box. */
const ring = 2 * Math.PI * 6.25;
const draw = Easing.bezier(0.2, 0.8, 0.2, 1);
const pop = Easing.bezier(0.34, 1.56, 0.64, 1);

/**
 * The Done status circle as a set is marked done: the ring draws closed
 * from 12 o'clock over 240 ms, then the dot pops from nothing to 1.3 times
 * its size and settles, starting at 180 ms. With Reduce Motion the dot
 * fades in over 120 ms and the ring is already closed. It plays once each
 * time `play` changes to a new number; 0 shows the circle at rest.
 * `motion` comes from the screen, which has read Reduce Motion by the time
 * a set is marked. The row's own label says the state, so the circle is
 * hidden from VoiceOver.
 */
export function DoneMark({ play, motion, size = 20 }: { play: number; motion: boolean; size?: 16 | 20 | 24 }) {
  const color = useColor("--color-done");
  // A mark that mounts to play starts empty, so it never shows complete first.
  const drawn = useRef(new Animated.Value(play && motion ? 0 : 1)).current;
  const dot = useRef(new Animated.Value(play && motion ? 0 : 1)).current;
  const fade = useRef(new Animated.Value(play && !motion ? 0 : 1)).current;
  // It plays for a new `play` only, not again when Reduce Motion changes.
  const motionNow = useRef(motion);
  useLayoutEffect(() => {
    motionNow.current = motion;
  });
  useEffect(() => {
    if (play === 0) return;
    if (!motionNow.current) {
      drawn.setValue(1);
      dot.setValue(1);
      fade.setValue(0);
      Animated.timing(fade, { toValue: 1, duration: 120, useNativeDriver: false }).start();
      return;
    }
    drawn.setValue(0);
    dot.setValue(0);
    fade.setValue(1);
    Animated.parallel([
      Animated.timing(drawn, { toValue: 1, duration: 240, easing: draw, useNativeDriver: false }),
      Animated.sequence([
        Animated.delay(180),
        Animated.timing(dot, { toValue: 1.3, duration: 160, easing: pop, useNativeDriver: false }),
        Animated.timing(dot, { toValue: 1, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      ]),
    ]).start();
  }, [play, drawn, dot, fade]);
  return (
    <View
      data-slot="done-mark"
      className="shrink-0"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox="0 0 16 16">
        <G rotation={-90} origin="8, 8">
          <AnimatedCircle
            cx={8}
            cy={8}
            r={6.25}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeDasharray={`${ring} ${ring}`}
            strokeDashoffset={drawn.interpolate({ inputRange: [0, 1], outputRange: [ring, 0] })}
          />
        </G>
        <AnimatedCircle
          cx={8}
          cy={8}
          r={dot.interpolate({ inputRange: [0, 1.3], outputRange: [0, 3.9] })}
          fill={color}
          opacity={fade}
        />
      </Svg>
    </View>
  );
}
