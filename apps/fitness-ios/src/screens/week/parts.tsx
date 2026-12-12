import { useEffect, useState } from "react";
import { View } from "react-native";
import { formatDate } from "@bent/fitness-contracts/domain";
import type { Exercise, RecordEntry } from "@bent/fitness-contracts/domain";
import { elapsedSeconds, formatDuration } from "@bent/fitness-contracts/timing";
import { Button } from "../../ui/Button";
import { Card, EmptyState, Meter, Screen } from "../../ui/Layout";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useAccount } from "../../account/AccountProvider";
import { historyResultParams, runWithDetails } from "../progress/history";
import { helpTitle } from "../shared/exercise";
import { workoutProgress } from "./logic";
import { useWeekNavigation } from "./navigation";
import { openInProgress } from "../../navigation/progress";

/** A "How to" button that opens the exercise guide sheet. */
export function ExerciseHelp({ id, prescription }: { id: string; prescription?: Exercise }) {
  const navigation = useWeekNavigation();
  const { settings } = useAccount();
  return (
    <Button
      label="How to"
      icon="info.circle"
      tone="tinted"
      size="compact"
      accessibilityLabel={`How to do ${helpTitle(id, settings, prescription)}`}
      onPress={() => navigation.navigate("ExerciseGuide", { id, prescription })}
      testID={`exercise-help-${id}`}
    />
  );
}

/**
 * Results recorded on the day that no session card shows, such as an Apple
 * Health run on a strength day. View results opens History at the first of
 * them, beside the day's other results.
 */
export function RecordedPanel({ day, text, resultId }: { day: string; text: string; resultId: string }) {
  const navigation = useWeekNavigation();
  const { setDate, sync } = useAccount();
  return (
    <Card testID="recorded-panel">
      <AppText textRole="footnote" tone="secondary">
        {text}
      </AppText>
      <Button
        label="View results"
        tone="secondary"
        icon="list.bullet.clipboard"
        onPress={() => {
          setDate(day);
          const runId = runWithDetails(sync.records, resultId);
          if (runId) openInProgress(navigation, "RunResults", { runId });
          else openInProgress(navigation, "History", historyResultParams(resultId));
        }}
        testID="view-recorded-results"
      />
    </Card>
  );
}

/** The unfinished workout, with its elapsed time and a way back into it. */
export function ResumePanel({ record, grouped }: { record: RecordEntry; grouped: boolean }) {
  const navigation = useWeekNavigation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (record.data.kind !== "workout") return null;
  const workout = record.data;
  const { handled, total, fraction } = workoutProgress(workout);
  const elapsed = formatDuration(elapsedSeconds(workout.startedAt, now));
  return (
    <Card testID="resume-panel">
      <View className="flex-row items-center gap-2">
        <StatusCircle state="inProgress" />
        <AppText textRole="title" weight="heavy" accessibilityRole="header" className="flex-1">
          {workout.name}
        </AppText>
        {!grouped ? (
          <AppText textRole="label" weight="medium" tone="muted">
            {formatDate(workout.date)}
          </AppText>
        ) : null}
      </View>
      <View className="flex-row items-baseline gap-4">
        <AppText
          textRole="title"
          weight="heavy"
          tone="primary"
          accessibilityRole="timer"
          accessibilityLabel={`Elapsed time ${elapsed}`}
          numeric
        >
          {elapsed}
        </AppText>
        <AppText textRole="footnote" tone="muted" numeric>
          {handled}/{total} sets handled
        </AppText>
      </View>
      <Meter fraction={fraction} />
      <Button
        label="Resume workout"
        icon="play.fill"
        onPress={() => navigation.navigate("Workout", { workoutId: record.id })}
        testID="resume-workout"
      />
    </Card>
  );
}

/** A plan, workout or run that cannot be opened from its link. */
export function Unavailable({ title }: { title: string }) {
  const navigation = useWeekNavigation();
  return (
    <Screen>
      <EmptyState
        icon="calendar.badge.exclamationmark"
        title={title}
        body="Open your current plan from your week."
        action={
          <Button label="Back to week" tone="tinted" onPress={() => navigation.popTo("Week")} testID="back-to-week" />
        }
      />
    </Screen>
  );
}
