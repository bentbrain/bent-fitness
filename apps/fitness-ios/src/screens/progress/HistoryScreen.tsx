import { useTabNavigation } from "../../navigation/hooks";
import type { StaticScreenProps } from "@react-navigation/native";
import { useHeaderHeight } from "@react-navigation/elements";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import { completedActivity, formatDate, formatShortDate } from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import { resultKindOf } from "@bent/fitness-contracts/progress";
import { runSessions, sessionFactsText } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { EmptyState, Notice } from "../../ui/Layout";
import type { ScrollHandle } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import { TabScreen } from "../../ui/TabScreen";
import { AppText, Eyebrow } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { SessionFactsLine } from "../week/SessionFactsLine";
import { confirm } from "./confirm";
import {
  correctionsByWorkout,
  groupByMonth,
  historyFacts,
  historySessions,
  removedWorkouts,
  sessionAdded,
  sessionName,
} from "./history";
import type { CorrectionEntry, SessionEntry } from "./history";
import { historyNotice } from "./notice";
import { WorkoutComparison } from "./WorkoutComparison";

/** The weekday and date, as the Week list shows them. */
function DateCell({ date, onVolt }: { date: string; onVolt: boolean }) {
  const large = useLargeText();
  const [weekday = "", number = ""] = formatShortDate(date).split(" ");
  return (
    <View className={cn("flex-row items-center gap-1.5", !large && "w-[58px]")}>
      <AppText
        weight="semibold"
        tone={onVolt ? "onVolt" : "muted"}
        className={cn("text-[11px] leading-4 uppercase", !large && "w-8")}
      >
        {weekday}
      </AppText>
      <AppText
        weight="semibold"
        numeric
        tone={onVolt ? "onVolt" : "default"}
        className="font-mono text-[15px] leading-5"
      >
        {number}
      </AppText>
    </View>
  );
}

/**
 * One past session: its date, colour, name, a pencil once corrected, its
 * sets or distance, and its status circle. The row reads as one sentence,
 * such as "Thu 3 Dec 2026, Strength A, added, done, 10 of 12 sets".
 */
