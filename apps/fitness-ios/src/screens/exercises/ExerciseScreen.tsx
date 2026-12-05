import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { StaticScreenProps } from "@react-navigation/native";
import { guideExerciseId } from "@bent/fitness-contracts/custom";
import { useAccount } from "../../account/AccountProvider";
import { IconButton } from "../../ui/Button";
import { Screen } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { AppText } from "../../ui/Text";
import { nameFor } from "../shared/exercise";
import { GuideContent } from "./GuideContent";
import { howToContext, routineSwatches, routinesText } from "./library";

/** One exercise's How to sheet, opened from the Exercises catalogue or a guide sheet. */
export function ExerciseScreen({ route }: StaticScreenProps<{ id: string }>) {
  const navigation = useNavigation();
  const { settings } = useAccount();
  // A custom exercise switched to the catalogue opens the catalogue guide,
  // even on a screen opened before the switch synced.
  const id = guideExerciseId(settings, route.params.id);
  const title = nameFor(id, settings);
  const swatches = routineSwatches(settings, id);
  const context = howToContext(settings, id);
  return (
    <Screen testID="exercise-screen" className="gap-6 pt-6">
      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1 gap-1.5">
          {context ? (
            <View
              className="flex-row items-center gap-2"
              accessible
              accessibilityLabel={[routinesText(swatches.map(({ name }) => name)), context].join(". ")}
              testID="exercise-context"
            >
              {swatches.length ? (
                <View className="flex-row gap-1">
                  {swatches.map(({ name, kind }) => (
                    <SessionSwatch key={name} kind={kind} size="xs" />
                  ))}
                </View>
              ) : null}
              <AppText textRole="label" weight="medium" tone="muted" numeric className="shrink">
                {context}
              </AppText>
            </View>
          ) : null}
          <AppText textRole="largeTitle" weight="heavy" accessibilityRole="header" testID="exercise-title">
            {title}
          </AppText>
        </View>
        <IconButton
          icon="xmark"
          label="Close"
          tone="secondary"
          size="sm"
          onPress={() => navigation.goBack()}
          testID="exercise-close"
        />
      </View>
      <GuideContent id={id} />
    </Screen>
  );
}
