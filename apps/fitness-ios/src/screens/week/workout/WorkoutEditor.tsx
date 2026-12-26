import { useIsFocused, useNavigation, usePreventRemove } from "@react-navigation/native";
import { useKeepAwake } from "expo-keep-awake";
import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { loadNote } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings, Workout } from "@bent/fitness-contracts/domain";
import { finishedWorkout, lateFinish } from "@bent/fitness-contracts/finish";
import { timeOfDay } from "@bent/fitness-contracts/timing";
import { useAccount } from "../../../account/AccountProvider";
import type { Sync } from "../../../account/AccountProvider";
import { runningHoldEnd, setClocks, useFinishPrompt, useSetClock } from "../../../data/finish";
import { drafts } from "../../../data/storage";
import { Button } from "../../../ui/Button";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { Notice, Screen } from "../../../ui/Layout";
import { AppText } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";
import { useLargeText } from "../../../ui/textSize";
import { bannerGivesCue, noteRestReplaced } from "./activity";
import { ExerciseList, useSetAction } from "./ExerciseList";
import { FinishPrompt, askWhenFinished } from "./FinishPrompt";
import { useHoldTimer } from "./HoldTimer";
import { forgetRestOverride, setKeys, storedRestOverride, workoutRestKey } from "./inputs";
import { InputNotices, NotesField } from "./InputNotices";
import { RestControls, SessionTimer } from "./SessionTimer";
import {
  applySetChange,
  canUndoMark,
  chosenAfterMark,
  selectedSet,
  sessionProgress,
  startedRest,
  undoMark,
  undoMarkLabel,
} from "./session";
import type { MarkUndo, RestStart, SetEntry, SetPlace } from "./session";
import { SetBar } from "./SetBar";
import { SetTrack } from "./SetTrack";
import { useWorkoutHeader } from "./WorkoutHeader";
import { alertShownAsBanner, endWorkoutActivity, useLoggerShowing, useTimerBanners } from "./useWorkoutActivity";
import { draftBackend, useWorkoutInputs } from "./useWorkoutInputs";

/** Keeps the iPhone awake while it is drawn. */
function StayAwake() {
  useKeepAwake("bent-fitness-workout");
  return null;
}

/**
 * The logger for a workout in progress: timers, every exercise and set,
 * notes, finishing and discarding. The iPhone stays awake while it is on
 * screen.
 * The account keeps the Live Activity in step with the workout.
 */
