import type { StaticScreenProps } from "@react-navigation/native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { DateField, Segmented } from "../../ui/Form";
import { Card, Screen, SectionTitle } from "../../ui/Layout";
import type { ScrollHandle } from "../../ui/Layout";
import { ListSection, ListToggleRow } from "../../ui/List";
import { AppText } from "../../ui/Text";
import { EditorIntro, NumberInput, SaveBar, useDiscardGuard, useFieldFocus, useSettingsEditor } from "./parts";
import { RotationPreview } from "./RotationPreview";
import { RoutineEditor } from "./RoutineEditor";
import { newRoutine, weekdayNames, weekdays } from "./rules";
import { runCopy, runningContract, speaksOnWatch, watchSpeechContract } from "@bent/fitness-contracts/running";
import { storedExercises } from "@bent/fitness-contracts";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { libraryExercises } from "@bent/fitness-contracts/custom";

type Day = "strength" | "run" | "rest";

/**
 * The repeating week, used by Settings and by Week's Schedule screen.
 * Settings opens it at a routine, or with a new routine added.
 */
export function PlanSettingsScreen({ route }: StaticScreenProps<{ routine?: string; add?: boolean } | undefined>) {
  const { sync } = useConfiguredAccount();
  // A new routine is added once, not again when the editor reloads the saved settings.
  const added = useRef(false);
  const add = Boolean(route.params?.add) && !added.current;
  return (
    <PlanEditor
      key={sync.editorReset}
      open={route.params?.routine}
      add={add}
      onAdded={() => {
        added.current = true;
      }}
    />
  );
}

function PlanEditor({ open, add, onAdded }: { open?: string; add: boolean; onAdded: () => void }) {
  const editor = useSettingsEditor();
  const { draft, update } = editor;
  const fields = useFieldFocus();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(open ? [open] : []));
  const scroll = useRef<ScrollHandle>(null);
  // Opened at a routine: it scrolls into view once it and the Routines section have their places.
  const target = useRef(open);
  const places = useRef<{ section?: number; routines: Record<string, number> }>({ routines: {} });
  function scrollToTarget() {
    const id = target.current;
    const section = places.current.section;
    const routine = id ? places.current.routines[id] : undefined;
    if (section === undefined || routine === undefined) return;
    target.current = undefined;
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0, section + routine - 96), animated: true }));
  }
  useDiscardGuard(editor.dirty);

  function addRoutine() {
    const routine = newRoutine(crypto.randomUUID());
    update({ routines: [...draft.routines, routine] });
    setExpanded((current) => new Set(current).add(routine.id));
    return routine.id;
  }

  const addOnOpen = useEffectEvent(() => {
    onAdded();
    target.current = addRoutine();
  });
  useEffect(() => {
    if (add) addOnOpen();
  }, [add]);

  /** Opens the routine that holds the field, then focuses it. */
  function goTo(id: string) {
    const match = /^(?:routine-(\d+)|[a-z]+-(\d+)-\d+)$/.exec(id);
    const index = Number(match?.[1] ?? match?.[2]);
    const routine = Number.isInteger(index) ? draft.routines[index] : undefined;
    if (routine) setExpanded((current) => new Set(current).add(routine.id));
    fields.focus(id);
  }

  return (
    <Screen testID="screen-plan-settings" scrollRef={scroll}>
      <EditorIntro>
        Strength days take turns through your routines in calendar order, counted from the plan start date. A missed day
        keeps its routine, so the next strength day still moves on to the next routine. To catch up, open the missed day
        in Your week and choose Do this workout today. Changing the start date can change which routine falls on each
        future day. Recorded workouts keep their results.
      </EditorIntro>

      <Card>
        <DateField
          label="Plan start date"
          value={draft.startDate}
          onChange={(startDate) => update({ startDate })}
          testID="plan-start-date"
        />
        <NumberInput
          label="Introduction · weeks at 2 sets"
          value={draft.introductionWeeks}
          integer
          onChange={(weeks) => update({ introductionWeeks: weeks ?? Number.NaN })}
          inputRef={fields.register("introduction")}
          hint="Up to two sets per exercise for these first weeks, from 0 to 8."
          testID="plan-introduction"
        />
      </Card>

      <View className="gap-3">
        <SectionTitle>Days</SectionTitle>
        {editor.sync.storedContract >= runningContract ? (
          <AppText className="px-1" textRole="footnote" tone="secondary">
            {runCopy.stepsHelp}
          </AppText>
        ) : null}
        <Card>
          {weekdays.map((name, i) => (
            <View key={name} className="flex-row items-center gap-3">
              <AppText weight="semibold" className="w-11" accessibilityLabel={weekdayNames[i]}>
                {name}
              </AppText>
              <View className="flex-1">
                <Segmented<Day>
                  label={weekdayNames[i] ?? name}
                  value={draft.schedule[i] ?? "rest"}
                  options={[
                    { value: "strength", label: "Strength" },
                    { value: "run", label: "Run" },
                    { value: "rest", label: "Rest" },
                  ]}
                  onChange={(value) => update({ schedule: draft.schedule.map((day, j) => (i === j ? value : day)) })}
                  testID={`day-${i}`}
                />
              </View>
            </View>
          ))}
        </Card>
      </View>

      {editor.sync.storedContract >= watchSpeechContract ? (
        <ListSection title={runCopy.cues} footer={runCopy.watchSpeechHelp}>
          <ListToggleRow
            label={runCopy.watchSpeech}
            value={speaksOnWatch(draft)}
            onValueChange={(watchSpeech) => update({ watchSpeech })}
            testID="watch-speech"
          />
        </ListSection>
      ) : null}

      <RotationPreview draft={draft} />

      <View
        className="gap-3"
        onLayout={({ nativeEvent: { layout } }) => {
          places.current.section = layout.y;
          scrollToTarget();
        }}
      >
        <SectionTitle>Routines</SectionTitle>
        <AppText textRole="footnote" tone="secondary" className="px-1">
          Changes apply to new workouts. Sessions already started keep their exercise list and targets.
        </AppText>
        {draft.routines.map((routine, ri) => (
          <View
            key={routine.id}
            onLayout={({ nativeEvent: { layout } }) => {
              places.current.routines[routine.id] = layout.y;
              scrollToTarget();
            }}
          >
            <RoutineEditor
              routine={routine}
              index={ri}
              expanded={expanded.has(routine.id)}
              onToggle={() =>
                setExpanded((current) => {
                  const next = new Set(current);
                  if (!next.delete(routine.id)) next.add(routine.id);
                  return next;
                })
              }
              onChange={(next) => update({ routines: draft.routines.map((item, i) => (i === ri ? next : item)) })}
              onRemove={() => update({ routines: draft.routines.filter((_, i) => i !== ri) })}
              register={fields.register}
              // Exercises a newer records contract added wait until Fitness stores it.
              library={storedExercises(libraryExercises(draft), editor.sync.storedContract)}
              kind={sessionKindOf(draft, { type: "strength", routine })}
            />
          </View>
        ))}
        <Button
          label="Add routine"
          icon="plus"
          tone="secondary"
          onPress={() => void addRoutine()}
          testID="add-routine"
        />
      </View>

      <SaveBar
        onSave={() => editor.save(draft)}
        status={editor.status}
        error={editor.error}
        syncError={editor.sync.error}
        onGoTo={goTo}
      />
    </Screen>
  );
}
