import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, LayoutAnimation, Pressable, View, useWindowDimensions } from "react-native";
import { lastExercise, progression, setResult } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings, Workout } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import { useTabNavigation } from "../../../navigation/hooks";
import { Button } from "../../../ui/Button";
import { StatusCircle } from "../../../ui/StatusCircle";
import { Symbol } from "../../../ui/Symbol";
import { AppText, AppTextInput } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";
import { useMotionAllowed } from "../../../ui/motion";
import { useLargeText } from "../../../ui/textSize";
import { cn } from "../../../ui/utils";
import { helpTitle, prescriptionText } from "../../shared/exercise";
import { DoneMark } from "./DoneMark";
import { ExerciseHistory } from "./ExerciseHistory";
import { HoldCountdown } from "./HoldTimer";
import type { HoldTimer } from "./HoldTimer";
import { targetLabel, targetSeconds } from "./hold";
import { fieldKey, inputPairs, pairsSetInputs, setInputs, setKeys } from "./inputs";
import type { SetInput } from "./inputs";
import { noteRestReplaced } from "./activity";
import { applySetChange, currentExercise, exerciseState, markUndo, setState, startedRest } from "./session";
import type { MarkUndo, RestStart, SetEntry, SetPlace } from "./session";
import type { WorkoutInputs } from "./useWorkoutInputs";

/**
 * Tracks which set holds the keyboard. A set's typed values save when focus
 * leaves the set: to another set, or when the keyboard closes. Moving between
 * fields of the same set keeps the values typed.
 */
