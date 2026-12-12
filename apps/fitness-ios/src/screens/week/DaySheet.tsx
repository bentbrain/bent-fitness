import { completedActivity, formatDate, formatShortDate } from "@bent/fitness-contracts/domain";
import type { Workout } from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import {
  compactRunTarget,
  dayAgenda,
  dayCards,
  dayInfo,
  isActiveSession,
  planStateOf,
  sessionFacts,
  sessionFactsText,
  strengthPlanSummary,
  sessionKindOf,
  recordedText,
  unmatchedRecordedText,
  unmatchedResults,
  weekCopy,
} from "@bent/fitness-contracts/week";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, ScrollView, View } from "react-native";
import { withUniwind } from "uniwind";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { useMotionAllowed } from "../../ui/motion";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { DayDetail, usePrimaryAction } from "./DayPanel";
import { SessionFactsLine } from "./SessionFactsLine";
import { RecordedPanel, ResumePanel } from "./parts";
import { useOpenDaySheet, useWeekNavigation } from "./navigation";
import { useStartWorkout } from "./useStartWorkout";

const AnimatedView = withUniwind(Animated.View);

type Card = ReturnType<typeof dayCards>[number];

/** The grabber's VoiceOver actions. */
const sheetCopy = { expand: "Expand", close: "Close" };

