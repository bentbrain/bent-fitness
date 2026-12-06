import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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

/**
 * The day Week, Food and Bodyweight show, in words: "Today" or "Fri 4 Dec"
 * over the full date or how far away it is, or the week on Week. ‹ and ›
 * step a day (a week on Week), the date opens the calendar, and on any
 * other day a full-width Back to today button names where it goes. The
 * three screens share the chosen day; new entries use it.
 *
 * The card keeps one height: Back to today's row is always laid out, and on
 * today the date moves down to centre across both rows, so nothing below
 * moves when the button comes or goes.
 */
export function DateNav({ screen, className }: { screen: DateScreen; className?: string }) {
  const { date, today, setDate } = useAccount();
  const nav = dateNav(screen, date, today);
  const large = useLargeText();
  const motion = useMotionAllowed();
  const [open, setOpen] = useState(false);
  // How far the date moves down on today: half the Back to today row.
  const [offset, setOffset] = useState(0);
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

  function change(next: string) {
    setDate(next);
    AccessibilityInfo.announceForAccessibility(dateNav(screen, next, today).announcement);
  }

  const steps = (direction: "previous" | "next") => (
    <IconButton
      icon={direction === "previous" ? "chevron.left" : "chevron.right"}
      label={nav[direction].label}
      tone="bare"
      size="lg"
      onPress={() => change(nav[direction].date)}
      testID={`date-${direction}`}
    />
  );
  const chooser = (
    <Pressable
      onPress={() => {
        haptic("selection");
        setOpen(true);
      }}
      accessibilityRole="button"
      accessibilityLabel={nav.chooseLabel}
      accessibilityHint={nav.away && screen !== "week" ? dateNavCopy.entriesHint : undefined}
      className={cn(
        "min-h-11 items-center justify-center rounded-control px-2 py-1 active:bg-card-alt",
        !large && "flex-1",
      )}
      testID="date-pick"
    >
      <AppText textRole="headline" weight="bold" numberOfLines={large ? 2 : 1} className="text-center">
        {nav.title}
      </AppText>
      <View className="max-w-full flex-row items-center gap-1">
        <AppText textRole="footnote" tone="muted" numeric numberOfLines={large ? 2 : 1} className="shrink text-center">
          {nav.detail}
        </AppText>
        <Symbol name="chevron.down" size={11} weight="semibold" tintColorClassName="accent-foreground-muted" />
      </View>
    </Pressable>
  );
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
        style={{ transform: [{ translateY: shift.interpolate({ inputRange: [0, 1], outputRange: [0, offset] }) }] }}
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
      <CalendarSheet
        open={open}
        screen={screen}
        onClose={() => setOpen(false)}
        onChoose={(next) => {
          change(next);
          setOpen(false);
        }}
      />
    </View>
  );
}

/**
 * The calendar sheet: shortcuts, then a month that pages by month or jumps
 * by month and year, and Back to today.
 */
function CalendarSheet({
  open,
  screen,
  onClose,
  onChoose,
}: {
  open: boolean;
  screen: DateScreen;
  onClose: () => void;
  onChoose: (date: string) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable
          className="absolute inset-0 bg-backdrop"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          testID="date-sheet-close"
        />
        <View
          accessibilityViewIsModal
          className="gap-4 rounded-t-[26px] bg-card px-4 pt-2 border-continuous"
          // eslint-disable-next-line no-restricted-syntax -- the home indicator's inset is measured at runtime.
          style={{ paddingBottom: insets.bottom + 16 }}
          testID="date-sheet"
        >
          <View className="h-1.5 w-10 self-center rounded-full bg-border-strong" />
          {open ? <CalendarBody screen={screen} onClose={onClose} onChoose={onChoose} /> : null}
        </View>
      </View>
    </Modal>
  );
}

function CalendarBody({
  screen,
  onClose,
  onChoose,
}: {
  screen: DateScreen;
  onClose: () => void;
  onChoose: (date: string) => void;
}) {
  const { date, today } = useAccount();
  const [month, setMonth] = useState(monthOf(date));
  const [jump, setJump] = useState(false);
  const calendar = calendarMonth(screen, month, date, today);
  const year = calendarYear(Number(month.slice(0, 4)), date, today);
  const title = jump ? year.title : calendar.title;
  return (
    <>
      <View className="flex-row items-center justify-between gap-3">
        <AppText textRole="headline" weight="bold" accessibilityRole="header" className="flex-1">
          {dateNavCopy.chooseDate}
        </AppText>
        <Button label={dateNavCopy.done} tone="ink" size="compact" onPress={onClose} testID="date-sheet-done" />
      </View>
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
              shortcut.chosen ? "border-volt bg-volt" : "border-border-strong bg-card",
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
            onPress={() => setMonth(addMonths(month, jump ? -12 : -1))}
          />
          <Pressable
            onPress={() => setJump(!jump)}
            accessibilityRole="button"
            accessibilityLabel={`${dateNavCopy.chooseMonth}, ${title}`}
            accessibilityState={{ expanded: jump }}
            className="min-h-11 flex-row items-center gap-1 rounded-full px-3 active:opacity-70"
            testID="date-sheet-month"
          >
            <AppText textRole="headline" weight="bold">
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
            onPress={() => setMonth(addMonths(month, jump ? 12 : 1))}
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
                    item.current && "bg-primary",
                    item.chosen && "bg-volt",
                  )}
                >
                  <AppText weight="semibold" tone={item.chosen ? "onVolt" : item.current ? "inverse" : "default"}>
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
              <View key={week.monday} className={cn("flex-row rounded-full", week.chosenWeek && "bg-card-alt")}>
                {week.days.map((day) => (
                  <View key={day.date} className="flex-1 items-center">
                    <Pressable
                      onPress={() => {
                        haptic("selection");
                        onChoose(day.date);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={day.label}
                      accessibilityState={{ selected: day.chosen }}
                      className={cn(
                        "size-10 items-center justify-center rounded-full active:opacity-70",
                        day.today && !day.chosen && "bg-primary",
                        day.chosen && "bg-volt",
                      )}
                      testID={`date-sheet-day-${day.date}`}
                    >
                      {/* Today's date sits in a filled ink circle, also on the chosen volt day, as in Week's list. */}
                      <View
                        className={cn(
                          "size-8 items-center justify-center rounded-full",
                          day.today && day.chosen && "bg-volt-foreground",
                        )}
                      >
                        <AppText
                          weight={day.today || day.chosen ? "bold" : "regular"}
                          numeric
                          tone={
                            day.today
                              ? day.chosen
                                ? "volt"
                                : "inverse"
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
                ))}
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
    </>
  );
}
