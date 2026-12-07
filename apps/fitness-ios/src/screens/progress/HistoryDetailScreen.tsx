import type { StaticScreenProps } from "@react-navigation/native";
import { completedActivity, formatDate, formatShortDate, setResult } from "@bent/fitness-contracts/domain";
import { planStateLabels } from "@bent/fitness-contracts/logbook";
import { resultKindOf } from "@bent/fitness-contracts/progress";
import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { runSessions } from "@bent/fitness-contracts/week";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import { cva } from "class-variance-authority";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { useTabNavigation } from "../../navigation/hooks";
import { Button } from "../../ui/Button";
import { EmptyState, Screen } from "../../ui/Layout";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import type { SFSymbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { cn } from "../../ui/utils";
import { confirm } from "./confirm";
import {
  correctionsByWorkout,
  finishedOriginals,
  historySessions,
  removalFor,
  sessionAdded,
  sessionLabel,
  sessionName,
  setState,
  workoutSeconds,
} from "./history";
import type { RunEntry, WorkoutEntry } from "./history";
import { historyNotice } from "./notice";

const edge = cva("-mx-4 h-1", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
  },
});

const number = cva("w-7 font-mono text-[13px] leading-5 font-semibold", {
  variants: {
    kind: {
      a: "text-session-a-soft-foreground",
      b: "text-session-b-soft-foreground",
      c: "text-session-c-soft-foreground",
      run: "text-session-run-soft-foreground",
      other: "text-session-other-soft-foreground",
    },
  },
});

/** A fact as an icon with a number; the label carries the words it replaces. */
function Fact({ icon, text, label }: { icon: SFSymbol; text: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5" accessible accessibilityLabel={label}>
      <Symbol name={icon} size={15} tintColorClassName="accent-foreground-muted" />
      <AppText tone="secondary" numeric className="font-mono text-[15px] leading-5">
        {text}
      </AppText>
    </View>
  );
}

function WorkoutDetail({ workout }: { workout: WorkoutEntry }) {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings, today } = useConfiguredAccount();
  const data = workout.data;
  const kind = resultKindOf(settings, data);
  const added = sessionAdded(settings, completedActivity(sync.records), workout, today);
  const correction = correctionsByWorkout(sync.records).get(workout.id);
  const original = finishedOriginals(sync.records).get(workout.id);
  const label = `${data.name} on ${formatDate(data.date)}`;
  const sets = data.exercises.flatMap((exercise) => exercise.sets);
  const done = sets.filter((set) => set.done).length;
  const seconds = workoutSeconds(data);

  function remove(entry: WorkoutEntry) {
    const name = `${data.name} on ${formatDate(data.date)}`;
    confirm(
      "Remove workout?",
      `Remove ${name} from History and weight suggestions? You can restore it from Removed workouts.`,
      "Remove",
      () => {
        const change = removalFor(entry, correction);
        if (sync.put(change.data, change.id, change.revision)) {
          haptic("success");
          historyNotice.set(`Removed ${name}.`);
          navigation.goBack();
        }
      },
    );
  }
  function restoreOriginal() {
    if (!correction) return;
    confirm(
      "Restore original results?",
      `Restore the original recorded results for ${label}? Your correction will be removed.`,
      "Restore",
      () => {
        if (sync.put(null, correction.id, correction.revision)) {
          haptic("success");
          historyNotice.set(`Restored the original results for ${label}.`);
        }
      },
      false,
    );
  }

  return (
    <>
      <View className="gap-3">
        <AppText textRole="footnote" tone="muted">
          {[formatShortDate(data.date), added ? "added" : undefined, correction ? "corrected" : undefined]
            .filter(Boolean)
            .join(" · ")}
        </AppText>
        <View className="flex-row items-center gap-3">
          <AppText weight="bold" accessibilityRole="header" className="shrink text-[30px] leading-9 tracking-tight">
            {data.name}
          </AppText>
          <StatusCircle state="done" added={added} size={24} surface="screen" />
        </View>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          {seconds ? (
            <Fact
              icon="clock.arrow.circlepath"
              text={formatRunClock(seconds)}
              label={`Duration ${Math.round(seconds / 60)} minutes`}
            />
          ) : null}
          <Fact
            icon="square.3.layers.3d"
            text={`${done}/${sets.length}`}
            label={`${done} of ${sets.length} sets done`}
          />
        </View>
        {original ? (
          <View className="flex-row flex-wrap gap-2 pt-1">
            <Button
              label="Correct workout"
              tone="secondary"
              size="compact"
              icon="pencil"
              accessibilityLabel={`Correct ${label}`}
              testID={`history-correct-${workout.id}`}
              onPress={() => {
                historyNotice.set("");
                navigation.navigate("HistoryCorrection", { workoutId: workout.id });
              }}
            />
            {correction ? (
              <Button
                label="Restore original"
                tone="secondary"
                size="compact"
                accessibilityLabel={`Restore original results for ${label}`}
                onPress={restoreOriginal}
              />
            ) : null}
            <Button
              label="Remove"
              tone="danger"
              size="compact"
              accessibilityLabel={`Remove ${label}`}
              testID={`history-remove-${workout.id}`}
              onPress={() => remove(original)}
            />
          </View>
        ) : null}
      </View>
      <View className={edge({ kind })} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View>
        {data.exercises.map((exercise, index) => (
          <View
            key={index}
            className={cn("flex-row gap-3 py-3", index > 0 && "border-t border-border")}
            testID={`history-exercise-${index}`}
          >
            <AppText
              numeric
              className={number({ kind })}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {String(index + 1).padStart(2, "0")}
            </AppText>
            <View className="flex-1 gap-2">
              <AppText weight="semibold" className="text-[15px] leading-5">
                {exercise.prescription.name}
              </AppText>
              <View className="flex-row flex-wrap gap-x-4 gap-y-2">
                {exercise.sets.map((set, setIndex) => {
                  const state = setState(set);
                  const result = setResult(set, exercise.prescription, settings.units);
                  return (
                    <View
                      key={setIndex}
                      className="flex-row items-center gap-2"
                      accessible
                      accessibilityLabel={`Set ${setIndex + 1}, ${planStateLabels[state].toLowerCase()}${
                        state === "done" ? `, ${result}` : ""
                      }`}
                    >
                      <StatusCircle state={state} surface="screen" hidden />
                      <AppText
                        numeric
                        tone={state === "done" ? "default" : "muted"}
                        className="font-mono text-[13px] leading-4"
                      >
                        {state === "done" ? result : "—"}
                      </AppText>
                    </View>
                  );
                })}
              </View>
            </View>
          </View>
        ))}
      </View>
      {data.notes ? <AppText textRole="footnote">{data.notes}</AppText> : null}
      {correction?.data.replacement ? (
        <AppText textRole="footnote" tone="muted">
          Correction note: {correction.data.reason}
        </AppText>
      ) : null}
    </>
  );
}

