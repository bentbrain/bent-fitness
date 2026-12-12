import { runCopy, runningContract, runTimeline } from "@bent/fitness-contracts/running";
import { compactRunTarget, sessionName, weekCopy } from "@bent/fitness-contracts/week";
import type { dayCards } from "@bent/fitness-contracts/week";
import type { SFSymbol } from "../../ui/Symbol";
import { View } from "react-native";
import {
  effectivePrescription,
  formatDate,
  multipleSessionsContract,
  nextSession,
  regularSessionId,
} from "@bent/fitness-contracts/domain";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { historyResultParams, runWithDetails } from "../progress/history";
import { prescriptionText } from "../shared/exercise";
import { useWeekNavigation } from "./navigation";
import { ExerciseHelp } from "./parts";
import { RunTimelineBar } from "./RunTimeline";
import type { useStartWorkout } from "./useStartWorkout";
import { openInProgress } from "../../navigation/progress";

type Card = ReturnType<typeof dayCards>[number];
type Workout = ReturnType<typeof useStartWorkout>;

function Body({ children }: { children: string }) {
  return (
    <AppText textRole="footnote" tone="secondary">
      {children}
    </AppText>
  );
}

/** The session link a workout or run on this card records against. */
function useLinks(day: string, planId: string | undefined) {
  const { sync, settings } = useConfiguredAccount();
  const linked = sync.storedContract >= multipleSessionsContract;
  const linkedId = planId ?? (linked ? regularSessionId : undefined);
  const upcoming = nextSession(settings, day, sync.records);
  const following = upcoming && upcoming.date !== day ? upcoming : undefined;
  const followingId = following?.plan.id ?? (linked ? regularSessionId : undefined);
  return { linkedId, upcoming, following, followingId };
}

/** Opens a result in History. */
function useOpenResults(day: string) {
  const { setDate, sync } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  // A run with details opens its results; anything else opens History at the result.
  return (resultId: string | undefined) => {
    setDate(day);
    const runId = runWithDetails(sync.records, resultId);
    if (runId) openInProgress(navigation, "RunResults", { runId });
    else openInProgress(navigation, "History", historyResultParams(resultId));
  };
}

/** The run button's words: the plan when there is one to view, otherwise recording the run. */
function useRunLabel(day: string, planned: boolean) {
  const { sync, today } = useConfiguredAccount();
  return planned || day > today || (day === today && sync.storedContract >= runningContract)
    ? "View run plan"
    : "Record run";
}

export type PrimaryAction = {
  label: string;
  icon: SFSymbol;
  onPress: () => void;
  testID: string;
  busy?: boolean;
  disabled?: boolean;
};

/**
 * The one action the compact sheet offers: resume the workout in progress,
 * start today's workout, open the plan or run, or view the results.
 */
export function usePrimaryAction(day: string, card: Card | undefined, workout: Workout): PrimaryAction | null {
  const { today } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const openResults = useOpenResults(day);
  const links = useLinks(day, card?.plan.id);
  const runLabel = useRunLabel(day, Boolean(card?.plan.run));
  const active = workout.active;
  // A workout in progress on another day leaves this day's own action.
  if (active?.data.kind === "workout" && active.data.date === day)
    return {
      label: weekCopy.resume,
      icon: "play.fill",
      onPress: () => navigation.navigate("Workout", { workoutId: active.id }),
      testID: "resume-workout",
    };
  if (!card) return null;
  if (card.state === "done")
    return {
      label: weekCopy.results,
      icon: "list.bullet.clipboard",
      onPress: () => openResults(card.resultId),
      testID: "view-results",
    };
  const routine = card.plan.type === "strength" ? card.plan.routine : undefined;
  // Only one workout runs at a time, so with another still open today offers the plan.
  if (routine)
    return day === today && !active
      ? {
          label: weekCopy.start,
          icon: "play.fill",
          busy: workout.starting,
          onPress: () => workout.start(routine, today, links.linkedId),
          testID: "start-workout",
        }
      : {
          label: "Plan",
          icon: "list.bullet",
          onPress: () => navigation.navigate("Plan", { date: day, routineId: routine.id, sessionId: links.linkedId }),
          testID: "view-plan",
        };
  if (card.plan.type === "run")
    return {
      label: runLabel,
      icon: "figure.run",
      onPress: () => navigation.navigate("Run", { date: day, sessionId: links.linkedId }),
      testID: "record-run",
    };
  return null;
}

/**
 * One session's plan in the expanded sheet: how to start or record it, its
 * exercises or run, and what comes next.
 */
