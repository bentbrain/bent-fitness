import {
  completedActivity,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
} from "@bent/fitness-contracts/domain";
import type { Workout } from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import {
  dayCards,
  dayInfo,
  isActiveSession,
  planStateOf,
  sessionFacts,
  sessionFactsText,
  sessionKindOf,
  recordedText,
  unmatchedRecordedText,
  unmatchedResults,
  weekCopy,
} from "@bent/fitness-contracts/week";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, LayoutAnimation, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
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
import { SessionActions } from "./SessionActions";
import { SessionFactsLine } from "./SessionFactsLine";
import { RecordedPanel, ResumePanel } from "./parts";
import type { useStartWorkout } from "./useStartWorkout";

type Card = ReturnType<typeof dayCards>[number];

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
  const { settings, sync } = useConfiguredAccount();
  const large = useLargeText();
  const rest = card.plan.type !== "strength" && card.plan.type !== "run";
  const kind = sessionKindOf(settings, card.plan);
  const state = rest ? (card.state === "done" ? "done" : "rest") : planStateOf(card.state, inProgress);
  const added = Boolean(card.plan.id);
  const facts = rest ? ({ kind: "none" } as const) : sessionFacts(card, sync.records);
  const name = rest ? weekCopy.rest : card.name;
  return (
    <View
      className="flex-row items-center gap-3"
      accessible
      accessibilityRole={size === "large" ? "header" : undefined}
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
      {size === "medium" ? (
        <SessionSwatch kind={kind} />
      ) : rest ? (
        <View className="w-1 self-stretch rounded-full bg-border-strong" />
      ) : (
        <SessionSwatch kind={kind} size="bar" className="h-auto min-h-10 self-stretch" />
      )}
      <View className="flex-1 gap-1">
        {size === "large" ? (
          <AppText textRole="footnote" weight="medium" tone="muted" numeric>
            {formatShortDate(day)}
          </AppText>
        ) : null}
        <View className="flex-row items-center gap-2">
          <AppText
            weight={size === "large" ? "heavy" : "bold"}
            numberOfLines={size === "large" || large ? 2 : 1}
            // The titles are already big; they grow less with Larger Text so words stay whole.
            maxFontSizeMultiplier={size === "large" ? 1.5 : 2}
            className={cn(
              "shrink",
              size === "large" ? "text-[30px] leading-[34px] tracking-tight" : "text-[20px] leading-[25px]",
            )}
          >
            {name}
          </AppText>
          <StatusCircle state={state} added={added} size={size === "large" ? 24 : 20} hidden />
        </View>
        <SessionFactsLine facts={facts} kind={kind} />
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

/**
 * The selected day as a sheet above the tab bar. Compact is one row, so
 * the whole week stays visible: the session's colour, name, status, two
 * facts and its main action. Expanded adds the date, the large title, the
 * exercises or run, every action and what comes next. The handle switches
 * between them with a spring, or at once with Reduce Motion.
 */
export function DaySheet({
  day,
  workout,
  bottom,
  onCompactHeight,
}: {
  day: string;
  workout: ReturnType<typeof useStartWorkout>;
  bottom: number;
  onCompactHeight: (height: number) => void;
}) {
  const { sync, settings, today } = useConfiguredAccount();
  const { height: screenHeight } = useWindowDimensions();
  const motion = useMotionAllowed();
  const [expanded, setExpanded] = useState(false);
  const open = useOpenDay(day, motion);
  const large = useLargeText();
  const info = dayInfo(settings, completedActivity(sync.records), day, today);
  const cards = dayCards(info, day, workout.active?.data);
  const first = cards[0];
  const primary = usePrimaryAction(day, first, workout);
  const unmatchedText = unmatchedRecordedText(info, day, today);
  const unmatchedId = unmatchedResults(info)[0]?.recordId;
  const inProgress = (card: Card) => isActiveSession(workout.active?.data, day, card.plan);
  const activeHere =
    workout.active?.data.kind === "workout" && workout.active.data.date === day ? workout.active.data : undefined;

  const toggle = () => {
    haptic("selection");
    if (motion)
      LayoutAnimation.configureNext({
        duration: 380,
        update: { type: LayoutAnimation.Types.spring, springDamping: 0.68 },
        create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      });
    setExpanded((value) => !value);
  };

  return (
    <View
      className="absolute inset-x-0 rounded-t-[24px] border-t border-border bg-card shadow-lg border-continuous"
      // eslint-disable-next-line no-restricted-syntax -- the sheet runs behind the tab bar, whose height iOS reports at runtime.
      style={{ bottom: 0, paddingBottom: bottom }}
      onLayout={({ nativeEvent: { layout } }) => {
        if (!expanded) onCompactHeight(layout.height - bottom);
      }}
      accessibilityLabel={day === today ? `Today, ${formatDate(day)}` : formatDate(day)}
      testID="day-panel"
    >
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={expanded ? weekCopy.collapse : weekCopy.expand}
        accessibilityState={{ expanded }}
        hitSlop={{ top: 8, bottom: 4, left: 80, right: 80 }}
        className="items-center pt-2 pb-2"
        testID="day-sheet-handle"
      >
        <View className="h-1 w-9 rounded-full bg-border-strong" />
      </Pressable>
      <Animated.View
        // eslint-disable-next-line no-restricted-syntax -- the open-day rise and fade are animated values.
        style={open}
      >
        {expanded ? (
          <ScrollView
            // eslint-disable-next-line no-restricted-syntax -- the expanded sheet stops short of the screen's top.
            style={{ maxHeight: screenHeight * 0.62 }}
            contentContainerClassName="gap-5 px-4 pt-1 pb-5"
            testID="day-sheet-expanded"
          >
            {activeHere && workout.active ? <ResumePanel record={workout.active} /> : null}
            {cards.map((card, index) => (
              <View key={card.plan.id ?? "day"} className={cn("gap-4", index > 0 && "border-t border-border pt-5")}>
                <CardHeading
                  day={day}
                  card={card}
                  size={index === 0 ? "large" : "medium"}
                  inProgress={inProgress(card)}
                />
                <DayDetail
                  day={day}
                  card={card}
                  recorded={index === 0 ? recordedText(info, day, today) : null}
                  showExercises={info.sessions.length <= 1}
                  workout={workout}
                />
              </View>
            ))}
            {unmatchedText && unmatchedId ? (
              <RecordedPanel day={day} text={unmatchedText} resultId={unmatchedId} />
            ) : null}
            {day >= today && sync.storedContract >= multipleSessionsContract ? (
              <SessionActions key={day} day={day} />
            ) : null}
          </ScrollView>
        ) : (
          <View
            className={cn("flex-row items-center gap-3 px-4 pt-1 pb-4", large && "flex-col items-stretch")}
            testID="day-sheet-compact"
          >
            <Pressable onPress={toggle} accessibilityHint={weekCopy.expand} className="flex-1 active:opacity-70">
              {activeHere ? (
                <ActiveHeading workout={activeHere} />
              ) : first ? (
                <CardHeading day={day} card={first} size="compact" inProgress={inProgress(first)} />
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
          </View>
        )}
      </Animated.View>
    </View>
  );
}
