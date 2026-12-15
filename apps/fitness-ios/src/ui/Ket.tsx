import { NavigationContext } from "@react-navigation/native";
import { memo, useContext, useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { createKetHeading, ketHeldFrame, ketParts, ketView } from "@bent/fitness-contracts/ket-live";
import type { KetFrame } from "@bent/fitness-contracts/ket-live";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import { useColor } from "./charts";
import { useMotionAllowed } from "./motion";
import { cn } from "./utils";

/** Bounce's sizes in points, each with its size class. */
const sizes = {
  24: "size-6",
  28: "size-7",
  36: "size-9",
  40: "size-10",
  44: "size-11",
  48: "size-12",
  68: "size-17",
  104: "size-26",
  112: "size-28",
  148: "size-37",
} as const;
export type KetSize = keyof typeof sizes;

/**
 * Bounce, the byo.fitness runner. Decorative artwork: the surrounding labels
 * carry the state and action. With `motion`, Bounce moves between poses
 * through its drawn actions and blinks, unless Reduce Motion is on; a tap
 * makes it jump. A page title passes its `visit`, and `active={false}` while
 * another title of the same page shows the visit.
 */
export function Ket({
  expression = "default",
  size = 28,
  motion = false,
  visit,
  active = true,
}: {
  expression?: KetExpression;
  size?: KetSize;
  motion?: boolean;
  visit?: symbol;
  active?: boolean;
}) {
  return motion ? (
    <LiveKet expression={expression} size={size} visit={visit} active={active} />
  ) : (
    <Drawing frame={ketHeldFrame(expression)} size={size} testID={`ket-${expression}`} />
  );
}

/** An SVG matrix for `translate(x y) rotate(angle)`, so each frame skips string parsing. */
function placement(x: number, y: number, angle: number): [number, number, number, number, number, number] {
  const turn = (angle * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return [cos, sin, -sin, cos, x, y];
}

/** One drawing of the rig. Parts that keep their place skip the update. */
const Part = memo(function Part({
  d,
  x,
  y,
  angle,
  fill,
}: {
  d: string;
  x: number;
  y: number;
  angle: number;
  fill: string | undefined;
}) {
  return <Path d={d} transform={placement(x, y, angle)} fill={fill} />;
});

function Drawing({
  frame,
  shut = 0,
  size,
  testID,
  onTouchStart,
}: {
  frame: KetFrame;
  shut?: number;
  size: KetSize;
  testID: string;
  onTouchStart?: () => void;
}) {
  const body = useColor("--color-primary");
  const eyes = useColor("--color-primary-foreground");
  return (
    <View className={cn("shrink-0", sizes[size])} accessible={false} testID={testID} onTouchStart={onTouchStart}>
      <Svg width={size} height={size} viewBox={`0 0 ${ketView.size} ${ketView.size}`}>
        <G transform={origin}>
          {ketParts(frame, shut).map((part) => (
            <Part key={part.slot} d={part.d} x={part.x} y={part.y} angle={part.angle} fill={part.eye ? eyes : body} />
          ))}
        </G>
      </Svg>
    </View>
  );
}

const [a, b, c, d, e, f] = ketView.matrix;
const origin: [number, number, number, number, number, number] = [a, b, c, d, e, f];

function LiveKet({
  expression,
  size,
  visit,
  active,
}: {
  expression: KetExpression;
  size: KetSize;
  visit?: symbol;
  active: boolean;
}) {
  const allowed = useMotionAllowed();
  return allowed ? (
    <AnimatedKet expression={expression} size={size} visit={visit} active={active} />
  ) : (
    <Drawing frame={ketHeldFrame(expression)} size={size} testID={`ket-${expression}`} />
  );
}

function AnimatedKet({
  expression,
  size,
  visit,
  active,
}: {
  expression: KetExpression;
  size: KetSize;
  visit?: symbol;
  active: boolean;
}) {
  const navigation = useContext(NavigationContext);
  // The drawing stays mounted between visits: native tabs show the page
  // before the focus event arrives, so a visit continues what's on screen.
  const [heading] = useState(() => createKetHeading(expression, { visit }));
  const [drawn, setDrawn] = useState(() => ({ frame: heading.frame(), shut: 0 }));
  const wake = useRef<() => void>(undefined);

  useEffect(() => {
    heading.go(expression, performance.now());
    wake.current?.();
  }, [heading, expression]);

  useEffect(() => {
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function pause() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = undefined;
    }
    function redraw(now: number) {
      setDrawn({ frame: heading.frame(), shut: heading.shut(now) });
    }
    function paint(now: number) {
      frame = undefined;
      if (heading.advance(now)) redraw(now);
      const wait = heading.idle(now);
      // Between blinks, sleep instead of drawing frames that don't change.
      if (wait > 100)
        timer = setTimeout(() => {
          timer = undefined;
          frame = requestAnimationFrame(paint);
        }, wait - 50);
      else frame = requestAnimationFrame(paint);
    }
    function updateActivity() {
      pause();
      const visible = active && AppState.currentState === "active" && (navigation?.isFocused() ?? true);
      if (!visible) return heading.hide();
      heading.show(visit);
      frame = requestAnimationFrame(paint);
    }
    wake.current = updateActivity;
    const stopFollowing = heading.follow(() => redraw(performance.now()));
    const state = AppState.addEventListener("change", updateActivity);
    const focus = navigation?.addListener("focus", updateActivity);
    const blur = navigation?.addListener("blur", updateActivity);
    updateActivity();
    return () => {
      wake.current = undefined;
      pause();
      heading.hide();
      stopFollowing();
      state.remove();
      focus?.();
      blur?.();
    };
  }, [heading, navigation, visit, active]);

  return (
    <Drawing
      frame={drawn.frame}
      shut={drawn.shut}
      size={size}
      testID={`ket-live-${expression}`}
      onTouchStart={() => {
        heading.pat(performance.now());
        wake.current?.();
      }}
    />
  );
}