export function DayDetail({
  day,
  card,
  recorded,
  grouped,
  secondary,
  workout: { start, starting, active },
}: {
  day: string;
  card: Card;
  recorded: string | null;
  grouped: boolean;
  secondary: boolean;
  workout: Workout;
}) {
  const { sync, today } = useConfiguredAccount();
  const large = useLargeText();
  const navigation = useWeekNavigation();
  const { linkedId, upcoming, following, followingId } = useLinks(day, card.plan.id);
  const openResults = useOpenResults(day);
  const runLabel = useRunLabel(day, Boolean(card.plan.run));
  const { plan } = card;
  const tone = secondary ? "secondary" : "primary";
  const paired = grouped && day === today && !large;
  const routine = plan.type === "strength" ? plan.routine : undefined;
  const done = card.state === "done";
  const openRun = (date: string, sessionId?: string) => navigation.navigate("Run", { date, sessionId });

  const next = following ? (
    <AppText textRole="footnote" tone="secondary" testID="next-session">
      Next: {formatDate(following.date)} ·{" "}
      <AppText
        textRole="footnote"
        weight="bold"
        tone="primary"
        accessibilityRole="link"
        onPress={() => {
          const nextRoutine = following.plan.type === "strength" ? following.plan.routine : undefined;
          if (nextRoutine)
            navigation.navigate("Plan", { date: following.date, routineId: nextRoutine.id, sessionId: followingId });
          else openRun(following.date, followingId);
        }}
      >
        {following.plan.type === "strength" && following.plan.routine
          ? following.plan.routine.name
          : sessionName(following.plan)}
      </AppText>
    </AppText>
  ) : null;

  return (
    <View className="gap-4" testID="day-detail">
      {done ? null : routine ? (
        <>
          <View className={cn("gap-2", paired && "flex-row flex-wrap")}>
            {day === today ? (
              <Button
                tone={tone}
                size={paired ? "compact" : "default"}
                className={paired ? "min-h-12 grow px-3" : undefined}
                label={starting ? "Opening workout…" : "Start workout"}
                icon="play.fill"
                busy={starting}
                disabled={Boolean(active)}
                onPress={() => start(routine, today, linkedId)}
                testID="start-workout"
              />
            ) : null}
            <Button
              label="View workout plan"
              tone={day === today ? "secondary" : tone}
              size={paired ? "compact" : "default"}
              className={paired ? "min-h-12 grow px-3" : undefined}
              onPress={() => navigation.navigate("Plan", { date: day, routineId: routine.id, sessionId: linkedId })}
              testID="view-plan"
            />
          </View>
          {day < today ? <Body>Not recorded. Open the plan to log it for this date or do it today.</Body> : null}
          {!grouped ? (
            <View testID="day-exercises">
              {routine.exercises.map((exercise, index) => (
                <View
                  key={`${exercise.id}:${index}`}
                  className={cn(
                    "flex-row items-center gap-3 py-2.5",
                    large && "flex-col items-start gap-2",
                    index > 0 && "border-t border-border",
                  )}
                >
                  <AppText tone="muted" numeric className={cn("font-mono text-[13px] leading-4", !large && "w-6")}>
                    {String(index + 1).padStart(2, "0")}
                  </AppText>
                  <View className={cn(!large && "flex-1")}>
                    <AppText weight="semibold" className="text-[15px] leading-5">
                      {exercise.name}
                    </AppText>
                    <AppText textRole="label" tone="muted">
                      {prescriptionText(effectivePrescription(exercise, plan.intro))}
                    </AppText>
                  </View>
                  <ExerciseHelp id={exercise.id} prescription={effectivePrescription(exercise, plan.intro)} />
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : plan.type === "run" ? (
        <>
          {!plan.run && !grouped ? <Body>{runCopy.easy}</Body> : null}
          <Button
            label={runLabel}
            tone={tone}
            icon="figure.run"
            onPress={() => openRun(day, linkedId)}
            testID="record-run"
          />
          {!plan.run && grouped ? <Body>{runCopy.easy}</Body> : null}
          {plan.run && !compactRunTarget(plan.run, grouped, card.state) ? (
            <RunTimelineBar timeline={runTimeline(plan.run)} size="compact" showFormula />
          ) : null}
        </>
      ) : (
        <>
          {upcoming ? null : <Body>No training days are scheduled. Choose days in Repeating week.</Body>}
          <View className="flex-row flex-wrap gap-2">
            {day >= today && sync.storedContract >= runningContract ? (
              <Button
                label={runCopy.schedule}
                tone="secondary"
                size="compact"
                onPress={() => navigation.navigate("Run", { date: day, editPlan: true })}
              />
            ) : null}
            {upcoming ? null : (
              <Button
                label="Edit repeating week"
                tone="secondary"
                size="compact"
                icon="calendar"
                onPress={() => navigation.navigate("Schedule")}
                testID="edit-repeating-week"
              />
            )}
            {day <= today ? (
              <Button
                label="Record an unscheduled run"
                tone="secondary"
                size="compact"
                icon="figure.run"
                onPress={() => openRun(day)}
                testID="record-unscheduled-run"
              />
            ) : null}
          </View>
          {next}
        </>
      )}
      {recorded || done ? (
        <>
          {recorded && !(done && (plan.type === "strength" || plan.type === "run")) ? <Body>{recorded}</Body> : null}
          <Button
            label="View results"
            tone="secondary"
            icon="list.bullet.clipboard"
            onPress={() => openResults(card.resultId)}
            testID="view-results"
          />
          {done ? next : null}
        </>
      ) : null}
    </View>
  );
}
