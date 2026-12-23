import type { Workout } from "@bent/fitness-contracts/domain";
import { finishCopy, setsLeft } from "@bent/fitness-contracts/finish";
import { Alert, View } from "react-native";
import { Button } from "../../../ui/Button";
import { AppText } from "../../../ui/Text";

/** Asks whether a quiet workout is finished, offering the last set's time as its end. */
export function FinishPrompt({
  workout,
  time,
  onFinishEarlier,
  onFinishNow,
  onKeepTraining,
}: {
  workout: Workout;
  /** The last set's time of day. */
  time: string;
  onFinishEarlier: () => void;
  onFinishNow: () => void;
  onKeepTraining: () => void;
}) {
  const { title, body } = finishCopy.prompt(workout, time);
  return (
    <View
      className="gap-3 rounded-card border border-border bg-card p-4 border-continuous"
      testID="workout-finish-prompt"
    >
      <View className="gap-1">
        <AppText weight="bold" accessibilityRole="header">
          {title}
        </AppText>
        <AppText textRole="footnote" tone="muted">
          {body}
        </AppText>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={finishCopy.finishAt(time)}
          size="compact"
          testID="workout-finish-earlier"
          onPress={onFinishEarlier}
        />
        {setsLeft(workout) === 0 ? (
          <Button label={finishCopy.finishNow} tone="secondary" size="compact" onPress={onFinishNow} />
        ) : null}
        <Button
          label={finishCopy.stillTraining}
          tone="plain"
          size="compact"
          testID="workout-still-training"
          onPress={onKeepTraining}
        />
      </View>
    </View>
  );
}

/** Asks which end time to save when Finish comes a while after the last set. */
export function askWhenFinished(time: string, onFinishEarlier: () => void, onFinishNow: () => void) {
  Alert.alert(finishCopy.when, finishCopy.lastSet(time), [
    { text: finishCopy.finishAt(time), onPress: onFinishEarlier },
    { text: finishCopy.finishNow, onPress: onFinishNow },
    { text: "Cancel", style: "cancel" },
  ]);
}
