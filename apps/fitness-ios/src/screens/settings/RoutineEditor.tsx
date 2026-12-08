import { ActionSheetIOS, Alert, Pressable, Switch, View } from "react-native";
import type { TextInputInstance } from "react-native";
import { useCSSVariable } from "uniwind";
import type { Exercise, Routine } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { Button, IconButton } from "../../ui/Button";
import { Segmented } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Card } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { ExerciseThumb, prescriptionText } from "../shared/exercise";
import { InputField, NumberInput } from "./parts";
import { addExercise, exerciseChoices, move } from "./rules";

type Register = (id: string) => (instance: TextInputInstance | null) => void;

/** One routine: its name, exercises and their prescriptions. Collapsed, it shows a summary. */
export function RoutineEditor({
  routine,
  index,
  expanded,
  onToggle,
  onChange,
  onRemove,
  register,
  library,
  kind,
}: {
  routine: Routine;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (next: Routine) => void;
  onRemove: () => void;
  register: Register;
  /** The exercises a routine can add: the catalogue's and the account's own. */
  library: Exercise[];
  /** The routine's session colour, as the Week shows it. */
  kind: SessionKind;
}) {
  const ri = index;
  const large = useLargeText();
  const summary = `${routine.name} · ${routine.exercises.length} exercises`;

  function chooseExercise() {
    const choices = exerciseChoices(routine, library);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: "Add an exercise",
        options: [...choices.map((choice) => choice.label), "Cancel"],
        cancelButtonIndex: choices.length,
        disabledButtonIndices: choices.flatMap((choice, i) => (choice.included ? [i] : [])),
      },
      (selected) => {
        const choice = choices[selected];
        if (!choice || choice.included) return;
        haptic("light");
        onChange(addExercise(routine, choice.id, library));
      },
    );
  }

  return (
    <Card className="gap-0 p-0" testID={`routine-${ri}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint={expanded ? "Collapses this routine" : "Shows this routine's exercises to edit"}
        accessibilityState={{ expanded }}
        onPress={() => {
          haptic("selection");
          onToggle();
        }}
        className="min-h-14 flex-row items-center gap-3 rounded-card px-4 py-3 border-continuous active:bg-card-alt"
        testID={`routine-toggle-${ri}`}
      >
        <SessionSwatch kind={kind} />
        {/* At accessibility text sizes the name wraps and the count sits under it. */}
        <View className={cn("min-w-0 flex-1 flex-row items-center gap-2", large && "flex-col items-start gap-0.5")}>
          <AppText weight="semibold" numberOfLines={large ? undefined : 1} className="shrink">
            {routine.name || `Routine ${ri + 1}`}
          </AppText>
          <View
            className="flex-row items-center gap-1"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Symbol name="dumbbell" size={13} tintColorClassName="accent-foreground-muted" />
            <AppText tone="muted" numeric className="font-mono text-[13px] leading-4">
              {routine.exercises.length}
            </AppText>
          </View>
        </View>
        <Symbol
          name={expanded ? "chevron.up" : "chevron.down"}
          size={13}
          weight="semibold"
          tintColorClassName="accent-chevron"
        />
      </Pressable>
      {expanded ? (
        <View className="gap-4 px-4 pb-4">
          <InputField
            label="Routine name"
            value={routine.name}
            onChangeText={(name) => onChange({ ...routine, name })}
            maxLength={160}
            inputRef={register(`routine-${ri}`)}
            testID={`routine-name-${ri}`}
          />
          {routine.exercises.map((exercise, ei) => (
            <ExerciseEditor
              key={`${exercise.id}:${ei}`}
              exercise={exercise}
              position={ei}
              count={routine.exercises.length}
              routineIndex={ri}
              register={register}
              onChange={(patch) =>
                onChange({
                  ...routine,
                  exercises: routine.exercises.map((item, j) => (j === ei ? { ...item, ...patch } : item)),
                })
              }
              onMove={(direction) => onChange({ ...routine, exercises: move(routine.exercises, ei, direction) })}
              onRemove={() =>
                Alert.alert("Remove exercise?", `Remove ${exercise.name} from this routine?`, [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Remove",
                    style: "destructive",
                    onPress: () => onChange({ ...routine, exercises: routine.exercises.filter((_, i) => i !== ei) }),
                  },
                ])
              }
            />
          ))}
          <Button
            label="Add an exercise"
            icon="plus"
            tone="tinted"
            onPress={chooseExercise}
            testID={`add-exercise-${ri}`}
          />
          <Button
            label="Remove routine"
            icon="trash"
            tone="danger"
            onPress={() =>
              Alert.alert(
                "Remove routine?",
                `Remove ${routine.name}? Recorded workouts keep their original exercises.`,
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Remove", style: "destructive", onPress: onRemove },
                ],
              )
            }
            testID={`remove-routine-${ri}`}
          />
        </View>
      ) : null}
    </Card>
  );
}

function ExerciseEditor({
  exercise,
  position,
  count,
  routineIndex,
  register,
  onChange,
  onMove,
  onRemove,
}: {
  exercise: Exercise;
  position: number;
  count: number;
  routineIndex: number;
  register: Register;
  onChange: (patch: Partial<Exercise>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const track = useCSSVariable("--color-primary");
  // At accessibility text sizes the heading and the number fields stack, so their words stay whole.
  const large = useLargeText();
  const key = `${routineIndex}-${position}`;
  const thumb = <ExerciseThumb id={exercise.id} width={64} />;
  const heading = (
    <View className={cn("min-w-0 gap-0.5", !large && "flex-1")}>
      <AppText weight="semibold" accessibilityRole="header">
        {position + 1}. {exercise.name}
      </AppText>
      <AppText textRole="caption" tone="muted">
        {Number.isFinite(exercise.sets) &&
        Number.isFinite(exercise.min) &&
        Number.isFinite(exercise.max) &&
        Number.isFinite(exercise.rest)
          ? prescriptionText(exercise)
          : "Enter the sets, range and rest"}
      </AppText>
    </View>
  );
  const moves = (
    <>
      <IconButton
        icon="chevron.up"
        label={`Move ${exercise.name} up`}
        size="md"
        disabled={position === 0}
        onPress={() => onMove(-1)}
      />
      <IconButton
        icon="chevron.down"
        label={`Move ${exercise.name} down`}
        size="md"
        disabled={position === count - 1}
        onPress={() => onMove(1)}
      />
    </>
  );
  return (
    <View
      className="gap-3 rounded-control border border-border bg-card-alt p-3 border-continuous"
      testID={`exercise-${key}`}
    >
      {large ? (
        // At accessibility text sizes the name takes the full width and the
        // picture and move buttons sit below it, so words stay whole.
        <>
          {heading}
          <View className="flex-row items-center gap-3">
            {thumb}
            <View className="flex-1" />
            {moves}
          </View>
        </>
      ) : (
        <View className="flex-row items-center gap-3">
          {thumb}
          {heading}
          {moves}
        </View>
      )}
      <View className={cn("flex-row gap-3", large && "flex-col")}>
        <NumberInput
          label="Sets"
          value={exercise.sets}
          integer
          onChange={(sets) => onChange({ sets: sets ?? Number.NaN })}
          inputRef={register(`sets-${key}`)}
          className={cn(!large && "flex-1")}
          testID={`sets-${key}`}
        />
        <NumberInput
          label="Rest · seconds"
          value={exercise.rest}
          integer
          onChange={(rest) => onChange({ rest: rest ?? Number.NaN })}
          inputRef={register(`rest-${key}`)}
          className={cn(!large && "flex-1")}
          testID={`rest-${key}`}
        />
      </View>
      <View className={cn("flex-row gap-3", large && "flex-col")}>
        <NumberInput
          label="Minimum"
          value={exercise.min}
          onChange={(min) => onChange({ min: min ?? Number.NaN })}
          inputRef={register(`min-${key}`)}
          className={cn(!large && "flex-1")}
          testID={`min-${key}`}
        />
        <NumberInput
          label="Maximum"
          value={exercise.max}
          onChange={(max) => onChange({ max: max ?? Number.NaN })}
          inputRef={register(`max-${key}`)}
          className={cn(!large && "flex-1")}
          testID={`max-${key}`}
        />
      </View>
      <View className="gap-1.5">
        <AppText textRole="footnote" weight="medium" tone="secondary">
          Measure
        </AppText>
        <Segmented
          label={`Measure ${exercise.name}`}
          value={exercise.mode}
          options={[
            { value: "reps", label: "Reps" },
            { value: "seconds", label: "Seconds" },
          ]}
          onChange={(mode) => onChange({ mode })}
          testID={`mode-${key}`}
        />
      </View>
      <View className={cn("flex-row items-center justify-between gap-3", large && "flex-col items-start gap-2")}>
        <AppText>Log both sides</AppText>
        <Switch
          accessibilityLabel={`Log both sides for ${exercise.name}`}
          value={exercise.side}
          onValueChange={(side) => {
            haptic("selection");
            onChange({ side });
          }}
          trackColor={{ true: typeof track === "string" ? track : undefined, false: undefined }}
          testID={`side-${key}`}
        />
      </View>
      <Button
        label="Remove exercise"
        tone="plain"
        size="compact"
        icon="minus.circle"
        onPress={onRemove}
        accessibilityLabel={`Remove ${exercise.name}`}
      />
    </View>
  );
}