function SessionRow({
  session,
  name,
  added,
  corrected,
  selected,
  onLayout,
}: {
  session: SessionEntry;
  name: string;
  added: boolean;
  corrected: boolean;
  selected: boolean;
  onLayout?: (y: number) => void;
}) {
  const navigation = useTabNavigation<"ProgressTab">();
  const { settings } = useConfiguredAccount();
  const large = useLargeText();
  const data = session.data;
  const kind = resultKindOf(settings, data);
  const facts = historyFacts(data);
  const label = [
    formatDate(data.date),
    name,
    planStateLabel("done", added).toLowerCase(),
    corrected ? "corrected" : undefined,
    sessionFactsText(facts),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Pressable
      testID={`history-${data.kind}-${session.id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onLayout={onLayout ? (event) => onLayout(event.nativeEvent.layout.y) : undefined}
      onPress={() => {
        haptic("selection");
        navigation.navigate("HistoryDetail", { recordId: session.id });
      }}
      className={cn(
        "min-h-14 flex-row items-center gap-3 border-t border-border px-3.5 py-3 active:opacity-70",
        selected && "bg-volt",
        large && "flex-col items-stretch",
      )}
    >
      <DateCell date={data.date} onVolt={selected} />
      <View className={cn("flex-row items-center gap-3", !large && "flex-1")}>
        <SessionSwatch kind={kind} />
        <AppText
          weight="semibold"
          tone={selected ? "onVolt" : "default"}
          numberOfLines={large ? undefined : 1}
          className={cn("text-[15px] leading-5", large ? "flex-1" : "shrink")}
        >
          {name}
        </AppText>
        {corrected ? (
          <Symbol
            name="pencil"
            size={14}
            tintColorClassName={selected ? "accent-volt-foreground" : "accent-foreground-muted"}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        {large ? null : (
          <>
            <View className="flex-1" />
            <SessionFactsLine facts={facts} kind={kind} onVolt={selected} className="justify-end" />
          </>
        )}
        <StatusCircle state="done" added={added} surface={selected ? "volt" : "card"} hidden />
      </View>
      {/* At accessibility text sizes the facts take their own line under the name. */}
      {large ? <SessionFactsLine facts={facts} kind={kind} onVolt={selected} /> : null}
    </Pressable>
  );
}

/** Removed workouts, each with Restore. One removed workout shows Restore on the row itself. */
function RemovedRows({ onRestore }: { onRestore: (correction: CorrectionEntry, name: string) => void }) {
  const { sync } = useConfiguredAccount();
  const [open, setOpen] = useState(false);
  const removed = removedWorkouts(sync.records);
  if (!removed.length) return null;
  const single = removed.length === 1 ? removed[0] : undefined;
  const restoreButton = (correction: CorrectionEntry, name: string) => (
    <Button
      label="Restore"
      tone="bare"
      size="compact"
      icon="clock.arrow.circlepath"
      accessibilityLabel={`Restore ${name}`}
      onPress={() => onRestore(correction, name)}
      testID={`history-restore-${correction.id}`}
    />
  );
  const summary = (
    <View className="flex-row items-center gap-3">
      <Symbol name="xmark" size={14} tintColorClassName="accent-foreground-muted" />
      <AppText tone="muted" className="shrink text-[15px] leading-5">
        Removed workouts
      </AppText>
      <AppText tone="muted" numeric className="font-mono text-[13px] leading-4">
        {removed.length}
      </AppText>
      <View className="flex-1" />
    </View>
  );
  if (single) {
    const name = `${single.original.data.name} on ${formatDate(single.original.data.date)}`;
    return (
      <View
        className="min-h-12 flex-row items-center gap-3 border-t border-border px-3.5 py-2"
        testID="history-removed"
      >
        <View className="flex-1" accessible accessibilityLabel={`Removed workouts: ${name}`}>
          {summary}
        </View>
        {restoreButton(single.correction, name)}
      </View>
    );
  }
  return (
    <View testID="history-removed">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Removed workouts, ${removed.length}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          haptic("selection");
          setOpen((value) => !value);
        }}
        className="min-h-12 flex-row items-center gap-3 border-t border-border px-3.5 py-3 active:opacity-70"
      >
        <View className="flex-1">{summary}</View>
        <Symbol
          name={open ? "chevron.up" : "chevron.down"}
          size={13}
          weight="semibold"
          tintColorClassName="accent-chevron"
        />
      </Pressable>
      {open
        ? removed.map(({ correction, original }) => {
            const name = `${original.data.name} on ${formatDate(original.data.date)}`;
            return (
              <View
                key={correction.id}
                className="min-h-12 flex-row items-center gap-3 border-t border-border py-2 pr-3.5 pl-10"
              >
                <View className="flex-1 flex-row items-center gap-3" accessible accessibilityLabel={name}>
                  <DateCell date={original.data.date} onVolt={false} />
                  <AppText tone="muted" className="shrink text-[15px] leading-5">
                    {original.data.name}
                  </AppText>
                </View>
                {restoreButton(correction, name)}
              </View>
            );
          })
        : null}
    </View>
  );
}

/**
 * Past workouts and runs by month, newest first, each opening its results.
 * A pencil marks a corrected workout. Removed workouts sit at the end with
 * Restore.
 */
export function HistoryScreen({ route }: StaticScreenProps<{ recordId?: string; focusRequest?: string } | undefined>) {
  const { recordId, focusRequest } = route.params ?? {};
  const { sync, settings, date, today } = useConfiguredAccount();
  const scroll = useRef<ScrollHandle>(null);
  const scrolledFor = useRef<string | null>(null);
  const anchor = useRef<{ key?: string; card?: number; group?: number; item?: number }>({});
  const headerHeight = useHeaderHeight();
  const notice = useSyncExternalStore(historyNotice.subscribe, historyNotice.get);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => () => historyNotice.set(""), []);

  const corrections = correctionsByWorkout(sync.records);
  const sessions = historySessions(sync.records);
  const runs = runSessions(settings, sync.records);
  const groups = groupByMonth(sessions, today);
  const activity = completedActivity(sync.records);
  const completedWorkout = notice?.workoutId;
  const completedSession = completedWorkout
    ? sessions.find((session) => session.data.kind === "workout" && session.id === completedWorkout)
    : undefined;
  const shownNotice = completedWorkout && !completedSession ? null : notice;
  // Finish selects the workout date. Keep its row highlighted, but leave
  // the comparison in view unless a specific result was requested.
  const chosen =
    sessions.find(({ id }) => id === recordId) ??
    (date === today ? undefined : sessions.find((session) => session.data.date <= date));
  const showCompletion = !recordId && completedSession?.data.date === date;
  const key = chosen && !showCompletion ? (focusRequest ?? `${chosen.id}:${date}`) : undefined;
  const noticeShown = useRef(shownNotice);
  // A History reused from further down keeps its scroll position, so a new
  // notice at the top scrolls back into view. A chosen result still waiting
  // to scroll into view keeps that scroll instead.
  useEffect(() => {
    if (shownNotice === noticeShown.current) return;
    noticeShown.current = shownNotice;
    if (!shownNotice || (key && scrolledFor.current !== key)) return;
    // The transparent header covers the top `headerHeight` points.
    scroll.current?.scrollTo({ y: -headerHeight, animated: true });
  }, [shownNotice, key, headerHeight]);
  // VoiceOver reads each notice once, including one already showing when History opens.
  const announced = useRef<typeof shownNotice>(null);
  useEffect(() => {
    if (!shownNotice || shownNotice === announced.current) return;
    announced.current = shownNotice;
    AccessibilityInfo.announceForAccessibility(shownNotice.message);
  }, [shownNotice]);

  function focusLayout(part: "card" | "group" | "item", y: number) {
    if (!key || scrolledFor.current === key) return;
    if (anchor.current.key !== key) anchor.current = { key };
    anchor.current[part] = y;
    const { card, group, item } = anchor.current;
    if (card === undefined || group === undefined || item === undefined) return;
    scrolledFor.current = key;
    scroll.current?.scrollTo({ y: Math.max(0, card + group + item - headerHeight - 8), animated: true });
  }

  function restore(correction: CorrectionEntry, name: string) {
    confirm(
      "Restore workout?",
      `Restore ${name} to History and weight suggestions?`,
      "Restore",
      () => {
        if (sync.put(null, correction.id, correction.revision)) {
          haptic("success");
          historyNotice.set(`Restored ${name}.`);
        }
      },
      false,
    );
  }
  async function refresh() {
    setRefreshing(true);
    try {
      await sync.refresh();
    } finally {
      setRefreshing(false);
    }
  }
  const removed = removedWorkouts(sync.records).length;

  return (
    <TabScreen
      title="History"
      scrollRef={scroll}
      testID="screen-history"
      className="gap-4"
      onRefresh={() => void refresh()}
      refreshing={refreshing}
    >
      {shownNotice ? (
        <Notice
          key={completedWorkout}
          tone="success"
          testID="history-notice"
          ket={completedWorkout ? "celebrate" : undefined}
        >
          {shownNotice.message}
        </Notice>
      ) : null}
      {shownNotice && completedWorkout ? <WorkoutComparison workoutId={completedWorkout} /> : null}
      {!groups.length && !removed ? (
        <EmptyState
          icon="list.bullet.rectangle"
          title="No sessions yet"
          body="Your completed workouts and runs will appear here."
        />
      ) : (
        <View
          key={key ?? "history"}
          className="overflow-hidden rounded-card border border-border bg-card border-continuous"
          onLayout={(event) => focusLayout("card", event.nativeEvent.layout.y)}
          testID="history-list"
        >
          {groups.map((group, index) => {
            const holdsChosen = group.sessions.some((session) => session.id === chosen?.id);
            return (
              <View
                key={group.month}
                onLayout={holdsChosen ? (event) => focusLayout("group", event.nativeEvent.layout.y) : undefined}
              >
                <View className={cn("bg-card-alt px-4 py-1.5", index > 0 && "border-t border-border")}>
                  <Eyebrow accessibilityRole="header">{group.label}</Eyebrow>
                </View>
                {group.sessions.map((session) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    name={sessionName(session, runs)}
                    added={sessionAdded(settings, activity, session, today)}
                    corrected={Boolean(corrections.get(session.id)?.data.replacement)}
                    selected={session.id === chosen?.id}
                    onLayout={session.id === chosen?.id ? (y) => focusLayout("item", y) : undefined}
                  />
                ))}
              </View>
            );
          })}
          <RemovedRows onRestore={restore} />
        </View>
      )}
    </TabScreen>
  );
}
