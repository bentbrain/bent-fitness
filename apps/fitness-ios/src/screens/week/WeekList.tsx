import { addDays, completedActivity, formatDate, formatShortDate } from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import {
  isActiveSession,
  dayInfo,
  planStateOf,
  sessionFacts,
  sessionFactsText,
  sessionKindOf,
  strayActiveWorkout,
  weekCopy,
  weekDays,
} from "@bent/fitness-contracts/week";
import { Pressable, View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { SessionFactsLine } from "./SessionFactsLine";
import { activeWorkout } from "./logic";

/** The week's dates with steps to the weeks either side, and a way back to today. */
export function WeekNav({ monday }: { monday: string }) {
  const { date, today, setDate } = useConfiguredAccount();
  const away = date !== today;
  const large = useLargeText();
  const range = (
    <AppText textRole="headline" weight="semibold" accessibilityRole="header" numeric className="shrink">
      {formatShortDate(monday).replace(/^\S+ /, "")} – {formatShortDate(addDays(monday, 6)).replace(/^\S+ /, "")}
    </AppText>
  );
  return (
    <View className={cn(large && "gap-1")} testID="week-nav">
      {/* At accessibility text sizes the dates take their own line above the steps. */}
      {large ? range : null}
      <View className="flex-row items-center gap-1">
        <IconButton
          icon="chevron.left"
          label={weekCopy.previousWeek}
          size="sm"
          tone="bare"
          onPress={() => setDate(addDays(date, -7))}
          testID="week-previous"
        />
        {large ? null : range}
        <IconButton
          icon="chevron.right"
          label={weekCopy.nextWeek}
          size="sm"
          tone="bare"
          onPress={() => setDate(addDays(date, 7))}
          testID="week-next"
        />
        {away ? (
          <Button
            label={weekCopy.today}
            tone="secondary"
            size="compact"
            className="ml-auto"
            onPress={() => {
              haptic("selection");
              setDate(today);
            }}
            testID="date-today"
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * One row per day: the weekday and date, each session's colour, name and
 * facts, and its status circle. The selected day is volt and today's date
 * sits in a filled circle. Each row reads as one sentence, such as
 * "Fri 4 Dec, today, Strength B, planned, 35 min, 6 exercises".
 * Choosing the selected day again calls `onChooseSelected`.
 */
export function WeekList({ monday, onChooseSelected }: { monday: string; onChooseSelected: () => void }) {
  const { settings, sync, today, date, setDate } = useConfiguredAccount();
  const activity = completedActivity(sync.records);
  const active = activeWorkout(sync.records)?.data;
  const large = useLargeText();
  return (
    <View accessibilityLabel="Training week" testID="week-list">
      {weekDays(monday).map((day, index) => {
        const info = dayInfo(settings, activity, day, today);
        const selected = day === date;
        const isToday = day === today;
        const [weekday = "", number = ""] = formatShortDate(day).split(" ");
        const sessions = info.sessions.map((session) => {
          const inProgress = isActiveSession(active, day, session.plan);
          const facts = sessionFacts(session, sync.records);
          const state = planStateOf(session.state, inProgress);
          return {
            key: session.plan.id ?? "regular",
            name: session.name,
            kind: sessionKindOf(settings, session.plan),
            facts,
            state,
            added: Boolean(session.plan.id),
            spoken: [
              session.name,
              planStateLabel(state, Boolean(session.plan.id)).toLowerCase(),
              sessionFactsText(facts),
            ]
              .filter(Boolean)
              .join(", "),
          };
        });
        // A workout started from another day's plan shows on its own date.
        const stray = strayActiveWorkout(
          active,
          day,
          info.sessions.map(({ plan }) => plan),
        );
        if (stray?.kind === "workout") {
          const sets = stray.exercises.flatMap((exercise) => exercise.sets);
          const facts = { kind: "sets", done: sets.filter((set) => set.done).length, total: sets.length } as const;
          const routine = settings.routines.find(({ id }) => id === stray.routineId);
          sessions.push({
            key: "active",
            name: stray.name,
            kind: sessionKindOf(settings, { type: "strength", routine }),
            facts,
            state: "inProgress",
            added: true,
            spoken: [stray.name, planStateLabel("inProgress", true).toLowerCase(), sessionFactsText(facts)].join(", "),
          });
        }
        const restState = info.state === "done" ? "done" : "rest";
        const label = [
          formatDate(day),
          isToday ? "today" : undefined,
          ...(sessions.length
            ? sessions.map(({ spoken }) => spoken)
            : [info.state === "done" ? `${weekCopy.rest}, ${info.status.toLowerCase()}` : weekCopy.rest]),
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <Pressable
            key={day}
            testID={`week-day-${day}`}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return onChooseSelected();
              haptic("selection");
              setDate(day);
            }}
            className={cn(
              "min-h-16 flex-row items-center gap-3 px-4 py-3 active:opacity-70",
              index > 0 && "border-t border-border",
              selected && "bg-volt",
              large && "flex-col items-stretch",
            )}
          >
            <View className={cn("flex-row items-center gap-2", !large && "w-[58px]")}>
              <AppText
                weight="semibold"
                tone={selected ? "onVolt" : "muted"}
                className={cn("text-[12px] leading-4 tracking-[0.6px] uppercase", !large && "w-8")}
              >
                {weekday}
              </AppText>
              <View
                className={cn(
                  "items-center justify-center rounded-full",
                  large ? "min-h-7 min-w-7 px-1.5" : "size-7",
                  isToday && (selected ? "bg-volt-foreground" : "bg-primary"),
                )}
              >
                <AppText
                  weight="bold"
                  numeric
                  tone={isToday ? (selected ? "volt" : "inverse") : selected ? "onVolt" : "default"}
                  className="text-[16px] leading-5"
                >
                  {number}
                </AppText>
              </View>
            </View>
            {sessions.length ? (
              <View className={cn("gap-2.5", !large && "flex-1")}>
                {sessions.map((session) => (
                  <View key={session.key} className="flex-row items-center gap-3">
                    <SessionSwatch kind={session.kind} />
                    <View className="flex-1 gap-1">
                      <AppText
                        weight="semibold"
                        tone={selected ? "onVolt" : "default"}
                        numberOfLines={large ? undefined : 1}
                        className="text-[17px] leading-[22px]"
                      >
                        {session.name}
                      </AppText>
                      <SessionFactsLine facts={session.facts} kind={session.kind} onVolt={selected} />
                    </View>
                    <StatusCircle
                      state={session.state}
                      added={session.added}
                      surface={selected ? "volt" : "card"}
                      hidden
                    />
                  </View>
                ))}
              </View>
            ) : (
              <View className={cn("flex-row items-center gap-3", !large && "flex-1")}>
                <View className="size-2.5" />
                <AppText
                  weight="semibold"
                  tone={selected ? "onVolt" : "muted"}
                  className="flex-1 text-[17px] leading-[22px]"
                >
                  {weekCopy.rest}
                </AppText>
                <StatusCircle state={restState} surface={selected ? "volt" : "card"} hidden />
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
