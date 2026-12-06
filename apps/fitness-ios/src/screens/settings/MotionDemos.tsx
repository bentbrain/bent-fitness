import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Animated, Easing, LayoutAnimation, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";
import { Button } from "../../ui/Button";
import { useColor } from "../../ui/charts";
import { haptic } from "../../ui/haptics";
import { useMotionAllowed } from "../../ui/motion";
import { useLargeText } from "../../ui/textSize";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { cn } from "../../ui/utils";

const AnimatedView = withUniwind(Animated.View);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The status circle's ring as a path from 12 o'clock, clockwise, so it can draw closed. */
const ring = "M8 1.75a6.25 6.25 0 1 1 0 12.5a6.25 6.25 0 1 1 0-12.5";

/** One motion with its name, what moves, what Reduce Motion does instead, and a live demo. */
function Demo({
  title,
  moves,
  reduced,
  onReplay,
  children,
  testID,
}: {
  title: string;
  moves: string;
  reduced: string;
  onReplay?: () => void;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <View
      data-slot="motion-demo"
      className="gap-3 rounded-group border border-border bg-grouped-card p-4 border-continuous"
      testID={testID}
    >
      <View className="gap-1">
        <AppText weight="semibold" accessibilityRole="header">
          {title}
        </AppText>
        <AppText textRole="footnote" tone="muted">
          {moves}
        </AppText>
        <AppText textRole="footnote" tone="muted">
          {`Reduce Motion: ${reduced}`}
        </AppText>
      </View>
      <View
        className="min-h-11 justify-center"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {children}
      </View>
      {onReplay ? (
        <Button
          label="Replay"
          accessibilityLabel={`Replay ${title.toLowerCase()}`}
          icon="arrow.counterclockwise"
          tone="secondary"
          size="compact"
          className="self-start"
          onPress={onReplay}
          testID={testID ? `${testID}-replay` : undefined}
        />
      ) : null}
    </View>
  );
}

/** Each replay counts up, so a demo keyed on it starts again from its first frame. */
function useReplay() {
  const [count, setCount] = useState(0);
  return [count, () => setCount((value) => value + 1)] as const;
}

/**
 * Whether a replay still owes its haptic. A demo remounts when Reduce
 * Motion changes, and the replay it shows has already tapped.
 */
function useFirstPlay() {
  const played = useRef(new Set<string>());
  return useCallback((key: string) => {
    if (played.current.has(key)) return false;
    played.current.add(key);
    return true;
  }, []);
}

/** The sheet's Start button. */
function StartChip({ className }: { className?: string }) {
  return (
    <View className={cn("rounded-full bg-volt px-3 py-1.5", className)}>
      <AppText textRole="footnote" weight="semibold" tone="onVolt">
        Start
      </AppText>
    </View>
  );
}

