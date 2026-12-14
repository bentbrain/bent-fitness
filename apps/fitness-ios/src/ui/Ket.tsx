import { NavigationContext } from "@react-navigation/native";
import { useContext, useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { createKetAnimation, ketHeldFrame, ketParts, ketView } from "@bent/fitness-contracts/ket-live";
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
 * makes it jump.
 */
export function Ket({
  expression = "default",
  size = 28,
  motion = false,
  continuous = false,
}: {
  expression?: KetExpression;
  size?: KetSize;
  motion?: boolean;
  continuous?: boolean;
}) {
  return motion ? (
    <LiveKet key={String(continuous)} expression={expression} size={size} continuous={continuous} />
  ) : (
    <Drawing frame={ketHeldFrame(expression)} size={size} testID={`ket-${expression}`} />
  );
}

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
        <G transform={ketView.origin}>
          {ketParts(frame, shut).map((part) => (
            <Path key={part.slot} d={part.d} transform={part.transform} fill={part.eye ? eyes : body} />
          ))}
        </G>
      </Svg>
    </View>
  );
}

function LiveKet({ expression, size, continuous }: { expression: KetExpression; size: KetSize; continuous: boolean }) {
  const allowed = useMotionAllowed();
  return allowed ? (
    <AnimatedKet expression={expression} size={size} continuous={continuous} />
  ) : (
    <Drawing frame={ketHeldFrame(expression)} size={size} testID={`ket-${expression}`} />
  );
}

function AnimatedKet({
  expression,
  size,
  continuous,
}: {
  expression: KetExpression;
  size: KetSize;
  continuous: boolean;
}) {
  const navigation = useContext(NavigationContext);
  const [animation] = useState(() => createKetAnimation(expression, { continuous }));
  const [drawn, setDrawn] = useState(() => ({ frame: animation.frame(), shut: 0 }));
  const wake = useRef<() => void>(undefined);

  useEffect(() => {
    animation.advance(performance.now());
    animation.go(expression);
    wake.current?.();
  }, [animation, expression]);

  useEffect(() => {
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function pause() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = undefined;
    }
    function paint(now: number) {
      frame = undefined;
      if (animation.advance(now)) setDrawn({ frame: animation.frame(), shut: animation.shut(now) });
      const wait = animation.idle(now);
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
      const visible = AppState.currentState === "active" && (navigation?.isFocused() ?? true);
      if (visible) frame = requestAnimationFrame(paint);
    }
    wake.current = updateActivity;
    const state = AppState.addEventListener("change", updateActivity);
    const focus = navigation?.addListener("focus", updateActivity);
    const blur = navigation?.addListener("blur", updateActivity);
    updateActivity();
    return () => {
      wake.current = undefined;
      pause();
      state.remove();
      focus?.();
      blur?.();
    };
  }, [animation, navigation]);

  return (
    <Drawing
      frame={drawn.frame}
      shut={drawn.shut}
      size={size}
      testID={`ket-live-${expression}`}
      onTouchStart={() => {
        animation.advance(performance.now());
        animation.pat();
        wake.current?.();
      }}
    />
  );
}