function useSetFocus() {
  const blurred = useRef<{ id: string; leave: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(
    () => () => {
      if (blurred.current) clearTimeout(blurred.current.timer);
    },
    [],
  );
  function settle() {
    const pending = blurred.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    blurred.current = null;
    pending.leave();
  }
  return {
    focus(id: string) {
      const pending = blurred.current;
      if (pending?.id === id) {
        clearTimeout(pending.timer);
        blurred.current = null;
      } else settle();
    },
    blur(id: string, leave: () => void) {
      settle();
      blurred.current = {
        id,
        leave,
        timer: setTimeout(() => {
          blurred.current = null;
          leave();
        }, 150),
      };
    },
  };
}

/**
 * Saves a set action (Controlled, Done or Skip) for the set at `place`.
 * Marking a set Done starts its exercise's rest; a new rest ends one still
 * running early, and its alert with it. A hold on the set ends when the set
 * is handled, as of the tap. Returns whether the change saved.
 */
export function useSetAction({
  inputs,
  restOverride,
  restStart,
  hold,
  onRestStarted,
  onMarked,
}: {
  inputs: WorkoutInputs;
  restOverride?: number | null;
  restStart: RestStart | null;
  hold?: HoldTimer;
  /** Called with the rest a saved set action started, for its full length. */
  onRestStarted?: (rest: RestStart) => void;
  /** Called with the Undo for a saved action that changed its set's mark. */
  onMarked?: (undo: MarkUndo) => void;
}) {
  return (place: SetPlace, change: Partial<SetEntry>) => {
    const { exerciseIndex: ei, setIndex: si } = place;
    const at = Date.now();
    let replaced: number | null = null;
    let started: RestStart | null = null;
    let marked: MarkUndo | null = null;
    const saved = inputs.commit({
      keys: setKeys(ei, si),
      dropInvalid: change.skipped === true,
      place: `${ei}:${si}`,
      change: (value) => {
        const next = applySetChange(value, ei, si, change, { startRest: true, now: at, restSeconds: restOverride });
        replaced = next.restUntil !== value.restUntil ? value.restUntil : null;
        started = startedRest(value.restUntil, next.restUntil, at);
        marked = markUndo(value, next, place, restStart);
        return next;
      },
    });
    if (saved) {
      noteRestReplaced(replaced, at);
      if (started) onRestStarted?.(started);
      if (marked) onMarked?.(marked);
      if (hold?.hold?.exerciseIndex === ei && hold.hold.setIndex === si && (change.done || change.skipped))
        hold.end(at);
    }
    return saved;
  };
}

const setDot = {
  a: "bg-session-a",
  b: "bg-session-b",
  c: "bg-session-c",
  run: "bg-session-run",
  other: "bg-session-other",
} as const;

/**
 * The workout's exercises. The current exercise, the first with a set to
 * handle, is open: its name at 24 points, the prescription, How to, its
 * recent sessions and a row per set. Every other exercise is one row with
 * its status circle and a dot per set, done sets in the session's colour;
 * tapping it opens its sets. The selected set, the next to handle unless another is chosen, has
 * its fields boxed, Controlled and the last result for that set, and the
 * Done and Skip bar acts on it.
 */
export function ExerciseList({
  workout,
  settings,
  kind,
  inputs,
  history,
  hold,
  selected,
  onSelect,
  act,
}: {
  workout: Workout;
  settings: Settings;
  /** The session's colour, for the done sets' dots. */
  kind: SessionKind;
  inputs: WorkoutInputs;
  /** Earlier workouts for each set's last result and weight advice. */
  history: RecordEntry[];
  /** The hold timer for timed sets. */
  hold?: HoldTimer;
  /** The set the Done and Skip bar acts on. */
  selected: SetPlace | undefined;
  /** Chooses the set the Done and Skip bar acts on. */
  onSelect: (place: SetPlace) => void;
  /** Saves a set action; see `useSetAction`. */
  act: (place: SetPlace, change: Partial<SetEntry>) => boolean;
}) {
  const focus = useSetFocus();
  const motion = useMotionAllowed();
  const current = currentExercise(workout);
  const [opened, setOpened] = useState<readonly number[]>([]);
  // An exercise just finished stays open for its last set's Done circle,
  // then closes to its row.
  const [shownCurrent, setShownCurrent] = useState(current);
  const [finishing, setFinishing] = useState<number | null>(null);
  if (shownCurrent !== current) {
    setShownCurrent(current);
    setFinishing(shownCurrent >= 0 ? shownCurrent : null);
  }
  useEffect(() => {
    if (finishing === null) return;
    const timer = setTimeout(() => {
      if (motion) LayoutAnimation.configureNext(LayoutAnimation.create(240, "easeInEaseOut", "opacity"));
      setFinishing(null);
    }, 800);
    return () => clearTimeout(timer);
  }, [finishing, motion]);
  // Exercises with a value to check stay open, so a refused save or Finish
  // shows its field, as does the exercise whose hold is running.
  const flagged = new Set(
    [...Object.keys(inputs.errors).filter((key) => inputs.errors[key]), ...inputs.unconfirmed, ...inputs.held].map(
      (key) => Number(key.split(":")[0]),
    ),
  );
  // Open for a reason other than a tap on its row, so it has no close.
  const kept = (ei: number) =>
    ei === current ||
    ei === finishing ||
    ei === selected?.exerciseIndex ||
    ei === hold?.hold?.exerciseIndex ||
    flagged.has(ei);
  const isOpen = (ei: number) => kept(ei) || opened.includes(ei);
  return (
    <View className="overflow-hidden rounded-card border border-border bg-card border-continuous">
      {workout.exercises.map((exercise, ei) => (
        <View key={ei} className={cn(ei > 0 && "border-t border-separator")}>
          {isOpen(ei) ? (
            <ExerciseCard
              workout={workout}
              exerciseIndex={ei}
              settings={settings}
              inputs={inputs}
              history={history}
              current={ei === current}
              focus={focus}
              hold={hold}
              selected={selected?.exerciseIndex === ei ? selected.setIndex : undefined}
              onSelect={onSelect}
              act={act}
              onClose={
                kept(ei) || !opened.includes(ei)
                  ? undefined
                  : () => setOpened((list) => list.filter((index) => index !== ei))
              }
            />
          ) : (
            <ExerciseRow
              exercise={exercise}
              exerciseIndex={ei}
              kind={kind}
              onOpen={() => {
                haptic("selection");
                setOpened((list) => [...list, ei]);
              }}
            />
          )}
        </View>
      ))}
    </View>
  );
}

/** A closed exercise: its status, name and a dot per set. */
function ExerciseRow({
  exercise,
  exerciseIndex: ei,
  kind,
  onOpen,
}: {
  exercise: Workout["exercises"][number];
  exerciseIndex: number;
  kind: SessionKind;
  onOpen: () => void;
}) {
  const state = exerciseState(exercise, false);
  const done = exercise.sets.filter((set) => set.done).length;
  const planned = state === "planned";
  return (
    <Pressable
      testID={`exercise-${ei}`}
      accessibilityRole="button"
      accessibilityLabel={`${exercise.prescription.name}, ${planStateLabel(state).toLowerCase()}, ${done} of ${exercise.sets.length} sets done`}
      accessibilityHint="Shows its sets"
      accessibilityState={{ expanded: false }}
      onPress={onOpen}
      className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-card-alt"
    >
      <StatusCircle state={state} size={20} hidden />
      <AppText weight={planned ? "medium" : "semibold"} tone={planned ? "secondary" : "default"} className="flex-1">
        {exercise.prescription.name}
      </AppText>
      <View className="flex-row gap-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {exercise.sets.map((set, si) => (
          <View key={si} className={cn("size-1.5 rounded-full", set.done ? setDot[kind] : "bg-border-strong")} />
        ))}
      </View>
    </Pressable>
  );
}