export function WorkoutEditor({
  entry,
  settings,
  sync,
  owner,
  onFinish,
  onDiscard,
}: {
  entry: RecordEntry & { data: Workout };
  settings: Settings;
  sync: Sync;
  owner: string;
  onFinish: () => void;
  onDiscard: () => void;
}) {
  // Behind another tab the logger stays mounted; see `bannerGivesCue`.
  const focused = useIsFocused();
  useLoggerShowing(focused);
  const banners = useTimerBanners(focused);
  const bannerCovers = (at: number) => bannerGivesCue(focused, banners, alertShownAsBanner(entry.id, at));
  const workout = entry.data;
  // Saves name the revision this editor last showed, plus its own saves
  // since. If another device changed or finished the workout first, the save
  // is refused on this iPhone and the typed values stay for review, rather
  // than queueing an edit Fitness refuses.
  const expected = useRef(entry.revision);
  useEffect(() => {
    expected.current = entry.revision;
  }, [entry.revision]);
  const inputs = useWorkoutInputs({
    workout,
    units: settings.units,
    owner,
    workoutId: entry.id,
    save: (next) => {
      if (!sync.put(next, entry.id, expected.current)) return false;
      expected.current += 1;
      return true;
    },
  });
  // Closing the screen asks first while typed values are held only in memory
  // and can't be saved to the account, whether by Back, the swipe or a link.
  const navigation = useNavigation();
  usePreventRemove(inputs.memoryOnly, ({ data }) => {
    if (!inputs.losesOnClose()) return navigation.dispatch(data.action);
    haptic("warning");
    Alert.alert(
      "Leave without saving typed values?",
      "Some typed values could not be saved to your account or kept on this device.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: () => navigation.dispatch(data.action) },
      ],
    );
  });
  // The header's sync status says when typed values wait on this iPhone.
  const { setInputPending } = useAccount();
  useEffect(() => {
    setInputPending(inputs.pending);
    return () => setInputPending(false);
  }, [inputs.pending, setInputPending]);
  const progress = sessionProgress(workout);
  const history = sync.records.filter((record) => record.id !== entry.id);
  const restKey = workoutRestKey(entry.id);
  // The workout ID in lower case, so a workout an older build queued under an
  // upper-case ID keeps the rest length chosen here once it syncs.
  const workoutKey = entry.id.toLowerCase();
  const [restOverride, setRestOverride] = useState<number | null>(() => {
    try {
      return storedRestOverride((key) => drafts.get(owner, key), workoutKey);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      setRestOverride(storedRestOverride((key) => drafts.get(owner, key), workoutKey));
    } catch {
      setRestOverride(null);
    }
  }, [owner, workoutKey]);

  function clearRestOverride() {
    setRestOverride(null);
    try {
      forgetRestOverride(draftBackend(owner), entry.id);
    } catch {
      // Ignore unavailable device storage.
    }
  }

  // The rest started on this iPhone, so the timer shows its full length.
  const [restStart, setRestStart] = useState<RestStart | null>(null);

  /**
   * Sets the rest's deadline, as tapped at `at`. `seconds` is the rest's
   * full length when it differs from the time to the deadline, as after
   * − 15 s or + 15 s, or null when the length isn't known.
   */
  function setRest(restUntil: number | null, at = Date.now(), seconds?: number | null) {
    let replaced: number | null = null;
    const saved = inputs.commit({
      keys: [],
      change: (current) => {
        replaced = current.restUntil !== restUntil ? current.restUntil : null;
        return { ...current, restUntil };
      },
      place: "timer",
    });
    // A new rest ends one still running early, and its alert with it.
    if (saved && restUntil !== null) {
      noteRestReplaced(replaced, at);
      setRestStart(
        seconds === null ? null : { deadline: restUntil, seconds: seconds ?? Math.round((restUntil - at) / 1000) },
      );
    }
  }

  function setRestLength(seconds: number | null) {
    if (seconds === null) {
      clearRestOverride();
      return;
    }
    setRestOverride(seconds);
    try {
      drafts.set(owner, restKey, String(seconds));
    } catch {
      // Keep the override for this session when device storage is unavailable.
    }
  }

  // The set the Done and Skip bar acts on: one chosen by a tap, else the next to handle.
  const [chosen, setChosen] = useState<SetPlace | null>(null);
  /** Once the chosen set is marked, the bar moves on to the next set to handle. */
  function releaseChosen(place: SetPlace) {
    setChosen((current) => chosenAfterMark(current, place));
  }

  const hold = useHoldTimer({
    workoutId: entry.id,
    workout,
    bannerCovers,
    record: (held, change, at) => {
      let started: RestStart | null = null;
      const saved = inputs.commit({
        keys: setKeys(held.exerciseIndex, held.setIndex),
        place: `${held.exerciseIndex}:${held.setIndex}`,
        change: (current) => {
          const next = applySetChange(current, held.exerciseIndex, held.setIndex, change, {
            startRest: true,
            now: at,
            restSeconds: restOverride,
          });
          started = startedRest(current.restUntil, next.restUntil, at);
          return next;
        },
      });
      if (saved && started) setRestStart(started);
      if (saved && (change.done || change.skipped)) releaseChosen(held);
      return saved;
    },
    // Starting a hold ends a rest that is still running.
    onStart: () => {
      if (workout.restUntil !== null && workout.restUntil > Date.now()) setRest(null);
    },
  });

  const clock = useSetClock(owner, entry.id);
  const quietWorkout = useFinishPrompt(workout, clock, runningHoldEnd(entry.id));
  const lastSetAt = clock?.setAt ?? null;
  const lastSetTime = lastSetAt === null ? "" : timeOfDay(lastSetAt, settings.timezone);

  /** Finishing at the last set's time also skips the sets left, as its prompt says. */
  function finishAt(at: number, skipLeft = false) {
    if (inputs.commit({ change: (current) => finishedWorkout(current, at, { skipLeft }) })) {
      endWorkoutActivity(entry.id);
      haptic("success");
      onFinish();
    } else haptic("error");
  }

  /** Finish asks when the workout ended if the last set was a while ago. */
  function finish() {
    const late = lateFinish(workout, clock, Date.now());
    if (late === null) finishAt(Date.now());
    else
      askWhenFinished(
        lastSetTime,
        () => finishAt(late),
        () => finishAt(Date.now()),
      );
  }

  function discard() {
    // The discard names the version shown when it was asked for, so edits
    // from another device that arrive meanwhile are not deleted.
    const shown = expected.current;
    Alert.alert("Discard this workout?", "Discard this unfinished workout and the values typed on this device?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Discard draft",
        style: "destructive",
        onPress: () => {
          if (sync.put(null, entry.id, shown)) {
            endWorkoutActivity(entry.id);
            inputs.clear();
            onDiscard();
          }
        },
      },
    ]);
  }

  const kind = sessionKindOf(settings, {
    type: "strength",
    routine: settings.routines.find(({ id }) => id === workout.routineId),
  });
  const canFinish = progress.next === undefined;
  const large = useLargeText();
  useWorkoutHeader({ name: workout.name, kind, canFinish, onFinish: finish });
  const selected = selectedSet(workout, chosen);
  // The last Done or Skip, for Undo. Only the latest is kept.
  const [lastMark, setLastMark] = useState<MarkUndo | null>(null);
  const setAction = useSetAction({
    inputs,
    restOverride,
    restStart,
    hold,
    onRestStarted: setRestStart,
    onMarked: setLastMark,
  });
  function act(place: SetPlace, change: Partial<SetEntry>) {
    const saved = setAction(place, change);
    if (saved && (change.done !== undefined || change.skipped !== undefined)) releaseChosen(place);
    return saved;
  }

  /**
   * Puts back the last Done or Skip: the set's mark, and the rest it started
   * while nobody has changed that rest. Typed values stay on this iPhone, and
   * the bar returns to the set.
   */
  function undo() {
    if (!canUndoMark(workout, lastMark)) return false;
    const at = Date.now();
    let undone = false;
    let restMoved = false;
    const saved = inputs.commit({
      keys: [],
      place: `${lastMark.place.exerciseIndex}:${lastMark.place.setIndex}`,
      change: (current) => {
        const next = undoMark(current, lastMark);
        if (!next) return current;
        undone = true;
        restMoved = next.restUntil !== current.restUntil;
        return next;
      },
    });
    if (!saved) return false;
    setLastMark(null);
    if (!undone) return false;
    if (restMoved) {
      // The rest Done started ends early, and its alert with it.
      if (lastMark.restBefore !== null) noteRestReplaced(lastMark.restAfter, at);
      setRestStart(lastMark.restStartBefore);
    }
    setChosen(lastMark.place);
    return true;
  }
  const undoLabel = canUndoMark(workout, lastMark)
    ? undoMarkLabel(
        `${workout.exercises[lastMark.place.exerciseIndex]?.prescription.name ?? ""} set ${lastMark.place.setIndex + 1}`,
        lastMark,
      )
    : undefined;

  return (
    <View className="flex-1 bg-screen">
      {focused ? <StayAwake /> : null}
      <Screen
        testID="screen-workout"
        // At the accessibility text sizes the timer would fill the screen, so it scrolls with the sets.
        stickyHeaderIndices={large ? undefined : [0]}
        className="gap-6 pt-1"
      >
        <View className="gap-2 bg-screen pb-2">
          <SetTrack workout={workout} selected={selected} />
          <SessionTimer
            workout={workout}
            error={inputs.message?.place === "timer" ? inputs.message.text : undefined}
            onRest={setRest}
            restOverride={restOverride}
            restStart={restStart}
            bannerCovers={bannerCovers}
          />
          {quietWorkout && lastSetAt !== null ? (
            <FinishPrompt
              workout={workout}
              time={lastSetTime}
              onFinishEarlier={() => finishAt(lastSetAt, true)}
              onFinishNow={() => finishAt(Date.now())}
              onKeepTraining={() => setClocks(owner).keepTraining(entry.id)}
            />
          ) : null}
          {/* Finish is in the header and the bar, so its error shows here, in view. */}
          {inputs.message?.place === "finish" ? <Notice tone="danger">{inputs.message.text}</Notice> : null}
        </View>

        <ExerciseList
          workout={workout}
          settings={settings}
          kind={kind}
          inputs={inputs}
          history={history}
          hold={hold}
          selected={selected}
          onSelect={setChosen}
          act={act}
        />

        <InputNotices inputs={inputs} />

        <Notice tone="info">
          Warm up for 5 minutes, then do light practice sets. Keep 2–3 reps in reserve.{" "}
          {loadNote(
            workout.exercises.map((exercise) => exercise.prescription),
            settings.units,
          )}{" "}
          Each side has its own reps.
        </Notice>

        <RestControls workout={workout} restOverride={restOverride} onRest={setRest} onRestLength={setRestLength} />

        <NotesField inputs={inputs} />

        <View className="gap-3">
          <AppText textRole="footnote" tone="muted" className="px-1">
            Mark each set Done or Skipped to finish. Skipped sets do not count towards a weight increase. Results sync
            when the save status says Saved.
          </AppText>
          <Button
            label="Discard draft"
            tone="danger"
            icon="trash"
            fullWidth
            accessibilityHint="Removes the draft. Completed history stays available."
            testID="discard-workout"
            onPress={discard}
          />
        </View>
      </Screen>
      <SetBar
        workout={workout}
        selected={selected}
        act={act}
        undo={undoLabel === undefined ? undefined : { label: undoLabel, onUndo: undo }}
        canFinish={canFinish}
        onFinish={finish}
      />
    </View>
  );
}
