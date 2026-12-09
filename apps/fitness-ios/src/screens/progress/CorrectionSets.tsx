import { useTabNavigation } from "../../navigation/hooks";
import { useAccount } from "../../account/AccountProvider";
import { Pressable, View, useWindowDimensions } from "react-native";
import { loadWording } from "@bent/fitness-contracts/domain";
import type { Settings, Workout } from "@bent/fitness-contracts/domain";
import { Button, IconButton } from "../../ui/Button";
import { Card } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText, AppTextInput } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { helpTitle, prescriptionText } from "../shared/exercise";
import { setInputs } from "../week/workout/inputs";
import { correctionInputLayout, fieldKey, setKeys } from "./correction-inputs";
import type { InputField } from "./correction-inputs";

type SetEntry = Workout["exercises"][number]["sets"][number];

/** The typed values of a correction and how to change them. */
export type CorrectionInputs = {
  units: Settings["units"];
  errors: Record<string, string>;
  message: { place: string; text: string } | undefined;
  text: (key: string) => string;
  setText: (key: string, text: string) => void;
  /** Saves the set's typed values, as when leaving a set on the web. */
  leaveSet: (exercise: number, set: number) => void;
  /** Marks a set Done, Skipped or Controlled, saving its typed values first. */
  act: (exercise: number, set: number, change: Partial<SetEntry>) => void;
};

function SetInput({
  inputs,
  label,
  caption,
  exercise,
  set,
  field,
  integer,
  layout,
}: {
  inputs: CorrectionInputs;
  label: string;
  caption: string;
  exercise: number;
  set: number;
  field: InputField;
  integer: boolean;
  layout: ReturnType<typeof correctionInputLayout>;
}) {
  const key = fieldKey(exercise, set, field);
  return (
    <View className={cn("flex-1 gap-1", layout === "row" ? "min-w-[72px]" : "min-w-0")}>
      {/* A narrow input's heading takes a second line, as on the website. */}
      <AppText textRole="caption" tone="muted" numberOfLines={layout === "row" ? 1 : 2}>
        {caption}
      </AppText>
      <AppTextInput
        accessibilityLabel={label}
        accessibilityHint={inputs.errors[key]}
        value={inputs.text(key)}
        onChangeText={(text) => inputs.setText(key, text)}
        onEndEditing={() => inputs.leaveSet(exercise, set)}
        keyboardType={integer ? "number-pad" : "decimal-pad"}
        inputMode={integer ? "numeric" : "decimal"}
        selectTextOnFocus
        className={cn(
          "min-h-11 py-2.5",
          layout === "dense" ? "px-0.5 text-center" : "px-3",
          inputs.errors[key] && "border-danger-foreground",
        )}
        numeric
        testID={`correction-${key.replaceAll(":", "-")}`}
      />
    </View>
  );
}

