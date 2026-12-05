import { Host, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, View } from "react-native";
import type { Workout } from "@bent/fitness-contracts/domain";
import { elapsedSeconds, formatDuration, prescribedRestLabel, remainingRest } from "@bent/fitness-contracts/timing";
import { Button } from "../../../ui/Button";
import { Notice } from "../../../ui/Layout";
import { Symbol } from "../../../ui/Symbol";
import type { SFSymbol } from "../../../ui/Symbol";
import { AppText } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";
import { useMotionAllowed } from "../../../ui/motion";
import { useLargeText } from "../../../ui/textSize";
import { cn } from "../../../ui/utils";
import { DoneMark } from "./DoneMark";
import {
  moveRest,
  nextSetText,
  restAnnouncement,
  restBeats,
  restChoices,
  restDoneShowing,
  restLength,
  restStep,
  sessionProgress,
  suggestedRest,
} from "./session";

/** The current time, updated every second and as soon as the app returns. */
function useNow(restUntil: number | null) {
  const [now, setNow] = useState(() => Date.now());
  // A new rest can start between ticks. Read the clock before displaying it.
  useLayoutEffect(() => {
    setNow(Date.now());
  }, [restUntil]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(Date.now());
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  return now;
}

/** The digits beat over the rest's last 3 seconds, once a second. Still with Reduce Motion. */
function useBeat(remaining: number, motion: boolean) {
  const scale = useRef(new Animated.Value(1)).current;
  const beats = motion && restBeats(remaining);
  useEffect(() => {
    if (!beats) {
      scale.setValue(1);
      return;
    }
    const beat = Animated.sequence([
      Animated.timing(scale, { toValue: 1.06, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]);
    beat.start();
    return () => beat.stop();
  }, [beats, remaining, scale]);
  return scale;
}

/**
 * The ink fades out over 400 ms when a rest ends on screen, so the panel
 * cross-fades to Rest done. With Reduce Motion it changes at once.
 */
function useInkFade(endedOnScreen: number | null, motion: boolean) {
  const ink = useRef(new Animated.Value(0)).current;
  // Reduce Motion turned on mid-fade clears the ink at once.
  useEffect(() => {
    if (!motion) ink.setValue(0);
  }, [motion, ink]);
  // The fade plays when a rest ends, not again when motion returns.
  const motionNow = useRef(motion);
  useLayoutEffect(() => {
    motionNow.current = motion;
  });
  useEffect(() => {
    if (endedOnScreen === null || !motionNow.current) {
      ink.setValue(0);
      return;
    }
    ink.setValue(1);
    const fade = Animated.timing(ink, {
      toValue: 0,
      duration: 400,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [endedOnScreen, ink]);
  return ink;
}

/** The session's elapsed time, top right of the panel. */
function Elapsed({ seconds, onInk }: { seconds: number; onInk: boolean }) {
  return (
    <View
      className="flex-row items-center gap-1"
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`Workout elapsed time: ${formatDuration(seconds)}`}
      testID="workout-elapsed"
    >
      <Symbol name="clock.arrow.circlepath" size={13} tintColorClassName={onInk ? "accent-ink-muted" : "accent-icon"} />
      <AppText
        textRole="footnote"
        tone={onInk ? "inkMuted" : "secondary"}
        numeric
        maxFontSizeMultiplier={1.6}
        className="font-mono"
      >
        {formatDuration(seconds)}
      </AppText>
    </View>
  );
}

/** One of the running timer's three controls, an outlined cell on ink. */
function PanelButton({
  label,
  icon,
  accessibilityLabel,
  onPress,
  testID,
}: {
  label?: string;
  icon?: SFSymbol;
  accessibilityLabel: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className="min-h-11 flex-1 flex-row items-center justify-center gap-1 rounded-control border border-ink-foreground/15 px-2 border-continuous active:opacity-70"
      testID={testID}
    >
      {icon ? <Symbol name={icon} size={15} weight="semibold" tintColorClassName="accent-ink-foreground" /> : null}
      {label ? (
        <AppText textRole="footnote" weight="semibold" tone="ink" numeric maxFontSizeMultiplier={1.6}>
          {label}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/**
 * Elapsed session time and the rest timer. Both count from times saved
 * with the workout, so they keep counting across screens, app switches and
 * restarts. A running rest is the screen's one ink panel: its length, the
 * time left in volt, a bar and − 15 s, + 15 s and Skip rest. The digits
 * beat over the last 3 seconds. When a rest ends while the logger is on
 * screen, or the app returns to it after the rest ended, the panel turns to
 * Rest done with the next set, the iPhone gives a success haptic and
 * VoiceOver announces the next set. With the logger behind another tab,
 * the rest's notification gives the cue instead.
 */
export function SessionTimer({
  workout,
  error,
  onRest,
  restOverride = null,
  bannerCovers = () => false,
}: {
  workout: Workout;
  /**
   * Whether a notification banner gives the cue for a rest ending at this
   * time, so the logger doesn't give its own.
   */
  bannerCovers?: (at: number) => boolean;
  /** A message when the last rest change could not be saved. */
  error?: string;
  /** Saves a new rest deadline, or null to stop the rest, as tapped at `at`. */
  onRest: (restUntil: number | null, at?: number) => void;
  /** The rest length chosen for this workout on this device. */
  restOverride?: number | null;
}) {
  const motion = useMotionAllowed();
  const large = useLargeText();
  const now = useNow(workout.restUntil);
  const rest = remainingRest(workout.restUntil, now);
  const elapsed = elapsedSeconds(workout.startedAt, now);
  const next = sessionProgress(workout).next;
  const runningDeadline = useRef<number | null>(null);
  const [endedDeadline, setEndedDeadline] = useState<number | null>(null);
  // The rest that ended while the panel showed it, for the cross-fade and the pop.
  const [endedOnScreen, setEndedOnScreen] = useState<number | null>(null);
  const announcement = useRef(restAnnouncement(next));
  const covers = useRef(bannerCovers);
  useLayoutEffect(() => {
    announcement.current = restAnnouncement(next);
    covers.current = bannerCovers;
  });
  useEffect(() => {
    if (rest > 0) runningDeadline.current = workout.restUntil;
    else if (workout.restUntil !== null && runningDeadline.current === workout.restUntil) {
      runningDeadline.current = null;
      setEndedDeadline(workout.restUntil);
      setEndedOnScreen(workout.restUntil);
      if (!covers.current(workout.restUntil)) {
        haptic("success");
        AccessibilityInfo.announceForAccessibility(announcement.current);
      }
    }
  }, [rest, workout.restUntil]);
  const restDone = restDoneShowing(endedDeadline, workout.restUntil, now);

  // The rest's full length, fixed when the rest first shows and moved with
  // − 15 s and + 15 s, for "of 2:00" and the bar.
  // A rest that starts while the logger is open is measured as it starts.
  // One already running when the logger opens is estimated by `restLength`.
  const [length, setLength] = useState<{ deadline: number; seconds: number } | null>(null);
  const shownLength =
    length && length.deadline === workout.restUntil ? length.seconds : restLength(workout, rest, restOverride);
  const opened = useRef(false);
  useLayoutEffect(() => {
    const deadline = workout.restUntil;
    const first = !opened.current;
    opened.current = true;
    if (deadline === null || deadline <= Date.now()) return;
    setLength((known) =>
      known?.deadline === deadline
        ? known
        : {
            deadline,
            seconds: first
              ? restLength(workout, remainingRest(deadline, Date.now()), restOverride)
              : Math.max(1, Math.round((deadline - Date.now()) / 1000)),
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new deadline fixes a new length.
  }, [workout.restUntil]);

  function move(seconds: number) {
    if (workout.restUntil === null) return;
    const at = Date.now();
    const deadline = moveRest(workout.restUntil, seconds, at);
    if (deadline !== null)
      setLength({ deadline, seconds: Math.max(remainingRest(deadline, at), shownLength + seconds) });
    onRest(deadline, at);
  }

  const beat = useBeat(rest, motion);
  const ink = useInkFade(restDone ? endedOnScreen : null, motion);

  if (rest > 0)
    return (
      <View testID="workout-timing" className="gap-3 rounded-card bg-ink p-4 border-continuous">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row items-center gap-1.5">
            <Symbol name="timer" size={15} weight="semibold" tintColorClassName="accent-volt" />
            <AppText textRole="footnote" weight="medium" tone="inkMuted" numeric maxFontSizeMultiplier={1.6}>
              of {formatDuration(shownLength)}
            </AppText>
          </View>
          <Elapsed seconds={elapsed} onInk />
        </View>
        <Animated.View
          // eslint-disable-next-line no-restricted-syntax -- the beat is an animated value.
          style={{ transform: [{ scale: beat }], transformOrigin: "left center" }}
          accessible
          accessibilityRole="timer"
          accessibilityLabel={`Rest timer: ${formatDuration(rest)} of ${formatDuration(shownLength)}`}
          testID="rest-remaining"
        >
          <AppText
            weight="heavy"
            tone="volt"
            numeric
            maxFontSizeMultiplier={1.25}
            className="font-mono text-[64px] leading-[72px] tracking-tighter"
          >
            {formatDuration(rest)}
          </AppText>
        </Animated.View>
        <View
          className="h-2 overflow-hidden rounded-full bg-ink-foreground/15"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View
            className="h-full rounded-full bg-volt"
            // eslint-disable-next-line no-restricted-syntax -- the fill's width is the rest left.
            style={{ width: `${Math.min(100, (rest / Math.max(1, shownLength)) * 100)}%` }}
          />
        </View>
        <View className={cn("flex-row gap-2", large && "flex-col")}>
          <PanelButton
            label={`− ${restStep} s`}
            accessibilityLabel={`${restStep} seconds less rest`}
            onPress={() => move(-restStep)}
            testID="rest-less"
          />
          <PanelButton
            label={`+ ${restStep} s`}
            accessibilityLabel={`${restStep} seconds more rest`}
            onPress={() => move(restStep)}
            testID="rest-more"
          />
          <PanelButton
            icon="forward.end"
            accessibilityLabel="Skip rest"
            onPress={() => onRest(null)}
            testID="skip-rest"
          />
        </View>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    );

  if (restDone)
    return (
      <View
        testID="workout-timing"
        className="gap-1.5 overflow-hidden rounded-card border border-done-border bg-done-soft p-4 border-continuous"
      >
        <Animated.View
          className="absolute inset-0 bg-ink"
          // eslint-disable-next-line no-restricted-syntax -- the cross-fade is an animated value.
          style={{ opacity: ink }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        />
        <View className="flex-row items-center justify-between gap-3">
          <View
            className="shrink flex-row items-center gap-2"
            accessible
            accessibilityRole="timer"
            accessibilityLabel="Rest timer: Rest done"
            testID="rest-remaining"
          >
            <DoneMark play={endedOnScreen === workout.restUntil ? (endedOnScreen ?? 0) : 0} motion={motion} size={24} />
            <AppText
              weight="heavy"
              tone="done"
              maxFontSizeMultiplier={1.5}
              className="shrink text-[28px] leading-[34px] tracking-tight"
            >
              Rest done
            </AppText>
          </View>
          <Elapsed seconds={elapsed} onInk={false} />
        </View>
        <AppText textRole="footnote" weight="medium" tone="done" maxFontSizeMultiplier={2} testID="rest-announcement">
          {nextSetText(next)}
        </AppText>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    );

  const restDuration = restOverride ?? suggestedRest(workout);
  return (
    <View
      testID="workout-timing"
      className={cn(
        "flex-row items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-2 border-continuous",
        large && "flex-col items-start",
      )}
    >
      <Button
        label={formatDuration(restDuration)}
        accessibilityLabel={`Start a ${formatDuration(restDuration)} rest`}
        tone="secondary"
        size="compact"
        icon="timer"
        testID="start-rest-now"
        onPress={() => {
          const at = Date.now();
          onRest(at + restDuration * 1000, at);
        }}
      />
      <Elapsed seconds={elapsed} onInk={false} />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </View>
  );
}

/** Rest duration and manual start controls in the scrolling workout body. */
export function RestControls({
  workout,
  restOverride,
  onRest,
  onRestLength,
}: {
  workout: Workout;
  restOverride: number | null;
  /** Starts a rest ending at `restUntil`, tapped at `at`. */
  onRest: (restUntil: number, at: number) => void;
  onRestLength: (seconds: number | null) => void;
}) {
  const prescribedRest = suggestedRest(workout);
  const restDuration = restOverride ?? prescribedRest;
  const choices = restChoices(workout, restOverride);
  const selected = restOverride ?? 0;
  const [controlsOpen, setControlsOpen] = useState(false);

  return (
    <View className="overflow-hidden rounded-group border border-border bg-grouped-card border-continuous">
      <Pressable
        testID="rest-controls"
        accessibilityRole="button"
        accessibilityLabel="Rest controls"
        accessibilityState={{ expanded: controlsOpen }}
        onPress={() => {
          haptic("selection");
          setControlsOpen((open) => !open);
        }}
        className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-card-alt"
      >
        <Symbol name="timer" size={20} tintColorClassName="accent-icon" />
        <AppText className="flex-1">Rest controls</AppText>
        <Symbol
          name={controlsOpen ? "chevron.up" : "chevron.down"}
          size={13}
          weight="semibold"
          tintColorClassName="accent-chevron"
        />
      </Pressable>
      {controlsOpen ? (
        <View className="gap-3 px-4 pb-4">
          <View className="h-px bg-separator" />
          <View className="min-h-11 flex-row items-center justify-between gap-3">
            <AppText>Rest length</AppText>
            <Host matchContents testID="rest-length">
              <Picker
                label="Rest length"
                selection={selected}
                onSelectionChange={(value: number) => {
                  if (value === selected) return;
                  haptic("selection");
                  onRestLength(value === 0 ? null : value);
                }}
                modifiers={[pickerStyle("menu")]}
              >
                <SwiftText key={0} modifiers={[tag(0)]}>
                  {prescribedRestLabel(prescribedRest)}
                </SwiftText>
                {choices.map((seconds) => (
                  <SwiftText key={seconds} modifiers={[tag(seconds)]}>
                    {formatDuration(seconds)}
                  </SwiftText>
                ))}
              </Picker>
            </Host>
          </View>
          <Button
            label={`Start new ${formatDuration(restDuration)} rest`}
            tone="tinted"
            icon="play.fill"
            fullWidth
            testID="start-rest"
            onPress={() => {
              const at = Date.now();
              onRest(at + restDuration * 1000, at);
            }}
          />
          <AppText textRole="footnote" tone="muted">
            Applies to sets marked Done in this workout on this device. Rest starts when you mark a set Done.
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
