import { View } from "react-native";
import type { StaticScreenProps } from "@react-navigation/native";
import { formatDate, sessionMinutes } from "@bent/fitness-contracts/domain";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { Card, Notice, Screen, Stack } from "../../ui/Layout";
import { WorkoutList } from "./WorkoutList";
import { AppText, Eyebrow } from "../../ui/Text";
import { historyResultParams } from "../progress/history";

import { planRoutine, workoutPlanResultId, workoutSessionLink } from "@bent/fitness-contracts/week";
import { planAction } from "./logic";
import { useWeekNavigation } from "./navigation";
import { Unavailable } from "./parts";
import { useStartWorkout } from "./useStartWorkout";
import { openInProgress } from "../../navigation/progress";

/** A routine's plan for a day: each exercise with last time's results and the suggested load. */
export function PlanScreen({ route }: StaticScreenProps<{ date: string; routineId?: string; sessionId?: string }>) {
  const { sync, settings, date: selectedDate, today, setDate } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const { start, starting, active } = useStartWorkout();
  const date = route.params.date || selectedDate;
  const { routineId, sessionId } = route.params;
  const plan = planRoutine(settings, date, routineId, sessionId);
  if (!plan) return <Unavailable title="Plan unavailable" />;
  const { routine, intro } = plan;
  const { workoutDate, label, note } = planAction(settings, routine, date, today, intro);
  const recordedId = workoutPlanResultId(settings, date, routine.id, sessionId, sync.records);
  const link = (recordedFor: string) =>
    workoutSessionLink(settings, date, recordedFor, routine.id, sessionId, sync.records, sync.storedContract);
  return (
    <Screen testID="screen-plan">
      <View className="gap-1.5">
        <Eyebrow tone="primary">
          Workout plan · {formatDate(date)}
          {date === today ? " · Today" : date > today ? " · Planned" : ""}
        </Eyebrow>
        <AppText textRole="largeTitle" weight="heavy" accessibilityRole="header">
          {routine.name}
        </AppText>
        <AppText textRole="footnote" weight="medium" tone="secondary">
          About {sessionMinutes(routine, intro)} min · {routine.exercises.length} exercises ·{" "}
          {intro ? "Introduction · up to 2 sets each" : "Full session"}
        </AppText>
      </View>

      <Stack>
        {recordedId ? (
          <Notice
            tone="success"
            action={
              <Button
                label="View results"
                tone="secondary"
                size="compact"
                onPress={() => {
                  setDate(date);
                  openInProgress(navigation, "History", historyResultParams(recordedId));
                }}
                testID="plan-view-results"
              />
            }
          >
            You recorded {routine.name} for {formatDate(date)}.
          </Notice>
        ) : null}

        <Card tone="ink" testID="plan-actions">
          {active ? (
            <>
              <AppText textRole="footnote" tone="inkMuted">
                You have a workout in progress.
              </AppText>
              <Button
                label="Resume workout"
                icon="play.fill"
                onPress={() => navigation.navigate("Workout", { workoutId: active.id })}
                testID="plan-resume-workout"
              />
            </>
          ) : (
            <>
              <Button
                label={starting ? "Opening workout…" : label}
                icon="play.fill"
                busy={starting}
                onPress={() => start(routine, workoutDate, link(workoutDate))}
                testID="plan-start-workout"
              />
              {date < today ? (
                <Button
                  label="Do this workout today"
                  tone="onInk"
                  disabled={starting}
                  onPress={() => start(routine, today, link(today))}
                  testID="plan-start-today"
                />
              ) : null}
              {note ? (
                <AppText textRole="footnote" tone="inkMuted">
                  {note}
                </AppText>
              ) : null}
            </>
          )}
        </Card>
      </Stack>

      <WorkoutList routine={routine} intro={intro} />
    </Screen>
  );
}
