import { completedActivity } from "@bent/fitness-contracts/domain";
import { dayInfo, weekDayDisplay, weekCopy, weekDays, weekSessionRows } from "@bent/fitness-contracts/week";
import { Pressable, View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { SessionFactsLine } from "./SessionFactsLine";
import { activeWorkout } from "./logic";

/**
 * One row per day: the weekday and date, each session's colour, name and
 * facts, and its status circle. The selected day is tinted and today's date
 * sits in a filled circle. Each row reads as one sentence, such as
 * "Fri 4 Dec, today, Strength B, planned, 35 min, 6 exercises".
 * Choosing a day calls `onChoose`, which opens its plan.
 */
export function WeekList({
  monday,
  onChoose,
  compact,
}: {
  monday: string;
  compact: boolean;
  onChoose: (day: string) => void;
}) {
  const { settings, sync, today, date } = useConfiguredAccount();
  const activity = completedActivity(sync.records);
  const active = activeWorkout(sync.records)?.data;
  const large = useLargeText();
  return (
    <View accessibilityLabel="Training week" testID="week-list" className={cn(compact && "w-full flex-row p-1")}>
      {weekDays(monday).map((day, index) => {
        const info = dayInfo(settings, activity, day, today);
        const selected = day === date;
        const sessions = weekSessionRows(settings, info, day, sync.records, active);
        const { weekday, number, isToday, label, restState, marks } = weekDayDisplay(day, today, info, sessions);
        return (
          <Pressable
            key={day}
            testID={`week-day-${day}`}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={weekCopy.expand}
            accessibilityState={{ selected }}
            onPress={() => onChoose(day)}
            className={cn(
              "items-center active:opacity-70",
              compact
                ? "w-0 min-w-0 grow basis-0 gap-1 rounded-control border border-transparent py-2"
                : "min-h-16 flex-row gap-3 px-4 py-3",
              !compact && index > 0 && "border-t border-border",
              selected && "bg-primary-soft",
              compact && selected && "border-primary-line",
              large && "flex-col items-stretch",
            )}
          >
            <View
              className={cn("items-center", compact ? "gap-0.5" : "flex-row gap-2", !large && !compact && "w-[58px]")}
            >
              <AppText
                weight="semibold"
                numberOfLines={1}
                adjustsFontSizeToFit
                tone="muted"
                className={cn("text-[12px] leading-4 tracking-[0.6px] uppercase", !large && !compact && "w-8")}
              >
                {weekday}
              </AppText>
              <View
                className={cn(
                  "items-center justify-center rounded-full",
                  large ? "min-h-7 min-w-7 px-1.5" : "size-7",
                  isToday && "bg-primary",
                )}
              >
                <AppText weight="bold" numeric tone={isToday ? "inverse" : "default"} className="text-[16px] leading-5">
                  {number}
                </AppText>
              </View>
            </View>
            {compact ? (
              <View className="h-4 flex-row items-center justify-center gap-1">
                {typeof marks === "number" ? (
                  <AppText textRole="label" weight="semibold">
                    {marks}
                  </AppText>
                ) : marks.length ? (
                  marks.map((session) =>
                    session.swatch ? (
                      <SessionSwatch key={session.key} kind={session.swatch} size="sm" />
                    ) : (
                      <StatusCircle key={session.key} state={session.state} size={16} hidden />
                    ),
                  )
                ) : (
                  <StatusCircle state={restState} size={16} hidden />
                )}
              </View>
            ) : sessions.length ? (
              <View className={cn("gap-2.5", !large && "flex-1")}>
                {sessions.map((session) => (
                  <View key={session.key} className="flex-row items-center gap-3">
                    <SessionSwatch kind={session.kind} />
                    <View className="flex-1 gap-1">
                      <AppText
                        weight="semibold"
                        numberOfLines={large ? undefined : 1}
                        className="text-[17px] leading-[22px]"
                      >
                        {session.name}
                      </AppText>
                      <SessionFactsLine facts={session.facts} kind={session.kind} />
                    </View>
                    <StatusCircle state={session.state} added={session.added} hidden />
                  </View>
                ))}
              </View>
            ) : (
              <View className={cn("flex-row items-center gap-3", !large && "flex-1")}>
                <View className="size-2.5" />
                <AppText weight="semibold" tone="muted" className="flex-1 text-[17px] leading-[22px]">
                  {weekCopy.rest}
                </AppText>
                <StatusCircle state={restState} hidden />
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