/** The exercises of a workout being corrected, with every set's results. */
export function CorrectionSets({ workout, inputs }: { workout: Workout; inputs: CorrectionInputs }) {
  const navigation = useTabNavigation<"ProgressTab">();
  const { settings } = useAccount();
  const large = useLargeText();
  const { width } = useWindowDimensions();
  const units = inputs.units;
  return workout.exercises.map((exercise, ei) => {
    const p = exercise.prescription;
    const unit = p.mode === "seconds" ? "seconds" : "reps";
    const layout = correctionInputLayout(setInputs(p, units).length, width, large);
    return (
      <Card key={ei} testID={`correction-exercise-${ei}`}>
        <View className="flex-row items-start gap-3">
          <AppText textRole="footnote" weight="bold" tone="muted" numeric>
            {String(ei + 1).padStart(2, "0")}
          </AppText>
          <View className="flex-1 gap-0.5">
            <AppText textRole="headline" weight="semibold" accessibilityRole="header">
              {p.name}
            </AppText>
            <AppText textRole="footnote" tone="muted">
              {prescriptionText(p)}
            </AppText>
          </View>
          <IconButton
            icon="info.circle"
            tone="plain"
            size="sm"
            label={`How to do ${helpTitle(p.id, settings, p)}`}
            onPress={() => navigation.navigate("ExerciseGuide", { id: p.id, prescription: p })}
          />
        </View>
        {exercise.sets.map((set, si) => {
          const name = `${p.name} set ${si + 1}`;
          const problems = setKeys(ei, si).flatMap((key) =>
            inputs.errors[key] ? [{ key, text: inputs.errors[key] }] : [],
          );
          const fields = [
            loadWording(p, units).weighed ? (
              <SetInput
                key="loadKg"
                inputs={inputs}
                label={`${name} weight, ${loadWording(p, units).unit}`}
                caption={loadWording(p, units).heading}
                exercise={ei}
                set={si}
                field="loadKg"
                integer={false}
                layout={layout}
              />
            ) : null,
            <SetInput
              key="value"
              inputs={inputs}
              label={`${name} ${p.side ? "left " : ""}${unit}`}
              caption={p.mode === "seconds" ? (p.side ? "Left seconds" : "Seconds") : p.side ? "Left reps" : "Reps"}
              exercise={ei}
              set={si}
              field="value"
              integer={p.mode === "reps"}
              layout={layout}
            />,
            p.side ? (
              <SetInput
                key="right"
                inputs={inputs}
                label={`${name} right ${unit}`}
                caption={p.mode === "seconds" ? "Right seconds" : "Right reps"}
                exercise={ei}
                set={si}
                field="right"
                integer={p.mode === "reps"}
                layout={layout}
              />
            ) : null,
            p.mode === "reps" ? (
              <SetInput
                key="rir"
                inputs={inputs}
                label={`${name} reps in reserve`}
                caption="Reps left"
                exercise={ei}
                set={si}
                field="rir"
                integer
                layout={layout}
              />
            ) : null,
          ].filter((field) => field !== null);
          // Paired inputs sit in rows of two, so each takes half the width.
          const pairs = [fields.slice(0, 2), fields.slice(2)].filter((pair) => pair.length > 0);
          return (
            <View
              key={si}
              className={cn(
                "gap-3 rounded-control p-3 border-continuous",
                set.done ? "bg-done-soft" : "bg-card-alt",
                set.skipped && "opacity-60",
              )}
              testID={`correction-set-${ei}-${si}`}
            >
              <View className={cn("flex-row gap-2", layout === "paired" ? "items-center" : "items-end")}>
                <View
                  className="size-8 items-center justify-center rounded-full bg-card"
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <AppText textRole="footnote" weight="bold">
                    {si + 1}
                  </AppText>
                </View>
                {/* Inputs sit two to a row, each under its own heading, when
                    four share a screen narrower than 360 points and at large
                    text sizes, as on the workout screen. */}
                {layout === "paired" ? (
                  <View className="min-w-0 flex-1 gap-2">
                    {pairs.map((pair, index) => (
                      <View key={index} className="flex-row items-end gap-1.5">
                        {pair}
                        {/* A third input lines up under the first; a set's
                            only input takes the whole row. */}
                        {index > 0 && pair.length < 2 ? <View className="flex-1" /> : null}
                      </View>
                    ))}
                  </View>
                ) : (
                  <View className="min-w-0 flex-1 flex-row items-end gap-2">{fields}</View>
                )}
              </View>
              <View className="flex-row flex-wrap items-center gap-2">
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${name} controlled`}
                  accessibilityState={{ checked: set.controlled }}
                  onPress={() => {
                    haptic("selection");
                    inputs.act(ei, si, { controlled: !set.controlled });
                  }}
                  className="min-h-9 flex-row items-center gap-1.5 pr-2 active:opacity-70"
                >
                  <Symbol
                    name={set.controlled ? "checkmark.square.fill" : "square"}
                    size={20}
                    tintColorClassName={set.controlled ? "accent-primary" : "accent-icon"}
                  />
                  <AppText textRole="footnote">Controlled</AppText>
                </Pressable>
                <View className="flex-1" />
                <Button
                  label="Done"
                  icon={set.done ? "checkmark" : undefined}
                  tone={set.done ? "primary" : "secondary"}
                  size="compact"
                  accessibilityLabel={`${name} ${set.done ? "completed" : "complete"}`}
                  testID={`correction-done-${ei}-${si}`}
                  onPress={() => inputs.act(ei, si, { done: !set.done, skipped: false })}
                />
                <Button
                  label={set.skipped ? "Skipped" : "Skip"}
                  tone={set.skipped ? "tinted" : "plain"}
                  size="compact"
                  accessibilityLabel={`${name} ${set.skipped ? "skipped" : "skip"}`}
                  testID={`correction-skip-${ei}-${si}`}
                  onPress={() => inputs.act(ei, si, { skipped: !set.skipped, done: false })}
                />
              </View>
              {problems.map((problem) => (
                <AppText key={problem.key} textRole="footnote" tone="danger" accessibilityRole="alert">
                  {problem.text}
                </AppText>
              ))}
              {inputs.message?.place === `${ei}:${si}` ? (
                <AppText textRole="footnote" tone="danger" accessibilityRole="alert">
                  {inputs.message.text}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </Card>
    );
  });
}
