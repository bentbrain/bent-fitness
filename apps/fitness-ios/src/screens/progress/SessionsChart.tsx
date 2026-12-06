import { planStateLabels, sessionKinds } from "@bent/fitness-contracts/logbook";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  dayPlanDetail,
  weekPlanCopy,
  weekPlanCount,
  weekPlanDate,
  weekPlanDayLetters,
  weekPlanDays,
  weekPlanHeadline,
  weekPlanLabel,
  weekPlanRowLabel,
  weekPlanTitle,
} from "@bent/fitness-contracts/progress";
import type { WeekPlan, WeekPlanDay } from "@bent/fitness-contracts/progress";
import { sessionKindName } from "@bent/fitness-contracts/week";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { useTabNavigation } from "../../navigation/hooks";
import { MarkBadge, SessionMark, TodayRing } from "../../ui/SessionMark";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { cn } from "../../ui/utils";

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** The grid's columns: the week, Monday to Sunday and Done. */
const labelColumn = "w-11";
const countColumn = "w-11 items-end";

/** This week's planned sessions done, large, with what's not recorded and still to go beside it. */
function Headline({ week }: { week: WeekPlan }) {
  const headline = weekPlanHeadline(week);
  return (
    <View className="flex-row items-end justify-between gap-3" testID="progress-sessions-headline">
      <View className="shrink">
        <AppText weight="semibold" tone="muted" className="text-[13px] leading-4">
          {weekPlanTitle(week)}
        </AppText>
        <AppText weight="bold" numeric className="font-mono text-[30px] leading-[34px] tracking-tight">
          {headline.done}
          <AppText weight="semibold" tone="muted" className="font-sans text-base tracking-normal">
            {` ${headline.of}`}
          </AppText>
        </AppText>
      </View>
      <View className="items-end">
        {headline.notRecorded ? (
          <AppText weight="semibold" tone="missed" className="text-xs leading-4">
            {headline.notRecorded}
          </AppText>
        ) : null}
        {headline.toGo ? (
          <AppText weight="semibold" tone="muted" className="text-xs leading-4">
            {headline.toGo}
          </AppText>
        ) : null}
        {week.met ? (
          <View className="flex-row items-center gap-1">
            <Symbol name="checkmark.circle.fill" size={14} tintColorClassName="accent-done" />
            <AppText weight="semibold" tone="done" className="text-xs leading-4">
              {weekPlanCopy.planMet}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A day's mark: its first session's letter, with "+1" when more share the day, or a dot on a rest day. */
function DayMark({ day }: { day: WeekPlanDay }) {
  const [first, ...more] = day.sessions;
  if (!first)
    return (
      <View className="size-7 items-center justify-center">
        <View className="size-1 rounded-full bg-border-strong" />
      </View>
    );
  return (
    <SessionMark
      kind={first.kind}
      state={first.state}
      badge={more.length ? `+${more.length}` : first.added ? "+" : undefined}
    />
  );
}

/** The key: each session letter shown, then the state shapes and today's ring. */
function Key({ kinds }: { kinds: SessionKind[] }) {
  const { settings } = useConfiguredAccount();
  const sample = kinds[0] ?? "a";
  const item = "flex-row items-center gap-1.5";
  const text = "text-[11px] leading-4";
  return (
    <View className="gap-1.5" {...hidden}>
      <View className="flex-row flex-wrap gap-x-3.5 gap-y-1.5">
        {kinds.map((kind) => (
          <View key={kind} className={item}>
            <SessionMark kind={kind} state="done" size="key" />
            <AppText weight="semibold" tone="muted" className={text}>
              {sessionKindName(settings, kind)}
            </AppText>
          </View>
        ))}
      </View>
      <View className="flex-row flex-wrap gap-x-3.5 gap-y-1.5">
        {(["done", "planned", "notRecorded"] as const).map((state) => (
          <View key={state} className={item}>
            <SessionMark kind={sample} state={state} size="key" />
            <AppText weight="semibold" tone="muted" className={text}>
              {planStateLabels[state]}
            </AppText>
          </View>
        ))}
        <View className={item}>
          <MarkBadge>+</MarkBadge>
          <AppText weight="semibold" tone="muted" className={text}>
            {weekPlanCopy.added}
          </AppText>
        </View>
        <View className={item}>
          <View className="size-3.5 rounded-[5px] border-[1.5px] border-foreground border-continuous" />
          <AppText weight="semibold" tone="muted" className={text}>
            {weekPlanCopy.today}
          </AppText>
        </View>
      </View>
    </View>
  );
}

/** A week's Done column: planned sessions done of planned, a check once met, and added ones apart. */
function WeekCount({ week }: { week: WeekPlan }) {
  const count = weekPlanCount(week);
  return (
    <View className="items-end">
      <View className="flex-row items-center gap-1">
        <AppText
          weight="semibold"
          numeric
          tone={week.met ? "done" : week.current ? "default" : "muted"}
          maxFontSizeMultiplier={1.3}
          className="font-mono text-[11px] leading-[14px]"
        >
          {count.count}
        </AppText>
        {week.met ? <Symbol name="checkmark.circle.fill" size={14} tintColorClassName="accent-done" /> : null}
      </View>
      {count.added ? (
        <AppText
          weight="semibold"
          numeric
          tone="muted"
          maxFontSizeMultiplier={1.3}
          className="font-mono text-[11px] leading-[14px]"
        >
          {count.added}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * Sessions per week as a Monday-to-Sunday grid, one row per week with this
 * week last. Each session is a lettered square in its session colour and
 * state shape, a rest day is a dot and today has a thin ring. The Done
 * column counts planned sessions done, with added ones apart, and a check
 * once the plan is met. A week's row opens it on Week, and VoiceOver reads
 * it as one sentence with its days after. A day with more than one session
 * lists them all when tapped.
 */
export function SessionsChart({ weeks }: { weeks: WeekPlan[] }) {
  const { today, setDate } = useConfiguredAccount();
  const navigation = useTabNavigation<"ProgressTab">();
  const [open, setOpen] = useState<string | null>(null);
  const current = weeks.find((week) => week.current);
  const todayColumn = current?.days.findIndex((day) => day.date === today) ?? -1;
  const shown = sessionKinds.filter((kind) =>
    weeks.some((week) => week.days.some((day) => day.sessions.some((session) => session.kind === kind))),
  );
  const openDay = weeks.flatMap((week) => week.days).find((day) => day.date === open);
  return (
    <View className="gap-3" testID="progress-sessions">
      {current ? <Headline week={current} /> : null}
      <View className="gap-0.5">
        <View className="flex-row items-center gap-x-0.5 pb-0.5" {...hidden}>
          <View className={labelColumn} />
          {weekPlanDayLetters.map((letter, index) => (
            <AppText
              key={index}
              weight="semibold"
              tone={index === todayColumn ? "default" : "muted"}
              maxFontSizeMultiplier={1.3}
              className="flex-1 text-center text-[10px] leading-3"
            >
              {letter}
            </AppText>
          ))}
          <View className={countColumn}>
            <AppText weight="semibold" tone="muted" maxFontSizeMultiplier={1.3} className="text-[10px] leading-3">
              {weekPlanCopy.done}
            </AppText>
          </View>
        </View>
        {weeks.map((week) => (
          <Pressable
            key={week.monday}
            accessibilityRole="button"
            accessibilityLabel={weekPlanLabel(week)}
            accessibilityValue={{ text: weekPlanDays(week) }}
            accessibilityHint={weekPlanCopy.rowHint}
            onPress={() => {
              haptic("selection");
              setDate(weekPlanDate(week, today));
              navigation.navigate("WeekTab", { screen: "Week" });
            }}
            className={cn(
              "flex-row items-center gap-x-0.5 rounded-xl py-1 border-continuous active:opacity-70",
              week.current && "bg-card-alt",
            )}
            testID={`progress-week-${week.monday}`}
          >
            <AppText
              weight="semibold"
              tone={week.current ? "default" : "muted"}
              maxFontSizeMultiplier={1.3}
              className={cn(labelColumn, "pl-1 text-[10px] leading-3")}
            >
              {weekPlanRowLabel(week)}
            </AppText>
            {week.days.map((day) => {
              const mark = (
                <TodayRing today={day.date === today}>
                  <DayMark day={day} />
                </TodayRing>
              );
              return (
                <View key={day.date} className="flex-1 items-center">
                  {day.sessions.length > 1 ? (
                    <Pressable
                      onPress={() => {
                        haptic("selection");
                        setOpen(open === day.date ? null : day.date);
                      }}
                      hitSlop={4}
                      testID={`progress-day-${day.date}`}
                    >
                      {mark}
                    </Pressable>
                  ) : (
                    mark
                  )}
                </View>
              );
            })}
            <View className={cn(countColumn, "pr-1")}>
              <WeekCount week={week} />
            </View>
          </Pressable>
        ))}
      </View>
      {openDay ? (
        <AppText weight="semibold" className="text-[13px] leading-[18px]" {...hidden} testID="progress-day-detail">
          {dayPlanDetail(openDay)}
        </AppText>
      ) : null}
      <Key kinds={shown} />
    </View>
  );
}