/** The day's content rises 10 points and fades in; with Reduce Motion it fades in over 120 ms. */
function OpenDay({ motion }: { motion: boolean }) {
  const rise = useRef(new Animated.Value(motion ? 10 : 0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motion) {
      Animated.timing(fade, { toValue: 1, duration: 120, easing: Easing.linear, useNativeDriver: true }).start();
      return;
    }
    Animated.parallel([
      Animated.spring(rise, { toValue: 0, damping: 18, stiffness: 240, mass: 1, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [motion, fade, rise]);
  return (
    <AnimatedView
      className="flex-row items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 border-continuous"
      // eslint-disable-next-line no-restricted-syntax -- the rise and fade are animated values.
      style={{ opacity: fade, transform: [{ translateY: rise }] }}
    >
      <SessionSwatch kind="b" />
      <AppText weight="bold" className="shrink">
        Strength B
      </AppText>
      <StatusCircle state="planned" size={20} hidden />
    </AnimatedView>
  );
}

/** The Week sheet snaps between one row and the day's plan with a spring; with Reduce Motion it changes at once. */
function SheetSnap({ motion, replay }: { motion: boolean; replay: number }) {
  const [expanded, setExpanded] = useState(false);
  const large = useLargeText();
  const played = useRef(replay);
  useEffect(() => {
    // Only Replay snaps the sheet, not opening the screen.
    if (played.current === replay) return;
    played.current = replay;
    const snap = (next: boolean) => {
      if (motion)
        LayoutAnimation.configureNext({
          duration: 380,
          update: { type: LayoutAnimation.Types.spring, springDamping: 0.68 },
          create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
          delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        });
      setExpanded(next);
    };
    snap(true);
    const back = setTimeout(() => snap(false), 1200);
    return () => {
      // A replay cut short, such as by a Reduce Motion change, leaves the sheet as one row.
      clearTimeout(back);
      setExpanded(false);
    };
  }, [replay, motion]);
  return (
    <View className="overflow-hidden rounded-t-[18px] border border-b-0 border-border bg-card px-3 pt-1.5 pb-3 border-continuous">
      <View className="mb-2 h-1 w-7 self-center rounded-full bg-border-strong" />
      <View className="flex-row items-center gap-2.5">
        <SessionSwatch kind="b" size="bar" className="h-auto min-h-8 self-stretch" />
        <View className="flex-1 gap-0.5">
          {expanded ? (
            <AppText textRole="footnote" tone="muted">
              Fri 4 Dec
            </AppText>
          ) : null}
          <View className="flex-row flex-wrap items-center gap-1.5">
            <AppText
              weight="bold"
              className={cn("shrink", expanded && "text-[22px] leading-[26px]")}
              maxFontSizeMultiplier={expanded ? 1.6 : undefined}
            >
              Strength B
            </AppText>
            <StatusCircle state="planned" size={expanded ? 24 : 20} hidden />
          </View>
          {/* At accessibility text sizes, Start moves under the title so the title keeps the row. */}
          {large ? <StartChip className="mt-1.5 self-start" /> : null}
        </View>
        {large ? null : <StartChip />}
      </View>
      {expanded ? (
        <View className="mt-3 gap-1.5">
          {["Goblet squat", "Dumbbell row", "Split squat"].map((name) => (
            <AppText key={name} textRole="footnote" tone="secondary">
              {name}
            </AppText>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A set marked done: the circle draws closed over 240 ms, then the dot pops
 * to 1.3 and settles from 180 ms, and the row flashes done-soft and clears
 * over 600 ms, with a light haptic. With Reduce Motion the dot fades in over
 * 120 ms with no draw and no flash; the haptic stays.
 */
function SetDone({
  motion,
  replay,
  firstPlay,
}: {
  motion: boolean;
  replay: number;
  firstPlay: (key: string) => boolean;
}) {
  const done = useColor("--color-done");
  const flashColor = useColor("--color-done-soft");
  const draw = useRef(new Animated.Value(motion ? 0 : 1)).current;
  const dot = useRef(new Animated.Value(0)).current;
  const flash = useRef(new Animated.Value(motion ? 1 : 0)).current;
  const circumference = 2 * Math.PI * 6.25;
  useEffect(() => {
    // The tap plays on Replay, not when the screen opens.
    if (replay > 0 && firstPlay(`set-${replay}`)) haptic("light");
    if (!motion) {
      Animated.timing(dot, { toValue: 1, duration: 120, easing: Easing.linear, useNativeDriver: true }).start();
      return;
    }
    Animated.parallel([
      Animated.timing(draw, {
        toValue: 1,
        duration: 240,
        easing: Easing.bezier(0.2, 0.8, 0.2, 1),
        useNativeDriver: false,
      }),
      Animated.sequence([
        Animated.delay(180),
        Animated.timing(dot, {
          toValue: 1,
          duration: 320,
          easing: Easing.bezier(0.2, 0.8, 0.2, 1),
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(flash, { toValue: 0, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: false }),
    ]).start();
  }, [motion, replay, firstPlay, draw, dot, flash]);
  // The pop grows past full size to 1.3, then settles at 1.
  const scale = motion ? dot.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1.3, 1] }) : 1;
  return (
    <AnimatedView
      className="flex-row items-center gap-2.5 rounded-xl px-3 py-2 border-continuous"
      // eslint-disable-next-line no-restricted-syntax -- the flash is an animated colour.
      style={{
        backgroundColor: flash.interpolate({
          inputRange: [0, 1],
          outputRange: ["transparent", flashColor ?? "transparent"],
        }),
      }}
    >
      <View className="size-6">
        <Svg width={24} height={24} viewBox="0 0 16 16">
          <AnimatedPath
            d={ring}
            fill="none"
            stroke={done}
            strokeWidth={1.5}
            strokeDasharray={`${circumference}`}
            strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [circumference, 0] })}
          />
        </Svg>
        <AnimatedView
          className="absolute inset-0 items-center justify-center"
          // eslint-disable-next-line no-restricted-syntax -- the pop and fade are animated values.
          style={{ opacity: dot, transform: [{ scale }] }}
        >
          <View className="size-[9px] rounded-full bg-done" />
        </AnimatedView>
      </View>
      <AppText numeric className="font-mono text-[15px]">
        Set 2 · 16 kg · 12 / 12
      </AppText>
    </AnimatedView>
  );
}

/**
 * The rest timer at 0:00: the panel cross-fades from ink to done-soft over
 * 400 ms, says "Rest done" and its Done circle pops, with a success haptic.
 * With Reduce Motion the colour and words change at once.
 */
function RestDone({
  motion,
  replay,
  firstPlay,
}: {
  motion: boolean;
  replay: number;
  firstPlay: (key: string) => boolean;
}) {
  const [finished, setFinished] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(motion ? 0 : 1)).current;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (replay > 0 && firstPlay(`rest-${replay}`)) haptic("success");
      setFinished(true);
      if (!motion) {
        fade.setValue(1);
        return;
      }
      Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: 400, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, damping: 9, stiffness: 260, mass: 1, useNativeDriver: true }),
      ]).start();
    }, 600);
    return () => clearTimeout(timer);
  }, [motion, replay, firstPlay, fade, pop]);
  return (
    <View className="overflow-hidden rounded-xl border-continuous">
      <View className="flex-row items-center gap-3 bg-ink px-4 py-3">
        <AppText tone="ink" numeric className="font-mono text-2xl font-semibold">
          0:00
        </AppText>
      </View>
      <AnimatedView
        className="absolute inset-0 flex-row items-center gap-3 bg-done-soft px-4"
        // eslint-disable-next-line no-restricted-syntax -- the cross-fade is an animated value.
        style={{ opacity: fade }}
      >
        {/* The panel keeps the timer's height, so its words scale up to 1.6 times and keep one line. */}
        <AppText tone="done" weight="semibold" className="shrink text-lg" maxFontSizeMultiplier={1.6}>
          {finished ? "Rest done" : ""}
        </AppText>
        <AnimatedView
          className="ml-auto shrink-0"
          // eslint-disable-next-line no-restricted-syntax -- the pop is an animated value.
          style={{ transform: [{ scale: pop }] }}
        >
          <StatusCircle state="done" size={24} hidden />
        </AnimatedView>
      </AnimatedView>
    </View>
  );
}