function RunDetail({ run }: { run: RunEntry }) {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings, today } = useConfiguredAccount();
  const data = run.data;
  const added = sessionAdded(settings, completedActivity(sync.records), run, today);
  const runs = runSessions(settings, sync.records);
  const name = sessionName(run, runs);
  const label = sessionLabel(run, runs);
  const seconds = Math.round(data.minutes * 60);
  const pace = data.distanceKm > 0 ? Math.round(seconds / data.distanceKm) : undefined;
  return (
    <>
      <View className="gap-3">
        <AppText textRole="footnote" tone="muted">
          {[formatShortDate(data.date), added ? "added" : undefined].filter(Boolean).join(" · ")}
        </AppText>
        <View className="flex-row items-center gap-3">
          <AppText weight="bold" accessibilityRole="header" className="shrink text-[30px] leading-9 tracking-tight">
            {name}
          </AppText>
          <StatusCircle state="done" added={added} size={24} surface="screen" />
        </View>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          <Fact
            icon="point.topleft.down.to.point.bottomright.curvepath"
            text={`${Math.round(data.distanceKm * 100) / 100} km`}
            label={`${Math.round(data.distanceKm * 100) / 100} kilometres`}
          />
          <Fact icon="timer" text={formatRunClock(seconds)} label={`Time ${Math.round(data.minutes)} minutes`} />
          {pace ? (
            <Fact icon="speedometer" text={`${runPace(pace)} /km`} label={`Pace ${runPace(pace)} per kilometre`} />
          ) : null}
        </View>
        <View className="flex-row flex-wrap gap-2 pt-1">
          {data.details ? (
            <Button
              label={runResultsCopy.viewResults}
              size="compact"
              icon="chart.xyaxis.line"
              accessibilityLabel={`View results for the ${label}`}
              testID={`history-run-results-${run.id}`}
              onPress={() => navigation.navigate("RunResults", { runId: run.id })}
            />
          ) : null}
          <Button
            label="Edit run"
            tone="secondary"
            size="compact"
            icon="pencil"
            accessibilityLabel={`Edit ${label}`}
            onPress={() =>
              navigation.navigate("WeekTab", { screen: "Run", params: { date: data.date, runId: run.id } })
            }
          />
          <Button
            label="Remove"
            tone="danger"
            size="compact"
            accessibilityLabel={`Remove ${label}`}
            onPress={() =>
              confirm("Remove run?", `Remove the ${label}?`, "Remove", () => {
                if (sync.put(null, run.id, run.revision)) {
                  haptic("success");
                  historyNotice.set(`Removed the ${label}.`);
                  navigation.goBack();
                }
              })
            }
          />
        </View>
      </View>
      <View
        className={edge({ kind: "run" })}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {data.notes ? <AppText textRole="footnote">{data.notes}</AppText> : null}
    </>
  );
}

/**
 * One past session: the date, the title with its status circle, its facts
 * as icons with numbers, its actions, a 4-point edge in the session colour,
 * then each exercise with every set as a status circle.
 */
export function HistoryDetailScreen({ route }: StaticScreenProps<{ recordId: string }>) {
  const { sync } = useConfiguredAccount();
  const session = historySessions(sync.records).find(({ id }) => id === route.params.recordId);
  return (
    <Screen testID="screen-history-detail" className="gap-5">
      {!session ? (
        <EmptyState
          icon="list.bullet.rectangle"
          title="Not in History"
          body="This session was removed or changed on another device."
        />
      ) : session.data.kind === "run" ? (
        <RunDetail run={{ ...session, data: session.data }} />
      ) : (
        <WorkoutDetail workout={{ ...session, data: session.data }} />
      )}
    </Screen>
  );
}