function ExerciseCard({
  workout,
  exerciseIndex: ei,
  settings,
  inputs,
  history,
  current,
  focus,
  hold,
  selected,
  onSelect,
  act,
  onClose,
}: {
  workout: Workout;
  exerciseIndex: number;
  settings: Settings;
  inputs: WorkoutInputs;
  history: RecordEntry[];
  current: boolean;
  focus: ReturnType<typeof useSetFocus>;
  hold?: HoldTimer;
  selected: number | undefined;
  onSelect: (place: SetPlace) => void;
  act: (place: SetPlace, change: Partial<SetEntry>) => boolean;
  /** Closes an exercise opened by a tap; absent for the current exercise. */
  onClose?: () => void;
}) {
  const navigation = useTabNavigation<"WeekTab">();
  const large = useLargeText();
  const { width } = useWindowDimensions();
  const exercise = workout.exercises[ei];
  if (!exercise) return null;
  const p = exercise.prescription;
  const previous = lastExercise(history, p.id, settings.exerciseLinks, p);
  const advice = progression(p, previous, settings);
  const fields = setInputs(p, settings.units);
  const paired = !large && pairsSetInputs(fields.length, width);
  const state = exerciseState(exercise, current);
  const spoken = `${p.name}, ${planStateLabel(state).toLowerCase()}`;
  const heading = (
    <View className="min-w-0 flex-row items-start gap-3">
      <View className={cn(current ? "pt-1" : "pt-0.5")}>
        <StatusCircle state={state} size={current ? 24 : 20} hidden />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <AppText
          weight={current ? "heavy" : "bold"}
          accessibilityRole="header"
          accessibilityLabel={spoken}
          maxFontSizeMultiplier={current ? 1.6 : 2}
          className={cn(current ? "text-[24px] leading-[29px] tracking-heading" : "text-[17px] leading-[22px]")}
        >
          {p.name}
        </AppText>
        <AppText textRole="footnote" tone="secondary" numeric>
          {prescriptionText(p)}
        </AppText>
      </View>
    </View>
  );
  return (
    <View testID={current ? `exercise-${ei}` : `exercise-${ei}-open`} className="gap-3 py-4">
      <View className="gap-2 px-4">
        <View className="flex-row items-start gap-3">
          {onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${spoken}, ${prescriptionText(p)}`}
              accessibilityHint="Hides its sets"
              accessibilityState={{ expanded: true }}
              onPress={() => {
                haptic("selection");
                onClose();
              }}
              className="min-w-0 flex-1 active:opacity-70"
            >
              {heading}
            </Pressable>
          ) : (
            <View className="min-w-0 flex-1">{heading}</View>
          )}
          <Button
            label="How to"
            tone="secondary"
            size="compact"
            accessibilityLabel={`How to do ${helpTitle(p.id, settings, p)}`}
            testID={`exercise-${ei}-guide`}
            onPress={() => navigation.navigate("ExerciseGuide", { id: p.id, prescription: p })}
          />
        </View>
        {advice ? (
          <View className="flex-row items-start gap-1.5">
            <Symbol name="lightbulb" size={13} tintColorClassName="accent-primary" />
            <AppText textRole="footnote" tone="secondary" className="flex-1">
              {advice.text}
            </AppText>
          </View>
        ) : null}
        <ExerciseHistory history={history} prescription={p} settings={settings} testID={`exercise-${ei}-history`} />
      </View>
      {/* Large text and paired inputs show each input's heading above it. */}
      {large || paired ? null : (
        <View
          className="flex-row items-center gap-2 px-4"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <AppText textRole="caption" weight="semibold" tone="muted" className="w-12 tracking-wider uppercase">
            Set
          </AppText>
          {fields.map((input) => (
            <AppText
              key={input.field}
              textRole="caption"
              weight="semibold"
              tone="muted"
              numberOfLines={1}
              className="min-w-0 flex-1 tracking-wider uppercase"
            >
              {input.heading}
            </AppText>
          ))}
        </View>
      )}
      <View>
        {exercise.sets.map((set, si) => (
          <SetRow
            key={si}
            name={`${p.name} set ${si + 1}`}
            exerciseIndex={ei}
            setIndex={si}
            set={set}
            fields={fields}
            paired={paired}
            units={settings.units}
            inputs={inputs}
            focus={focus}
            selected={selected === si}
            onSelect={() => onSelect({ exerciseIndex: ei, setIndex: si })}
            act={(change) => act({ exerciseIndex: ei, setIndex: si }, change)}
            hold={p.mode === "seconds" ? hold : undefined}
            side={p.side}
            last={previous?.sets[si] ? setResult(previous.sets[si], previous.prescription, settings.units) : undefined}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * The row's done-soft flash as a set is marked done: it clears over 600 ms,
 * and stays off with Reduce Motion. `play` counts the times the set became
 * done while showing, for its Done circle.
 */
function useDoneFlash(done: boolean) {
  const motion = useMotionAllowed();
  const flash = useRef(new Animated.Value(0)).current;
  const [was, setWas] = useState(done);
  const [play, setPlay] = useState(0);
  if (was !== done) {
    setWas(done);
    if (done) setPlay(play + 1);
  }
  // Reduce Motion turned on mid-flash clears it at once.
  useEffect(() => {
    if (!motion) flash.setValue(0);
  }, [motion, flash]);
  // The flash plays for a new Done only, not again when motion returns.
  const motionNow = useRef(motion);
  useLayoutEffect(() => {
    motionNow.current = motion;
  });
  useEffect(() => {
    if (play === 0 || !motionNow.current) return;
    flash.setValue(1);
    const clear = Animated.timing(flash, {
      toValue: 0,
      duration: 600,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    clear.start();
    return () => clear.stop();
  }, [play, flash]);
  return { flash, play, motion };
}

function SetRow({
  name,
  exerciseIndex: ei,
  setIndex: si,
  set,
  fields,
  paired,
  units,
  inputs,
  focus,
  selected,
  onSelect,
  act,
  hold,
  side,
  last,
}: {
  name: string;
  exerciseIndex: number;
  setIndex: number;
  set: SetEntry;
  fields: SetInput[];
  /** Shows the inputs two to a row, each under its own heading. */
  paired: boolean;
  units: Settings["units"];
  inputs: WorkoutInputs;
  focus: ReturnType<typeof useSetFocus>;
  selected: boolean;
  onSelect: () => void;
  act: (change: Partial<SetEntry>) => boolean;
  /** The hold timer, for a timed set. */
  hold?: HoldTimer;
  side: boolean;
  /** The last result for this set, as "16 kg · 12 / 12 reps". */
  last: string | undefined;
}) {
  const large = useLargeText();
  const id = `${ei}:${si}`;
  const keys = setKeys(ei, si);
  const problems = keys.flatMap((key) => {
    const text = inputs.errors[key];
    return text ? [{ key, text }] : [];
  });
  const unconfirmed = keys.some((key) => inputs.unconfirmed.includes(key));
  const held = inputs.held.some((key) => keys.includes(key));
  const testBase = `set-${ei}-${si}`;
  const holding = hold?.hold?.exerciseIndex === ei && hold.hold.setIndex === si;
  const targets = {
    seconds: targetSeconds(inputs.text(fieldKey(ei, si, "value")), set.value),
    right: side ? targetSeconds(inputs.text(fieldKey(ei, si, "right")), set.right ?? set.value) : null,
  };
  const state = setState(set, selected);
  const { flash, play, motion } = useDoneFlash(set.done);
  const inputViews = fields.map((input) => {
    const key = fieldKey(ei, si, input.field);
    const invalid = Boolean(inputs.errors[key]);
    const flagged = inputs.held.includes(key) || inputs.unconfirmed.includes(key);
    return (
      <View key={input.field} className={cn("min-w-0 flex-1 gap-0.5", large && "min-w-[45%]")}>
        {large || paired ? (
          <AppText textRole="caption" weight="medium" tone="muted" importantForAccessibility="no">
            {input.heading}
          </AppText>
        ) : null}
        <AppTextInput
          testID={`${testBase}-${input.field}`}
          accessibilityLabel={`${name} ${input.spoken}`}
          accessibilityHint={input.hint}
          value={inputs.text(key)}
          onChangeText={(value) => inputs.setText(key, value)}
          onFocus={() => {
            focus.focus(id);
            if (!selected) onSelect();
          }}
          onBlur={() => focus.blur(id, () => inputs.commit({ keys, place: id }))}
          // The running hold owns its seconds until it ends or stops.
          editable={!(holding && (input.field === "value" || input.field === "right"))}
          keyboardType={input.integer ? "number-pad" : "decimal-pad"}
          inputMode={input.integer ? "numeric" : "decimal"}
          selectTextOnFocus
          maxLength={12}
          numeric
          className={cn(
            "min-h-11 px-2 font-mono text-lg font-semibold",
            !selected && !invalid && !flagged && "border-transparent bg-transparent",
            set.skipped && "opacity-60",
            invalid ? "bg-danger-soft" : flagged ? "bg-missed-soft" : undefined,
          )}
        />
      </View>
    );
  });
  return (
    <View testID={testBase} className={cn("border-t border-separator", selected && "bg-card-alt")}>
      <Animated.View
        className="absolute inset-0 bg-done-soft"
        // eslint-disable-next-line no-restricted-syntax -- the flash is an animated value.
        style={{ opacity: flash }}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View className="gap-2.5 px-4 py-3">
        <View className={cn("flex-row items-center gap-2", large && "flex-wrap")}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${planStateLabel(state).toLowerCase()}`}
            accessibilityHint={selected ? undefined : "Selects this set for Done and Skip"}
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              haptic("selection");
              onSelect();
            }}
            hitSlop={6}
            testID={`${testBase}-select`}
            className={cn("min-h-11 flex-row items-center gap-2", large ? "pr-2" : "w-12")}
          >
            {set.done ? (
              <DoneMark play={play} motion={motion} size={20} />
            ) : (
              <StatusCircle state={state} size={20} hidden />
            )}
            <AppText textRole="footnote" weight="medium" tone="muted" numeric>
              {si + 1}
            </AppText>
          </Pressable>
          {paired ? (
            <View className="min-w-0 flex-1 gap-2">
              {inputPairs(inputViews).map((pair, index) => (
                <View key={index} className="flex-row items-end gap-1.5">
                  {pair}
                </View>
              ))}
            </View>
          ) : (
            inputViews
          )}
        </View>
        {selected ? (
          <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Pressable
              testID={`${testBase}-controlled`}
              accessibilityRole="checkbox"
              accessibilityLabel={`${name} controlled`}
              accessibilityState={{ checked: set.controlled }}
              onPress={() => {
                haptic("selection");
                act({ controlled: !set.controlled });
              }}
              hitSlop={4}
              className="min-h-9 flex-row items-center gap-1.5 active:opacity-70"
            >
              <Symbol
                name={set.controlled ? "checkmark.square.fill" : "square"}
                size={18}
                tintColorClassName={set.controlled ? "accent-done" : "accent-icon"}
              />
              <AppText textRole="footnote" weight="semibold">
                Controlled
              </AppText>
            </Pressable>
            {last ? (
              <View className="flex-row items-center gap-1" accessible accessibilityLabel={`Last time: ${last}`}>
                <Symbol name="clock.arrow.circlepath" size={12} tintColorClassName="accent-icon" />
                <AppText textRole="footnote" tone="muted" numeric className="font-mono">
                  {last}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}
        {hold && holding ? <HoldCountdown timer={hold} testID={`${testBase}-hold`} /> : null}
        {hold && !holding && !set.done && !set.skipped ? (
          <Button
            label={`Start hold · ${targetLabel(targets.seconds)}${side ? " each side" : ""}`}
            tone={selected ? "tinted" : "secondary"}
            size={selected ? "default" : "compact"}
            icon="timer"
            fullWidth
            disabled={hold.hold !== null}
            accessibilityHint={
              hold.hold ? "Another hold is running." : "Counts down 5 seconds to get into position, then the hold."
            }
            testID={`${testBase}-start-hold`}
            onPress={() => hold.start(ei, si, targets)}
          />
        ) : null}
        {problems.map((problem) => (
          <AppText key={problem.key} textRole="footnote" tone="danger" accessibilityRole="alert">
            {problem.text}
          </AppText>
        ))}
        {unconfirmed ? (
          <AppText textRole="footnote" tone="missed">
            Check this weight is in {units}, then leave the set to save it.
          </AppText>
        ) : held ? (
          <AppText textRole="footnote" tone="missed">
            Saved on another device since you typed here.
          </AppText>
        ) : null}
        {inputs.message?.place === id ? (
          <AppText textRole="footnote" tone="danger" accessibilityRole="alert">
            {inputs.message.text}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}