/** The day's content rises 10 points and fades in when another day opens; Reduce Motion fades it only. */
function useOpenDay(day: string, motion: boolean) {
  const rise = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    fade.setValue(0);
    if (!motion) {
      rise.setValue(0);
      Animated.timing(fade, { toValue: 1, duration: 120, easing: Easing.linear, useNativeDriver: true }).start();
      return;
    }
    rise.setValue(10);
    Animated.parallel([
      Animated.spring(rise, { toValue: 0, damping: 18, stiffness: 240, mass: 1, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [day, motion, fade, rise]);
  return { opacity: fade, transform: [{ translateY: rise }] };
}

/** A card's title row: the session colour, its name and status, and its facts. */
function CardHeading({
  day,
  card,
  size,
  inProgress,
}: {
  day: string;
  card: Card;
  size: "compact" | "large" | "medium";
  inProgress: boolean;
}) {
  const { settings, sync, today } = useConfiguredAccount();
  const large = useLargeText();
  const rest = card.plan.type !== "strength" && card.plan.type !== "run";
  const kind = sessionKindOf(settings, card.plan);
  const state = rest ? (card.state === "done" ? "done" : "rest") : planStateOf(card.state, inProgress);
  const added = Boolean(card.plan.id);
  const facts = rest ? ({ kind: "none" } as const) : sessionFacts(card, sync.records);
  const target = compactRunTarget(card.plan.run, size === "medium");
  const summary = size === "compact" ? null : (strengthPlanSummary(facts) ?? (facts.kind === "plan" ? target : null));
  const name = rest ? weekCopy.rest : card.name;
  return (
    <View
      className="flex-row items-center gap-3"
      accessible
      accessibilityRole={size === "compact" ? undefined : "header"}
      accessibilityLabel={[
        size === "large" ? formatDate(day) : undefined,
        name,
        // A rest day with a result says what was recorded.
        rest && card.state === "done" ? card.status.toLowerCase() : planStateLabel(state, added).toLowerCase(),
        sessionFactsText(facts),
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {rest ? (
        <View className="w-1 self-stretch rounded-full bg-border-strong" />
      ) : (
        <SessionSwatch kind={kind} size="bar" className="h-auto min-h-10 self-stretch" />
      )}
      <View className="flex-1 gap-1">
        {size === "large" ? (
          <AppText textRole="footnote" weight="medium" tone="muted" numeric>
            {day === today ? weekCopy.today + " · " : ""}
            {formatShortDate(day)}
          </AppText>
        ) : null}
        <View className="flex-row items-center gap-2">
          <AppText
            weight={size === "large" ? "heavy" : "bold"}
            numberOfLines={size === "compact" && !large ? 1 : undefined}
            // The titles are already big; they grow less with Larger Text so words stay whole.
            maxFontSizeMultiplier={size === "large" ? 1.5 : 2}
            className={cn(
              "shrink",
              size === "large"
                ? "text-[30px] leading-[34px] tracking-tight"
                : size === "medium"
                  ? "text-[26px] leading-[31px] tracking-tight"
                  : "text-[20px] leading-[25px]",
            )}
          >
            {name}
          </AppText>
          <StatusCircle state={state} added={added} size={size === "large" ? 24 : 20} hidden />
        </View>
        {summary ? (
          <AppText textRole="footnote" tone="secondary" numeric>
            {summary}
          </AppText>
        ) : (
          <SessionFactsLine facts={facts} kind={kind} />
        )}
      </View>
    </View>
  );
}

/** The compact row for the day's workout in progress, beside Resume. */
function ActiveHeading({ workout }: { workout: Workout }) {
  const { settings } = useConfiguredAccount();
  const large = useLargeText();
  const routine = settings.routines.find(({ id }) => id === workout.routineId);
  const kind = sessionKindOf(settings, { type: "strength", routine });
  const sets = workout.exercises.flatMap((exercise) => exercise.sets);
  const facts = { kind: "sets", done: sets.filter((set) => set.done).length, total: sets.length } as const;
  return (
    <View
      className="flex-row items-center gap-3"
      accessible
      accessibilityLabel={[workout.name, planStateLabel("inProgress").toLowerCase(), sessionFactsText(facts)].join(
        ", ",
      )}
    >
      <SessionSwatch kind={kind} size="bar" className="h-auto min-h-10 self-stretch" />
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <AppText
            weight="bold"
            numberOfLines={large ? 2 : 1}
            maxFontSizeMultiplier={2}
            className="shrink text-[20px] leading-[25px]"
          >
            {workout.name}
          </AppText>
          <StatusCircle state="inProgress" size={20} hidden />
        </View>
        <SessionFactsLine facts={facts} kind={kind} />
      </View>
    </View>
  );
}

/** A vertical swipe on the day row counts once it has moved this far. */
const swipeSlop = 10;

/** How far a swipe must travel, in all, to open or close. */
const swipeDistance = 20;

/** Room below the hidden row for its shadow. */
const hiddenShadow = 24;

/**
 * The selected day as one row above the tab bar, so the whole week and the
 * tab bar stay in reach: the session's colour, name, status, two facts and
 * its main action. Tapping the row or its grabber, or swiping it up, opens
 * the day's plan in a native sheet, as does tapping a day in the week.
 * Swiping the row down closes it, and choosing a day or changing the date
 * shows it again. VoiceOver offers
 * Expand and Close on the grabber, and the escape gesture closes the row.
 */
export function DaySheet({
  day,
  workout,
  bottom,
  open,
  onClose,
  onCompactHeight,
}: {
  day: string;
  workout: ReturnType<typeof useStartWorkout>;
  bottom: number;
  open: boolean;
  onClose: () => void;
  onCompactHeight: (height: number) => void;
}) {
  const { sync, settings, today } = useConfiguredAccount();
  const expand = useOpenDaySheet();
  const motion = useMotionAllowed();
  const large = useLargeText();
  const openDay = useOpenDay(day, motion);
  const [height, setHeight] = useState(0);
  const info = dayInfo(settings, completedActivity(sync.records), day, today);
  const first = dayCards(info, day, workout.active?.data)[0];
  const primary = usePrimaryAction(day, first, workout);
  const activeHere =
    workout.active?.data.kind === "workout" && workout.active.data.date === day ? workout.active.data : undefined;

  const close = () => {
    haptic("selection");
    onClose();
  };

  // Slides the row out of sight while it is closed; with Reduce Motion it goes at once.
  const hidden = height + hiddenShadow;
  const offset = useRef(new Animated.Value(open ? 0 : hidden)).current;
  useEffect(() => {
    const to = open ? 0 : hidden;
    if (!motion) offset.setValue(to);
    else Animated.spring(offset, { toValue: to, damping: 26, stiffness: 300, mass: 1, useNativeDriver: true }).start();
  }, [open, hidden, motion, offset]);

  // The week leaves room below its last day for the row.
  const reserved = open ? Math.max(0, height - bottom) : 0;
  useEffect(() => {
    onCompactHeight(reserved);
  }, [onCompactHeight, reserved]);

  const swipe = useDaySwipe({ onUp: expand, onDown: close });

  return (
    <AnimatedView
      className="absolute inset-x-0 rounded-t-[24px] border-t border-border bg-card shadow-lg border-continuous"
      // eslint-disable-next-line no-restricted-syntax -- the row runs behind the tab bar, whose height iOS reports at runtime, and slides out when closed.
      style={{ bottom: 0, paddingBottom: bottom, transform: [{ translateY: offset }] }}
      onLayout={({ nativeEvent: { layout } }) => setHeight(Math.round(layout.height))}
      pointerEvents={open ? "box-none" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      onAccessibilityEscape={close}
      accessibilityLabel={day === today ? `Today, ${formatDate(day)}` : formatDate(day)}
      testID="day-panel"
      {...swipe}
    >
      <Pressable
        onPress={expand}
        accessibilityRole="button"
        accessibilityLabel={weekCopy.expand}
        accessibilityActions={[
          { name: "activate" },
          { name: "expand", label: sheetCopy.expand },
          { name: "close", label: sheetCopy.close },
        ]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          if (actionName === "close") close();
          else expand();
        }}
        hitSlop={{ top: 8, bottom: 4 }}
        className="items-center pt-2 pb-2"
        testID="day-sheet-handle"
      >
        <View className="h-1 w-9 rounded-full bg-border-strong" />
      </Pressable>
      <AnimatedView
        className={cn("flex-row items-center gap-3 px-4 pt-1 pb-4", large && "flex-col items-stretch")}
        // eslint-disable-next-line no-restricted-syntax -- the open-day rise and fade are animated values.
        style={openDay}
        testID="day-sheet-compact"
      >
        <Pressable onPress={expand} accessibilityHint={weekCopy.expand} className="flex-1 active:opacity-70">
          {activeHere ? (
            <ActiveHeading workout={activeHere} />
          ) : first ? (
            <CardHeading
              day={day}
              card={first}
              size="compact"
              inProgress={isActiveSession(workout.active?.data, day, first.plan)}
            />
          ) : (
            <AppText weight="bold" className="text-[20px] leading-[25px]">
              {formatShortDate(day)}
            </AppText>
          )}
        </Pressable>
        {primary ? (
          <Button
            label={primary.label}
            icon={primary.icon}
            size="compact"
            busy={primary.busy}
            disabled={primary.disabled}
            onPress={primary.onPress}
            testID={primary.testID}
          />
        ) : null}
      </AnimatedView>
    </AnimatedView>
  );
}

/**
 * A vertical swipe on the day row: up calls `onUp`, down calls `onDown`.
 * It counts the distance before PanResponder takes the touch, so a quick
 * flick that lifts at once still counts. Taps reach the row's buttons.
 */
function useDaySwipe({ onUp, onDown }: { onUp: () => void; onDown: () => void }) {
  const latest = useRef({ onUp, onDown });
  useEffect(() => {
    latest.current = { onUp, onDown };
  });
  return useMemo(() => {
    let claimed = 0;
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) => {
        if (Math.abs(gesture.dy) <= swipeSlop || Math.abs(gesture.dy) <= Math.abs(gesture.dx)) return false;
        claimed = gesture.dy;
        return true;
      },
      onPanResponderRelease: (_, gesture) => {
        const travelled = claimed + gesture.dy;
        if (travelled <= -swipeDistance) latest.current.onUp();
        else if (travelled >= swipeDistance) latest.current.onDown();
      },
      onPanResponderTerminationRequest: () => false,
    }).panHandlers;
  }, []);
}

/**
 * The selected day's plan in a native sheet over the week: the date, the
 * large title, the exercises or run, every action and what comes next. It
 * opens at its first detent with the week still in reach above it, and
 * grows to full height. Swiping it down returns to the day row. Each change
 * of size plays the selection haptic.
 */
export function DaySheetScreen() {
  const { today, date: day } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const workout = useStartWorkout();
  useEffect(() => {
    let detent = 0;
    const resized = navigation.addListener("sheetDetentChange", ({ data }) => {
      if (!data.stable || data.index === detent) return;
      detent = data.index;
      haptic("selection");
    });
    // A swipe down, or the escape gesture, closes the sheet with a pop.
    const removed = navigation.addListener("beforeRemove", ({ data }) => {
      if (data.action.type === "POP") haptic("selection");
    });
    // Opening another tab, such as Progress for a result or Food from the
    // widget, closes the sheet so it doesn't cover that tab. A root sheet
    // like the exercise guide leaves the Week tab selected and opens over it.
    let leaving = false;
    const switched = navigation.getParent()?.addListener("state", ({ data }) => {
      const tab = data.state.routes[data.state.index]?.name;
      if (leaving || !tab || tab === "WeekTab") return;
      leaving = true;
      navigation.goBack();
    });
    return () => {
      resized();
      removed();
      switched?.();
    };
  }, [navigation]);

  return (
    <ScrollView
      className="flex-1 bg-card"
      contentContainerClassName="gap-5 px-4 pt-6 pb-safe-offset-5"
      accessibilityLabel={day === today ? `Today, ${formatDate(day)}` : formatDate(day)}
      testID="day-sheet-expanded"
    >
      <DayContents workout={workout} />
    </ScrollView>
  );
}

/** The same plan and actions below the compact week and in the full week's sheet. */
export function DayContents({ workout }: { workout: ReturnType<typeof useStartWorkout> }) {
  const { sync, settings, today, date: day } = useConfiguredAccount();
  const motion = useMotionAllowed();
  const openDay = useOpenDay(day, motion);
  const info = dayInfo(settings, completedActivity(sync.records), day, today);
  const { cards, summary, primary } = dayAgenda(info, day, workout.active?.data);
  const unmatchedText = unmatchedRecordedText(info, day, today);
  const unmatchedId = unmatchedResults(info)[0]?.recordId;
  const activeHere =
    workout.active?.data.kind === "workout" && workout.active.data.date === day ? workout.active.data : undefined;

  return (
    <AnimatedView
      className={summary ? "gap-4" : "gap-5"}
      // eslint-disable-next-line no-restricted-syntax -- the open-day rise and fade are animated values.
      style={openDay}
    >
      {summary ? (
        <View
          className="flex-row flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
          accessible
          testID="day-summary"
        >
          <AppText weight="bold" className="tracking-tight">
            {day === today ? weekCopy.today + " · " : ""}
            {formatShortDate(day)}
          </AppText>
          <AppText textRole="footnote" weight="medium" tone="muted" numeric>
            {summary}
          </AppText>
        </View>
      ) : null}
      {activeHere && workout.active ? <ResumePanel record={workout.active} grouped={Boolean(summary)} /> : null}
      {cards.map((card, index) => (
        <View
          key={card.plan.id ?? "day"}
          className={cn(summary ? "gap-3" : "gap-4", index > 0 && "border-t border-border pt-4")}
        >
          <CardHeading
            day={day}
            card={card}
            size={summary ? "medium" : "large"}
            inProgress={isActiveSession(workout.active?.data, day, card.plan)}
          />
          <DayDetail
            day={day}
            card={card}
            recorded={index === 0 ? recordedText(info, day, today) : null}
            grouped={Boolean(summary)}
            secondary={Boolean(summary) && card !== primary}
            workout={workout}
          />
        </View>
      ))}
      {unmatchedText && unmatchedId ? <RecordedPanel day={day} text={unmatchedText} resultId={unmatchedId} /> : null}
    </AnimatedView>
  );
}
