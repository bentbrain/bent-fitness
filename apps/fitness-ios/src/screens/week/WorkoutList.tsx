import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Routine, Workout } from "@bent/fitness-contracts/domain";
import { setSummary, workoutPreview } from "@bent/fitness-contracts/week";
import { formatDuration } from "@bent/fitness-contracts/timing";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { ListSection } from "../../ui/List";
import { AppText } from "../../ui/Text";
import { Symbol } from "../../ui/Symbol";
import { ExerciseHelp } from "./parts";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";

export function WorkoutList({ routine, intro }: { routine: Routine; intro: boolean }) {
  const { settings, sync } = useConfiguredAccount();
  const [selected, select] = useState<number | null>(null);
  const large = useLargeText();
  return (
    <ListSection
      title="In this workout"
      testID="plan-exercises"
      trailing={
        <AppText textRole="footnote" tone="muted">
          Suggested load
        </AppText>
      }
      footer="Warm up for 5 minutes. Follow with light practice sets. Keep 2–3 reps in reserve."
    >
      {routine.exercises.map((exercise, index) => {
        const { ex, range, suggestion, load, wording, last, advice } = workoutPreview(
          exercise,
          intro,
          settings,
          sync.records,
        );
        const expanded = index === selected;
        return (
          <View key={ex.id + index} className="gap-2 px-4 py-3" testID={`plan-exercise-${index}`}>
            <View className={cn("gap-2", large ? "items-start" : "flex-row items-center")}>
              <Pressable
                testID={`plan-toggle-${index}`}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                className={cn("min-h-11 flex-row items-center gap-2", !large && "flex-1")}
                onPress={() => select(expanded ? null : index)}
              >
                <View className="min-w-0 flex-1 gap-1">
                  <AppText weight="semibold" textRole="body">
                    {ex.name}
                  </AppText>
                  <AppText textRole="footnote" tone="secondary">
                    {range} · {formatDuration(ex.rest)} rest
                  </AppText>
                  <AppText textRole="footnote" weight="semibold" numeric>
                    {suggestion}
                    {load !== null && wording.tag ? " · " + wording.tag : ""}
                  </AppText>
                </View>
                <Symbol name={expanded ? "chevron.up" : "chevron.down"} size={14} tintColorClassName="accent-icon" />
              </Pressable>
              <ExerciseHelp id={ex.id} prescription={ex} />
            </View>
            {expanded ? (
              <View className="gap-1" testID={`plan-details-${index}`}>
                <AppText textRole="footnote" tone="muted">
                  Last time
                </AppText>
                {last.map((line, i) => (
                  <AppText key={i} textRole="footnote" weight="semibold" numeric>
                    {line}
                  </AppText>
                ))}
                <AppText textRole="footnote">{advice.text}</AppText>
                {wording.weighed ? (
                  <AppText textRole="footnote" tone="secondary">
                    {wording.note}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </ListSection>
  );
}

export function LoggedList({ workout }: { workout: Workout }) {
  const { settings } = useConfiguredAccount();
  return (
    <ListSection title="Recorded sets">
      {workout.exercises.map((exercise, index) => (
        <View key={index} className="flex-row items-center gap-2 px-4 py-3">
          <View className="min-w-0 flex-1 gap-1">
            <AppText weight="semibold">{exercise.prescription.name}</AppText>
            {setSummary(exercise, settings.units).map((line, i) => (
              <AppText key={i} textRole="footnote" tone="secondary" numeric>
                {line}
              </AppText>
            ))}
          </View>
          <ExerciseHelp id={exercise.prescription.id} prescription={exercise.prescription} />
        </View>
      ))}
    </ListSection>
  );
}
