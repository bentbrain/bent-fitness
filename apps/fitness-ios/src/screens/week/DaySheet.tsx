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
import { Animated, Easing, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";
import { withUniwind } from "uniwind";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { SheetGrabber, useSheetDrag } from "../../ui/SheetDrag";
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

const AnimatedView = withUniwind(Animated.View);

type Card = ReturnType<typeof dayCards>[number];

/** The grabber's VoiceOver actions. */
const sheetCopy = { expand: "Expand", collapse: "Collapse", close: "Close" };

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

/** The sheet's detents, raised first. */
const expandedDetent = 0;
const compactDetent = 1;
const closedDetent = 2;

/** Room below the closed sheet for its shadow. */
const closedShadow = 24;

/**
 * The selected day as a sheet above the tab bar. Compact is one row, so
 * the whole week stays visible: the session's colour, name, status, two
 * facts and its main action. Expanded adds the date, the large title, the
 * exercises or run, every action and what comes next.
 *
 * Drag the grabber or the compact row up to expand and down to collapse or
 * close; in the expanded sheet, a drag down moves the sheet once the day
 * is scrolled to its top. The sheet follows the finger and settles by
 * position and speed. A tap on the grabber switches between the sizes.
 * VoiceOver offers Expand, Collapse and Close on the grabber, and the
 * escape gesture closes the sheet. Choosing a day shows it again.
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
  const { height: screenHeight } = useWindowDimensions();
  const motion = useMotionAllowed();
  const [expanded, setExpanded] = useState(false);
  const [sizes, setSizes] = useState({ grabber: 0, compact: 0, expanded: 0 });
  const scroll = useRef<ScrollViewInstance>(null);
  const atTop = useRef(true);
  const openDay = useOpenDay(day, motion);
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

  // Both sizes stay laid out. The sheet slides so the compact row, the
  // whole day or nothing shows above the tab bar.
  const measured = sizes.grabber > 0 && sizes.compact > 0 && sizes.expanded > 0;
  const compactAt = Math.max(0, sizes.expanded - sizes.compact);
  const closedAt = sizes.grabber + Math.max(sizes.expanded, sizes.compact) + bottom + closedShadow;
  const detent = !open ? closedDetent : expanded ? expandedDetent : compactDetent;

  const measure = (part: keyof typeof sizes) => (event: LayoutChangeEvent) => {
    const value = Math.round(event.nativeEvent.layout.height);
    setSizes((current) => (current[part] === value ? current : { ...current, [part]: value }));
  };

  const resize = (next: boolean) => {
    setExpanded(next);
    // The day starts at its top each time it expands.
    if (!next) scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const close = () => {
    resize(false);
    onClose();
  };

  // VoiceOver's Close action and escape gesture.
  const dismiss = () => {
    haptic("selection");
    close();
  };

  const toggle = () => {
    haptic("selection");
    resize(!expanded);
  };

  const drag = useSheetDrag({
    positions: [0, compactAt, closedAt],
    index: detent,
    motion,
    onChange: (next) => (next === closedDetent ? close() : resize(next === expandedDetent)),
    // The compact row always moves the sheet. The expanded day moves it
    // down only once it is scrolled to its top; otherwise the day scrolls.
    claimContent: (gesture) => !expanded || (atTop.current && gesture.dy > 0),
  });

  const compactOpacity = drag.position.interpolate({
    inputRange: [compactAt * 0.4, Math.max(compactAt, compactAt * 0.4 + 1)],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const expandedOpacity = drag.position.interpolate({
    inputRange: [0, Math.max(compactAt * 0.6, 1)],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  // The week leaves room below its last day for the compact sheet.
  const reserved = open && measured ? sizes.grabber + sizes.compact : 0;
  useEffect(() => {
    onCompactHeight(reserved);
  }, [onCompactHeight, reserved]);

  return (
    <AnimatedView
      className={cn(
        "absolute inset-x-0 rounded-t-[24px] border-t border-border bg-card shadow-lg border-continuous",
        !measured && "opacity-0",
      )}
      // eslint-disable-next-line no-restricted-syntax -- the sheet runs behind the tab bar, whose height iOS reports at runtime, and follows the finger.
      style={{ bottom: 0, paddingBottom: bottom, transform: [{ translateY: drag.position }] }}
      pointerEvents={open ? "box-none" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      onAccessibilityEscape={dismiss}
      accessibilityLabel={day === today ? `Today, ${formatDate(day)}` : formatDate(day)}
      testID="day-panel"
    >
      <View onLayout={measure("grabber")}>
        <SheetGrabber
          handlers={drag.grabberHandlers}
          label={expanded ? weekCopy.collapse : weekCopy.expand}
          expanded={expanded}
          onPress={toggle}
          actions={[
            expanded
              ? { name: "collapse", label: sheetCopy.collapse, run: toggle }
              : { name: "expand", label: sheetCopy.expand, run: toggle },
            { name: "close", label: sheetCopy.close, run: dismiss },
          ]}
          testID="day-sheet-handle"
        />
      </View>
      <AnimatedView
        {...drag.contentHandlers}
        // eslint-disable-next-line no-restricted-syntax -- the open-day rise and fade are animated values, and the compact row may be the taller part.
        style={[openDay, { minHeight: sizes.compact }]}
      >
        <AnimatedView
          // eslint-disable-next-line no-restricted-syntax -- the expanded day fades in as the sheet rises.
          style={{ opacity: expandedOpacity }}
          pointerEvents={expanded ? "auto" : "none"}
          accessibilityElementsHidden={!expanded}
          importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
          onLayout={measure("expanded")}
        >
          <ScrollView
            ref={scroll}
            // eslint-disable-next-line no-restricted-syntax -- the expanded sheet stops short of the screen's top.
            style={{ maxHeight: screenHeight * 0.62 }}
            contentContainerClassName="gap-5 px-4 pt-1 pb-5"
            scrollEventThrottle={16}
            onScroll={({ nativeEvent }) => {
              atTop.current = nativeEvent.contentOffset.y <= 0;
            }}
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
        </AnimatedView>
        <AnimatedView
          className={cn(
            "absolute inset-x-0 top-0 flex-row items-center gap-3 px-4 pt-1 pb-4",
            large && "flex-col items-stretch",
          )}
          // eslint-disable-next-line no-restricted-syntax -- the compact row fades out as the sheet rises.
          style={{ opacity: compactOpacity }}
          pointerEvents={expanded ? "none" : "auto"}
          accessibilityElementsHidden={expanded}
          importantForAccessibility={expanded ? "no-hide-descendants" : "auto"}
          onLayout={measure("compact")}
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
        </AnimatedView>
      </AnimatedView>
    </AnimatedView>
  );
}