/**
 * The Logbook's motions, each with a live demo and Replay. They follow
 * Reduce Motion as the app does, so the demos show what this iPhone sees.
 */
export function MotionDemos() {
  const motion = useMotionAllowed();
  const [day, replayDay] = useReplay();
  const [sheet, replaySheet] = useReplay();
  const [set, replaySet] = useReplay();
  const [rest, replayRest] = useReplay();
  const firstPlay = useFirstPlay();
  return (
    <View className="gap-3" testID="motion-demos">
      <Demo
        title="Open a day"
        moves="The day's plan rises 10 points and fades in."
        reduced="it fades in."
        onReplay={replayDay}
        testID="motion-open-day"
      >
        <OpenDay key={`${day}-${motion}`} motion={motion} />
      </Demo>
      <Demo
        title="Sheet snap"
        moves="The Week sheet springs between one row and the day's full plan."
        reduced="it changes at once."
        onReplay={replaySheet}
        testID="motion-sheet"
      >
        <SheetSnap motion={motion} replay={sheet} />
      </Demo>
      <Demo
        title="Mark a set done"
        moves="The circle draws closed, its dot pops in and the row flashes green, with a light tap."
        reduced="the dot fades in, with the same tap."
        onReplay={replaySet}
        testID="motion-set-done"
      >
        <SetDone key={`${set}-${motion}`} motion={motion} replay={set} firstPlay={firstPlay} />
      </Demo>
      <Demo
        title="Rest timer finishes"
        moves="The timer fades from dark to green and its Done circle pops, with a success tap."
        reduced="the colour and words change at once."
        onReplay={replayRest}
        testID="motion-rest-done"
      >
        <RestDone key={`${rest}-${motion}`} motion={motion} replay={rest} firstPlay={firstPlay} />
      </Demo>
      <Demo
        title="In progress"
        moves="The dashed circle turns once every 8 seconds."
        reduced="it holds still."
        testID="motion-in-progress"
      >
        <View className="flex-row items-center gap-3">
          <StatusCircle state="inProgress" size={24} hidden />
          <StatusCircle state="inProgress" size={20} hidden />
          <StatusCircle state="inProgress" size={16} hidden />
        </View>
      </Demo>
    </View>
  );
}
