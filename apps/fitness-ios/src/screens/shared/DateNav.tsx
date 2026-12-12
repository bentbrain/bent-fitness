import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import type { StaticScreenProps } from "@react-navigation/native";
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, View } from "react-native";
import {
  addMonths,
  calendarMonth,
  calendarYear,
  dateNav,
  dateNavCopy,
  dateShortcuts,
  monthOf,
  shortDay,
} from "@bent/fitness-contracts/date-nav";
import { weekCopy } from "@bent/fitness-contracts/week";
import type { DateScreen } from "@bent/fitness-contracts/date-nav";
import { useAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { useMotionAllowed } from "../../ui/motion";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";

/** The space between the card's rows, in points (gap-1.5). */
const rowGap = 6;
/** How far the card's text grows with the system text size. */
const textScale = 1.6;
/** How far the calendar's day numbers grow, so two digits fit their circle. */
const dayScale = 1.4;

/** The cards listening for a choice in the calendar sheet. */
const choosers = new Set<(screen: DateScreen) => void>();

/** Shows `next` and tells VoiceOver which day now shows. */
function useChangeDate(screen: DateScreen) {
  const { today, setDate } = useAccount();
  return (next: string) => {
    setDate(next);
    AccessibilityInfo.announceForAccessibility(dateNav(screen, next, today).announcement);
  };
}

/**
 * The day Week, Food and Bodyweight show, in words: "Today" or "Fri 4 Dec"
 * over the full date or how far away it is, or the week on Week. ‹ and ›
 * step a day (a week on Week), the date opens the calendar, and on any
 * other day Back to today returns to the current day. The
 * three screens share the chosen day; new entries use it.
 *
 * On Week the return button sits beside the steps at standard text sizes.
 * Other cards keep one height: Back to today's row is always laid out, and on
 * today the date moves down to centre across both rows, so nothing below
 * moves when the button comes or goes. Week also lays out the line that
 * names the chosen day, and on today moves down half that line too.
 *
 * The calendar opens as a sheet on the root stack, so it also opens over
 * Week's day sheet. `onChoose` runs after any day is chosen there, the
 * shown day included.
 */
export function DateNav({
  screen,
  className,
  onChoose,
}: {
  screen: DateScreen;
  className?: string;
  onChoose?: () => void;
}) {
  const { date, today } = useAccount();
  const nav = dateNav(screen, date, today);
  const large = useLargeText();
  const compact = screen === "week" && !large;
  const motion = useMotionAllowed();
  const navigation = useNavigation();
  const change = useChangeDate(screen);
  const chosen = useEffectEvent(() => onChoose?.());
  useEffect(() => {
    const listener = (from: DateScreen) => {
      if (from === screen) chosen();
    };
    choosers.add(listener);
    return () => {
      choosers.delete(listener);
    };
  }, [screen]);
  // How far the date moves down on today: half the Back to today row, and
  // on Week half the chosen day's line.
  const [offset, setOffset] = useState(0);
  const [chosenLine, setChosenLine] = useState(0);
  const shift = useRef(new Animated.Value(nav.away ? 0 : 1)).current;
  useEffect(() => {
    const value = nav.away ? 0 : 1;
    if (!motion) {
      shift.setValue(value);
      return;
    }
    Animated.timing(shift, {
      toValue: value,
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [nav.away, motion, shift]);

  const steps = (direction: "previous" | "next") => {
    // Null past either end of the calendar.
    const target = nav[direction].date;
    return (
      <IconButton
        icon={direction === "previous" ? "chevron.left" : "chevron.right"}
        label={nav[direction].label}
        tone="bare"
        size="lg"
        disabled={!target}
        onPress={() => target && change(target)}
        testID={`date-${direction}`}
      />
    );
  };
  // Each line keeps to one line, and its text stops growing at 1.6 times, so
  // the card is one height on every day at every text size.
  const line = {
    numberOfLines: 1,
    maxFontSizeMultiplier: textScale,
    adjustsFontSizeToFit: true,
    minimumFontScale: 0.7,
  };
  const chooser = (
    <Pressable
      onPress={() => {
        haptic("selection");
        navigation.navigate("DateCalendar", { screen });
      }}
      accessibilityRole="button"
      accessibilityLabel={nav.chooseLabel}
      accessibilityHint={nav.away && screen !== "week" ? dateNavCopy.entriesHint : undefined}
      className={cn(
        "min-h-11 items-center justify-center rounded-control px-2 py-1 active:bg-card-alt",
        !large && "flex-1",
        compact && "min-h-[72px]",
      )}
      testID="date-pick"
    >
      <AppText textRole="headline" weight="bold" {...line} className="text-center">
        {nav.title}
      </AppText>
      <View className="max-w-full flex-row items-center gap-1">
        <AppText textRole="footnote" tone="muted" numeric {...line} className="shrink text-center">
          {nav.detail}
        </AppText>
        <Symbol name="chevron.down" size={11} weight="semibold" tintColorClassName="accent-foreground-muted" />
      </View>
      {screen === "week" && (!compact || nav.chosen) ? (
        <AppText
          textRole="footnote"
          tone="muted"
          numeric
          {...line}
          onLayout={compact ? undefined : (event) => setChosenLine(event.nativeEvent.layout.height)}
          className={cn("text-center", !nav.chosen && "opacity-0")}
        >
          {nav.chosen ?? " "}
        </AppText>
      ) : null}
    </Pressable>
  );
  if (compact) {
    return (
      <View testID="date-nav" className={cn("flex-row items-center rounded-card bg-card-alt px-1", className)}>
        {steps("previous")}
        {chooser}
        {steps("next")}
        {nav.back ? (
          <Button
            label={weekCopy.today}
            icon="arrow.uturn.backward"
            size="compact"
            tone="bare"
            accessibilityLabel={nav.back.label}
            onPress={() => change(today)}
            testID="date-today"
            className="min-h-11 flex-col gap-0 px-1"
          />
        ) : null}
      </View>
    );
  }

  const back = (
    <Button
      // On today the button is laid out unseen, at the size it will have.
      label={nav.back?.text ?? `${dateNavCopy.backToToday} · ${shortDay(today, today)}`}
      accessibilityLabel={nav.back?.label}
      icon="arrow.uturn.backward"
      tone="secondary"
      fullWidth
      onPress={() => {
        // The button goes once today shows; VoiceOver hears the day.
        change(today);
      }}
      testID="date-today"
    />
  );

  return (
    <View
      className={cn("gap-1.5 rounded-card border border-border bg-card p-1.5 border-continuous", className)}
      testID="date-nav"
    >
      <Animated.View
        // eslint-disable-next-line no-restricted-syntax -- the date's move to the centre is an animated value.
        style={{
          transform: [
            { translateY: shift.interpolate({ inputRange: [0, 1], outputRange: [0, offset + chosenLine / 2] }) },
          ],
        }}
      >
        <View className={cn(large ? "gap-1" : "flex-row items-center gap-1")}>
          {large ? (
            <>
              {chooser}
              {/* At accessibility text sizes the date takes the full width and the steps sit below it. */}
              <View className="flex-row justify-between">
                {steps("previous")}
                {steps("next")}
              </View>
            </>
          ) : (
            <>
              {steps("previous")}
              {chooser}
              {steps("next")}
            </>
          )}
        </View>
      </Animated.View>
      <Animated.View
        onLayout={(event) => setOffset((event.nativeEvent.layout.height + rowGap) / 2)}
        // eslint-disable-next-line no-restricted-syntax -- Back to today fades with an animated value.
        style={{ opacity: shift.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}
        pointerEvents={nav.away ? "auto" : "none"}
        accessibilityElementsHidden={!nav.away}
        importantForAccessibility={nav.away ? "auto" : "no-hide-descendants"}
      >
        {back}
      </Animated.View>
    </View>
  );
}

/**
 * The calendar sheet, a root route: shortcuts, then a month that pages by
 * month or jumps by month and year, and Back to today. Its title and Done
 * sit in the sheet's navigation bar, which keeps clear of the status bar.
 */
export function DateCalendar({ route }: StaticScreenProps<{ screen: DateScreen }>) {
  const { screen } = route.params;
  const navigation = useNavigation();
  const change = useChangeDate(screen);
  useLayoutEffect(() => {
    navigation.setOptions({
      // The title grows with the text size up to 1.4 times, as Done does, and
      // shrinks to keep one line beside Done on the narrowest iPhones.
      headerTitle: () => (
        <AppText
          weight="semibold"
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          maxFontSizeMultiplier={1.4}
          className="shrink text-[17px]"
          testID="date-sheet-title"
        >
          {dateNavCopy.chooseDate}
        </AppText>
      ),
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => navigation.goBack()}
          className="min-h-11 min-w-11 items-center justify-center px-1 active:opacity-60"
          testID="date-sheet-done"
        >
          <AppText weight="semibold" maxFontSizeMultiplier={1.4}>
            {dateNavCopy.done}
          </AppText>
        </Pressable>
      ),
    });
  }, [navigation]);
  return (
    <CalendarBody
      screen={screen}
      onChoose={(next) => {
        change(next);
        for (const chooser of choosers) chooser(screen);
        navigation.goBack();
      }}
    />
  );
}

function CalendarBody({ screen, onChoose }: { screen: DateScreen; onChoose: (date: string) => void }) {
  const { date, today } = useAccount();
  const [month, setMonth] = useState(monthOf(date));
  const [jump, setJump] = useState(false);
  const calendar = calendarMonth(screen, month, date, today);
  const year = calendarYear(Number(month.slice(0, 4)), date, today);
  const title = jump ? year.title : calendar.title;
  // Null at either end of the calendar.
  const earlier = addMonths(month, jump ? -12 : -1);
  const later = addMonths(month, jump ? 12 : 1);
  // The sheet's first child is its scroll view, so a swipe up on the
  // calendar expands the sheet before it scrolls.
  return (
    <ScrollView
      className="flex-1 bg-card"
      contentContainerClassName="gap-4 px-4 pt-3 pb-safe-offset-4"
      testID="date-sheet"
    >
      <View className="flex-row flex-wrap gap-2">
        {dateShortcuts(screen, date, today).map((shortcut) => (
          <Pressable
            key={shortcut.label}
            onPress={() => {
              haptic("selection");
              onChoose(shortcut.date);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: shortcut.chosen }}
            className={cn(
              "min-h-10 justify-center rounded-full border px-3.5 active:opacity-70",
              shortcut.chosen ? "border-foreground bg-volt" : "border-border-strong bg-card",
            )}
          >
            <AppText textRole="footnote" weight="semibold" tone={shortcut.chosen ? "onVolt" : "default"}>
              {shortcut.label}
            </AppText>
          </Pressable>
        ))}
      </View>
      <View className="gap-2">
        <View className="flex-row items-center justify-between">
          <IconButton
            icon="chevron.left"
            label={jump ? dateNavCopy.previousYear : dateNavCopy.previousMonth}
            tone="bare"
            disabled={!earlier}
            onPress={() => earlier && setMonth(earlier)}
          />
          <Pressable
            onPress={() => setJump(!jump)}
            accessibilityRole="button"
            accessibilityLabel={`${dateNavCopy.chooseMonth}, ${title}`}
            accessibilityState={{ expanded: jump }}
            // At large text sizes the heading wraps between the paging buttons.
            className="min-h-11 shrink flex-row items-center justify-center gap-1 rounded-full px-3 active:opacity-70"
            testID="date-sheet-month"
          >
            <AppText textRole="headline" weight="bold" maxFontSizeMultiplier={textScale} className="shrink text-center">
              {title}
            </AppText>
            <Symbol
              name={jump ? "chevron.up" : "chevron.down"}
              size={13}
              weight="semibold"
              tintColorClassName="accent-foreground"
            />
          </Pressable>
          <IconButton
            icon="chevron.right"
            label={jump ? dateNavCopy.nextYear : dateNavCopy.nextMonth}
            tone="bare"
            disabled={!later}
            onPress={() => later && setMonth(later)}
          />
        </View>
        {jump ? (
          <View className="flex-row flex-wrap" accessibilityLabel={dateNavCopy.chooseMonth}>
            {year.months.map((item) => (
              <View key={item.month} className="w-1/3 p-1">
                <Pressable
                  onPress={() => {
                    haptic("selection");
                    setMonth(item.month);
                    setJump(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}${item.current ? ", this month" : ""}`}
                  accessibilityState={{ selected: item.chosen }}
                  className={cn(
                    "min-h-11 items-center justify-center rounded-full active:opacity-70",
                    item.current && "bg-foreground",
                    item.chosen && "border-2 border-foreground bg-volt",
                  )}
                >
                  <AppText
                    weight="semibold"
                    tone={item.chosen ? "onVolt" : "default"}
                    className={cn(item.current && !item.chosen && "text-screen")}
                  >
                    {item.short}
                  </AppText>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <View className="gap-1">
            <View className="flex-row" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {calendar.weekdays.map((initial, index) => (
                <AppText key={index} textRole="label" weight="semibold" tone="muted" className="flex-1 text-center">
                  {initial}
                </AppText>
              ))}
            </View>
            {calendar.weeks.map((week) => (
              <View key={week.key} className={cn("flex-row rounded-full", week.chosenWeek && "bg-card-alt")}>
                {week.days.map((day) => {
                  const at = day.date;
                  // Past either end of the calendar, a cell stays empty.
                  if (at === null) return <View key={day.key} className="flex-1" />;
                  return (
                    <View key={day.key} className="flex-1 items-center">
                      <Pressable
                        onPress={() => {
                          haptic("selection");
                          onChoose(at);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={day.label}
                        accessibilityState={{ selected: day.chosen }}
                        className={cn(
                          "size-10 items-center justify-center rounded-full active:opacity-70",
                          day.today && !day.chosen && "bg-foreground",
                          day.chosen && "border-2 border-foreground bg-volt",
                        )}
                        testID={`date-sheet-day-${at}`}
                      >
                        {/* Today's date sits in a filled circle in the text colour, also on the chosen day, which is volt inside a ring so the two differ in shape. */}
                        <View
                          className={cn(
                            "size-8 items-center justify-center rounded-full",
                            day.today && day.chosen && "bg-volt-foreground",
                          )}
                        >
                          <AppText
                            weight={day.today || day.chosen ? "bold" : "regular"}
                            numeric
                            numberOfLines={1}
                            maxFontSizeMultiplier={dayScale}
                            adjustsFontSizeToFit
                            className={cn(day.today && !day.chosen && "text-screen")}
                            tone={
                              day.today
                                ? day.chosen
                                  ? "volt"
                                  : "default"
                                : day.chosen
                                  ? "onVolt"
                                  : day.inMonth
                                    ? "default"
                                    : "muted"
                            }
                          >
                            {day.day}
                          </AppText>
                        </View>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </View>
      {date !== today ? (
        <Button
          label={dateNavCopy.backToToday}
          icon="arrow.uturn.backward"
          tone="secondary"
          fullWidth
          onPress={() => onChoose(today)}
          testID="date-sheet-today"
        />
      ) : null}
    </ScrollView>
  );
}
