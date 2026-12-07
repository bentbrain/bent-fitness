import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Settings } from "@bent/fitness-contracts/domain";
import { dayChoices, setupCopy } from "@bent/fitness-contracts/onboarding";
import { repeatingWeekdays } from "@bent/fitness-contracts/repeating-week";
import {
  builtPlan,
  builtRoutineNames,
  equipmentExercises,
  maximumBuiltRoutines,
  maximumRoutineExercises,
  startingWeek,
} from "@bent/fitness-contracts/templates";
import type { BuiltWeek, SetupProfile } from "@bent/fitness-contracts/templates";
import { Button, IconButton } from "../../ui/Button";
import { Field, Segmented } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Card, Notice } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { RepeatingWeek } from "./RepeatingWeek";

const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Onboarding's week builder, as on the website: training days, then each routine's exercises. */
export function BuildWeek({
  profile,
  contract,
  timezone,
  today,
  saved,
  onSave,
  onBack,
}: {
  profile: SetupProfile;
  contract: number;
  timezone: string;
  today: string;
  /** A profile saved earlier without a plan, whose settings carry over. */
  saved: Settings | undefined;
  onSave: (plan: Settings) => void;
  onBack: () => void;
}) {
  const [week, setWeek] = useState<BuiltWeek>(() => startingWeek(profile.days));
  const [error, setError] = useState("");
  // The routine whose exercise list is open, if any.
  const [adding, setAdding] = useState<number | null>(null);
  const choices = equipmentExercises(profile.equipment, contract);
  const strength = week.schedule.includes("strength");
  // The week as it stands, with a stand-in exercise in empty routines so
  // the preview shows each routine's colour before it has exercises.
  const preview = builtPlan(
    { ...week, routines: week.routines.map((ids) => (ids.length ? ids : ["plank"])) },
    profile,
    timezone,
    today,
    saved,
  );

  function update(next: BuiltWeek) {
    setWeek(next);
    setError("");
  }
  function setRoutine(index: number, ids: string[]) {
    update({ ...week, routines: week.routines.map((routine, i) => (i === index ? ids : routine)) });
  }

  return (
    <View className="gap-6">
      {preview.ok ? <RepeatingWeek settings={preview.settings} testID="built-week" /> : null}

      <View className="gap-2">
        <Eyebrow accessibilityRole="header" className="px-4">
          {setupCopy.build.days}
        </Eyebrow>
        <Card className="gap-4">
          {repeatingWeekdays.map((weekday, index) => (
            <Field key={weekday} label={weekdayNames[index] ?? weekday}>
              <Segmented
                label={weekdayNames[index] ?? weekday}
                options={dayChoices}
                value={week.schedule[index] ?? "rest"}
                onChange={(type) =>
                  update({ ...week, schedule: week.schedule.map((day, i) => (i === index ? type : day)) })
                }
                testID={`built-day-${weekday.toLowerCase()}`}
              />
            </Field>
          ))}
        </Card>
      </View>

      {strength ? (
        <View className="gap-2">
          <Eyebrow accessibilityRole="header" className="px-4">
            {setupCopy.build.routines}
          </Eyebrow>
          {week.routines.length > 1 ? (
            <AppText textRole="footnote" tone="muted" className="px-4">
              {setupCopy.build.rotation}
            </AppText>
          ) : null}
          {week.routines.map((ids, index) => {
            const name = builtRoutineNames[index] ?? "Strength";
            const full = ids.length >= maximumRoutineExercises;
            const available = full ? [] : choices.filter((c) => !ids.includes(c.id));
            return (
              <Card key={name} className="gap-3" testID={`built-routine-${index}`}>
                <View className="flex-row items-center justify-between gap-3">
                  <AppText textRole="headline" weight="bold" accessibilityRole="header">
                    {name}
                  </AppText>
                  {index > 0 ? (
                    <Button
                      label={setupCopy.build.removeRoutine}
                      accessibilityLabel={`${setupCopy.build.removeRoutine}, ${name}`}
                      tone="plain"
                      size="compact"
                      onPress={() => {
                        setAdding(null);
                        update({ ...week, routines: week.routines.filter((_, i) => i !== index) });
                      }}
                    />
                  ) : null}
                </View>
                {ids.map((id) => {
                  const exercise = choices.find((c) => c.id === id);
                  if (!exercise) return null;
                  return (
                    <View key={id} className="flex-row items-center gap-3">
                      <AppText className="flex-1">{exercise.name}</AppText>
                      <AppText textRole="footnote" tone="muted" numeric>
                        {`${exercise.sets} × ${exercise.min}–${exercise.max}${exercise.mode === "seconds" ? " s" : ""}`}
                      </AppText>
                      <IconButton
                        icon="xmark"
                        size="sm"
                        label={setupCopy.build.removeExercise(`${exercise.name} from ${name}`)}
                        onPress={() =>
                          setRoutine(
                            index,
                            ids.filter((item) => item !== id),
                          )
                        }
                      />
                    </View>
                  );
                })}
                {available.length > 0 ? (
                  adding === index ? (
                    <View className="gap-1" accessibilityRole="list">
                      {available.map((exercise) => (
                        <Pressable
                          key={exercise.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Add ${exercise.name} to ${name}`}
                          onPress={() => {
                            haptic("selection");
                            setRoutine(index, [...ids, exercise.id]);
                          }}
                          className="flex-row items-center gap-3 rounded-xl bg-card-alt px-3 py-2.5 border-continuous active:opacity-70"
                        >
                          <Symbol name="plus" size={14} weight="semibold" tintColorClassName="accent-primary" />
                          <AppText className="flex-1">{exercise.name}</AppText>
                        </Pressable>
                      ))}
                      <Button label="Done" tone="plain" size="compact" onPress={() => setAdding(null)} />
                    </View>
                  ) : (
                    <Button
                      label={setupCopy.build.addExercise}
                      accessibilityLabel={`${setupCopy.build.addExercise} to ${name}`}
                      icon="plus"
                      tone="secondary"
                      size="compact"
                      onPress={() => setAdding(index)}
                      testID={`built-add-exercise-${index}`}
                    />
                  )
                ) : null}
                {full ? (
                  <AppText textRole="footnote" tone="muted">
                    {setupCopy.build.full(name, maximumRoutineExercises)}
                  </AppText>
                ) : null}
              </Card>
            );
          })}
          {week.routines.length < maximumBuiltRoutines ? (
            <Button
              label={setupCopy.build.addRoutine}
              icon="plus"
              tone="secondary"
              onPress={() => update({ ...week, routines: [...week.routines, []] })}
            />
          ) : null}
        </View>
      ) : null}

      {error ? <Notice tone="danger">{error}</Notice> : null}
      <View className="gap-2">
        <Button
          label={setupCopy.build.save}
          fullWidth
          onPress={() => {
            const result = builtPlan(week, profile, timezone, today, saved);
            if (result.ok) onSave(result.settings);
            else {
              haptic("error");
              setError(result.error);
            }
          }}
          testID="built-save"
        />
        <Button label={setupCopy.build.back} tone="plain" onPress={onBack} />
      </View>
    </View>
  );
}
