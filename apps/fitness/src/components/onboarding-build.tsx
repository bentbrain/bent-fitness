import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@bent/ui/sdk/button";
import type { Settings } from "@bent/fitness-contracts/domain";
import { dayChoices, setupCopy } from "@bent/fitness-contracts/onboarding";
import {
  repeatingWeek,
  repeatingWeekdays,
} from "@bent/fitness-contracts/repeating-week";
import {
  builtPlan,
  builtRoutineNames,
  equipmentExercises,
  maximumBuiltRoutines,
  maximumRoutineExercises,
  startingWeek,
} from "@bent/fitness-contracts/templates";
import type {
  BuiltWeek,
  SetupProfile,
} from "@bent/fitness-contracts/templates";
import { ChoiceField, Hidden, rowFieldClass, SelectField } from "./fields";
import { Icon } from "./icons";
import { RepeatingWeek } from "./repeating-week";
import { ActionRow, plainLinkClass } from "./ui/public-page";
import { SettingsCard, SettingsGroup, SettingsRow } from "./ui/settings-list";

/** An error under a setup form, read out as it appears. */
export function SetupError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="m-0 rounded-lg border border-missed-border bg-missed-soft px-4 py-3 text-missed-soft-foreground"
    >
      {children}
    </p>
  );
}

const weekdayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** Onboarding's week builder: training days, then each routine's exercises. */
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
  const choices = equipmentExercises(profile.equipment, contract);
  const strength = week.schedule.includes("strength");
  // The week as it stands, with a stand-in exercise in empty routines so
  // the preview shows each routine's colour before it has exercises.
  const preview = builtPlan(
    {
      ...week,
      routines: week.routines.map((ids) => (ids.length ? ids : ["plank"])),
    },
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
    update({
      ...week,
      routines: week.routines.map((routine, i) =>
        i === index ? ids : routine,
      ),
    });
  }

  return (
    <div className="grid max-w-3xl gap-6">
      {preview.ok && <RepeatingWeek days={repeatingWeek(preview.settings)} />}
      <SettingsGroup id="days" title={setupCopy.build.days}>
        <SettingsCard>
          {repeatingWeekdays.map((weekday, index) => (
            <SettingsRow key={weekday}>
              <ChoiceField
                className={rowFieldClass}
                segmentsClassName="w-full min-[480px]:w-auto [&_.bent-segment]:min-h-9 [&_.bent-segment]:flex-none [&_.bent-segment]:py-1.5 [&_.bent-segment]:text-meta"
                label={weekdayNames[index] ?? weekday}
                items={dayChoices}
                value={week.schedule[index] ?? "rest"}
                onValueChange={(value) => {
                  const choice = dayChoices.find((c) => c.value === value);
                  if (!choice) return;
                  update({
                    ...week,
                    schedule: week.schedule.map((day, i) =>
                      i === index ? choice.value : day,
                    ),
                  });
                }}
              />
            </SettingsRow>
          ))}
        </SettingsCard>
      </SettingsGroup>
      {strength && (
        <SettingsGroup id="routines" title={setupCopy.build.routines}>
          {week.routines.length > 1 && (
            <p className="m-0 text-meta text-muted-foreground">
              {setupCopy.build.rotation}
            </p>
          )}
          {week.routines.map((ids, index) => {
            const name = builtRoutineNames[index] ?? "Strength";
            const full = ids.length >= maximumRoutineExercises;
            const available = full
              ? []
              : choices.filter((c) => !ids.includes(c.id));
            return (
              <SettingsCard key={name} aria-label={name}>
                <SettingsRow className="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5">
                  <h3 className="m-0 text-[0.9375rem] font-semibold">{name}</h3>
                  {index > 0 && (
                    <Button
                      appearance="ghost"
                      size="sm"
                      onClick={() =>
                        update({
                          ...week,
                          routines: week.routines.filter((_, i) => i !== index),
                        })
                      }
                    >
                      {setupCopy.build.removeRoutine}
                      <Hidden>{name}</Hidden>
                    </Button>
                  )}
                </SettingsRow>
                {ids.map((id) => {
                  const exercise = choices.find((c) => c.id === id);
                  if (!exercise) return null;
                  return (
                    <SettingsRow
                      key={id}
                      className="flex min-h-12 items-center justify-between gap-3 px-4 py-1.5 text-[0.9375rem]"
                    >
                      <span>{exercise.name}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-meta text-muted-foreground tabular-nums">
                          {exercise.sets} × {exercise.min}–{exercise.max}
                          {exercise.mode === "seconds" ? " s" : ""}
                        </span>
                        <Button
                          appearance="ghost"
                          size="icon"
                          aria-label={setupCopy.build.removeExercise(
                            `${exercise.name} from ${name}`,
                          )}
                          onClick={() =>
                            setRoutine(
                              index,
                              ids.filter((item) => item !== id),
                            )
                          }
                        >
                          <Icon name="close" size={16} />
                        </Button>
                      </span>
                    </SettingsRow>
                  );
                })}
                {available.length > 0 && (
                  <SettingsRow className="px-4 py-3">
                    <SelectField
                      label={`${setupCopy.build.addExercise} to ${name}`}
                      placeholder="Choose an exercise"
                      items={available.map((c) => ({
                        value: c.id,
                        label: c.name,
                      }))}
                      value={null}
                      onValueChange={(value) => {
                        if (value && available.some((c) => c.id === value))
                          setRoutine(index, [...ids, value]);
                      }}
                    />
                  </SettingsRow>
                )}
                {full && (
                  <SettingsRow className="px-4 py-3 text-meta text-muted-foreground">
                    {setupCopy.build.full(name, maximumRoutineExercises)}
                  </SettingsRow>
                )}
              </SettingsCard>
            );
          })}
          {week.routines.length < maximumBuiltRoutines && (
            <Button
              appearance="outline"
              className="justify-self-start"
              onClick={() =>
                update({ ...week, routines: [...week.routines, []] })
              }
            >
              <Icon name="plus" size={16} />
              {setupCopy.build.addRoutine}
            </Button>
          )}
        </SettingsGroup>
      )}
      {error && <SetupError>{error}</SetupError>}
      <ActionRow>
        <Button
          appearance="primary"
          onClick={() => {
            const result = builtPlan(week, profile, timezone, today, saved);
            if (result.ok) onSave(result.settings);
            else setError(result.error);
          }}
        >
          {setupCopy.build.save}
        </Button>
        <Button className={plainLinkClass} onClick={onBack}>
          {setupCopy.build.back}
        </Button>
      </ActionRow>
    </div>
  );
}
