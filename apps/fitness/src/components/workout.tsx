import {
  legacyWorkoutInputKey,
  workoutInputKey,
  workoutRestKey,
} from "../storage-keys";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { FocusEvent, ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Button, Toggle } from "@bent/ui/sdk/button";
import { Checkbox, Field, FieldLabel, Textarea } from "@bent/ui/sdk/field";
import { Input } from "@ui-sdk/react/input";
import {
  displayLoad,
  formatShortDate,
  lastExercise,
  loadNote,
  loadWording,
  progression,
  setResult,
} from "@bent/fitness-contracts/domain";
import type {
  RecordEntry,
  Settings,
  Workout,
} from "@bent/fitness-contracts/domain";
import { useAccount } from "./account-context";
import type { Sync } from "../sync";
import { ExerciseHelp, prescriptionText } from "./exercises";
import { ExerciseHistory } from "./exercise-history";
import {
  applySetChange,
  elapsedSeconds,
  formatDuration,
  movedRestLength,
  parseRestOverride,
  prescribedRestLabel,
  recordedLength,
  remainingRest,
  restChoices,
  startedRest,
  suggestedRest,
  timeOfDay,
} from "@bent/fitness-contracts/timing";
import type { RestStart } from "@bent/fitness-contracts/timing";
import { agentMovedFocus, plainName, useAgentCheck } from "./agent-hooks";
import { fits, Hidden, SelectField } from "./fields";
import { fieldKey, setKeys, useWorkoutInputs } from "./workout-inputs";
import type { NumberField, WorkoutInputs } from "./workout-inputs";
import { ConfirmButton } from "./confirm";
import { FinishPrompt, useFinishPrompt, useSetClock } from "./finish-prompt";
import { finishedWorkout, lateFinish } from "@bent/fitness-contracts/finish";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { editStatus, seenTarget } from "./record-edit";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  canUndoMark,
  chosenAfterMark,
  currentExercise,
  exerciseState,
  markChange,
  markUndo,
  samePlace,
  selectedSet,
  setState,
  undoMark,
  undoMarkLabel,
} from "@bent/fitness-contracts/workout-session";
import type {
  MarkUndo,
  SetPlace,
} from "@bent/fitness-contracts/workout-session";
import { Icon } from "./icons";
import { TakeoverBar } from "./takeover";
import { Card } from "./ui/card";
import { Page } from "./ui/page";
import { ProgressBar } from "./ui/progress-bar";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { useMotionAllowed } from "./ui/motion";
import { elapsedClass, finishButtonClass } from "./workout-bar-classes";

type SetEntry = Workout["exercises"][number]["sets"][number];
const restNoticeSeconds = 10 * 60;

export function WorkoutEditor({
  entry,
  settings,
  sync,
  onFinish,
  onDiscard,
  back,
}: {
  entry: RecordEntry & { data: Workout };
  settings: Settings;
  sync: Sync;
  onFinish: () => void;
  onDiscard: () => void;
  /** The link back to the week, above the title. */
  back?: ReactNode;
}) {
  const workout = entry.data;
  // The revision of the draft this render shows.
  const draftRevision = entry.revision;
  const { owner, setInputPending } = useAccount();
  const inputs = useWorkoutInputs({
    workout,
    units: settings.units,
    storageKey: workoutInputKey(owner, entry.id),
    legacyStorageKey: legacyWorkoutInputKey(owner, entry.id),
    save: (next) => sync.put(next, entry.id),
  });
  const typedHere = inputs.typedOnDevice();
  useEffect(() => {
    setInputPending(inputs.pending);
  }, [inputs.pending, setInputPending]);
  useEffect(() => () => setInputPending(false), [setInputPending]);
  // Only the elapsed time and the rest timer redraw as the clock ticks.
  const [clock] = useState(createWorkoutClock);
  const sets = workout.exercises.flatMap((exercise) =>
    exercise.sets.map((set, index) => ({
      set,
      index,
      name: exercise.prescription.name,
    })),
  );
  const nextSet = sets.find((item) => !item.set.done && !item.set.skipped);
  const completed = sets.filter((item) => item.set.done).length;
  const skipped = sets.filter((item) => item.set.skipped).length;
  const restStorageKey = workoutRestKey(owner, entry.id);
  const [restOverride, setRestOverride] = useState<number | null>(() => {
    try {
      return parseRestOverride(window.localStorage.getItem(restStorageKey));
    } catch {
      return null;
    }
  });
  useEffect(() => {
    const read = () => {
      try {
        setRestOverride(
          parseRestOverride(window.localStorage.getItem(restStorageKey)),
        );
      } catch {
        setRestOverride(null);
      }
    };
    read();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === restStorageKey) read();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [restStorageKey]);
  const prescribedRest = suggestedRest(workout);
  const restDuration = restOverride ?? prescribedRest;
  const restOptions = restChoices(workout, restOverride);
  function clearRestOverride() {
    setRestOverride(null);
    try {
      window.localStorage.removeItem(restStorageKey);
    } catch {
      // Ignore unavailable device storage.
    }
  }
  // The rest as this page started it, for its full length in "of 2:00"
  // and the bar. A rest started elsewhere, or before the page opened, has
  // no known length.
  const [restStart, setRestStart] = useState<RestStart | null>(null);
  const restLength = recordedLength(restStart, workout.restUntil);
  /**
   * Sets the rest's deadline, as pressed at `at`. `seconds` is the rest's
   * full length when it differs from the time to the deadline, as after
   * − 15 s or + 15 s, or null when the length isn't known.
   */
  function setRest(
    restUntil: number | null,
    source?: string,
    at = Date.now(),
    seconds?: number | null,
  ) {
    clock.set(at);
    const saved = inputs.commit({
      keys: [],
      change: (current) => ({ ...current, restUntil }),
      place: "timer",
    });
    // A person sees why on the page; an agent's press fails.
    if (!saved && source === "agent")
      throw new Error(`The rest timer didn't change. ${inputs.failure()}`);
    if (saved && restUntil !== null)
      setRestStart(
        seconds === null
          ? null
          : {
              deadline: restUntil,
              seconds: seconds ?? Math.round((restUntil - at) / 1000),
            },
      );
  }
  function setRestLength(seconds: number) {
    setRestOverride(seconds);
    try {
      window.localStorage.setItem(restStorageKey, String(seconds));
    } catch {
      // Keep the override for this session when device storage is unavailable.
    }
  }
  const history = useMemo(
    () => sync.records.filter((record) => record.id !== entry.id),
    [sync.records, entry.id],
  );
  const handled = completed + skipped;
  const routine = settings.routines.find(({ id }) => id === workout.routineId);
  const kind = sessionKindOf(settings, { type: "strength", routine });
  /** Finishing `at` the last set's time also skips the sets left, as its prompt says. */
  const finish = (source?: string, at?: number) => {
    const change = (current: Workout) =>
      finishedWorkout(current, at ?? Date.now(), {
        skipLeft: at !== undefined,
      });
    if (inputs.commit({ change })) onFinish();
    // A person sees why next to the fields; an agent's press fails.
    else if (source === "agent")
      throw new Error(`The workout didn't finish. ${inputs.failure()}`);
  };
  const { clock: setClock, keepTraining } = useSetClock(owner, entry);
  const quietWorkout = useFinishPrompt(workout, setClock);
  // The last set's time that Finish asked about, until another set changes it.
  const [asked, setAsked] = useState<number | null>(null);
  const asking = asked !== null && asked === setClock.setAt;
  const lastSetTime =
    setClock.setAt === null ? "" : timeOfDay(setClock.setAt, settings.timezone);
  /** Finish asks when the workout ended if the last set was a while ago. */
  const pressFinish = (source?: string) => {
    const late = lateFinish(workout, setClock, Date.now());
    if (late === null || source === "agent") finish(source);
    else setAsked(late);
  };
  // The set Done and Skip act on: one chosen by a click, else the next to handle.
  const [chosen, setChosen] = useState<SetPlace | null>(null);
  const selected = selectedSet(workout, chosen);
  const names = setNames(workout);
  const [announcement, setAnnouncement] = useState("");
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const action = refocus.current;
    if (action === null) return;
    refocus.current = null;
    (
      document.querySelector<HTMLElement>(
        `[data-slot=set-bar] [data-action=${action}]`,
      ) ??
      document.querySelector<HTMLElement>(
        "[data-slot=workout-bar] [data-finish-workout]",
      )
    )?.focus();
  });
  // The last Done or Skip, for Undo. Only the latest is kept.
  const [lastMark, setLastMark] = useState<MarkUndo | null>(null);
  /**
   * Saves a set action (Controlled, Done or Skip). A person's action saves
   * the set's typed values too; an agent's leaves them on the device for
   * the person. Marking a set Done starts its exercise's rest. Once a
   * person marks or clears the chosen set, Done and Skip move on to the next
   * set to handle. An agent's mark keeps its set selected, so the agent
   * sees the mark it made and chooses the next set by its number.
   */
  function act(place: SetPlace, change: Partial<SetEntry>, source?: string) {
    const { exerciseIndex: ei, setIndex: si } = place;
    const agent = source === "agent";
    const at = Date.now();
    let started: RestStart | null = null;
    let marked: MarkUndo | null = null;
    const saved = inputs.commit({
      keys: agent ? [] : setKeys(ei, si),
      dropInvalid: !agent && change.skipped === true,
      place: `${ei}:${si}`,
      change: (current) => {
        const next = applySetChange(current, ei, si, change, {
          startRest: true,
          now: at,
          restSeconds: restOverride,
        });
        started = startedRest(current.restUntil, next.restUntil, at);
        marked = markUndo(current, next, place, restStart);
        return next;
      },
    });
    if (!saved) {
      if (agent)
        throw new Error(
          `${names[ei]} set ${si + 1} didn't save. ${inputs.failure()}`,
        );
      return;
    }
    // The countdown reads from the press, as the rest's length does.
    if (started) {
      clock.set(at);
      setRestStart(started);
    }
    if (change.done === undefined && change.skipped === undefined) return;
    if (marked) setLastMark(marked);
    const nextChosen = agent ? place : chosenAfterMark(chosen, place);
    setChosen(nextChosen);
    // Done and Skip belong to their set, so the pressed one is replaced:
    // focus moves to its successor, or to Finish once every set is handled.
    const pressed = document.activeElement;
    if (
      !agent &&
      pressed instanceof HTMLElement &&
      pressed.closest("[data-slot=set-bar]")
    )
      refocus.current = pressed.dataset.action ?? "done";
    const after = applySetChange(workout, ei, si, change, {
      startRest: false,
      now: at,
    });
    const next = selectedSet(after, nextChosen);
    setAnnouncement(
      markAnnouncement(
        `${names[ei]} set ${si + 1}`,
        { done: Boolean(change.done), skipped: Boolean(change.skipped) },
        next && {
          name: names[next.exerciseIndex] ?? "",
          index: next.setIndex,
        },
        next !== undefined && samePlace(next, place),
      ),
    );
  }
  /**
   * Puts back the last Done or Skip: the set's mark, and the rest it
   * started while nobody has changed that rest. Typed values stay on the
   * device, and Done and Skip return to the set.
   */
  function undo(source?: string) {
    if (!canUndoMark(workout, lastMark)) return;
    const { place } = lastMark;
    const at = Date.now();
    let undone = false;
    let restMoved = false;
    const saved = inputs.commit({
      keys: [],
      place: `${place.exerciseIndex}:${place.setIndex}`,
      change: (current) => {
        const next = undoMark(current, lastMark);
        if (!next) return current;
        undone = true;
        restMoved = next.restUntil !== current.restUntil;
        return next;
      },
    });
    const name = `${names[place.exerciseIndex]} set ${place.setIndex + 1}`;
    if (!saved || !undone) {
      if (!saved && source === "agent")
        throw new Error(`${name} didn't change. ${inputs.failure()}`);
      if (saved) setLastMark(null);
      return;
    }
    setLastMark(null);
    if (restMoved) {
      clock.set(at);
      setRestStart(lastMark.restStartBefore);
    }
    setChosen(place);
    // Undo leaves the bar, so focus goes to the set's Done.
    const pressed = document.activeElement;
    if (
      pressed instanceof HTMLElement &&
      pressed.closest("[data-slot=set-bar]")
    )
      refocus.current = "done";
    setAnnouncement(markAnnouncement(name, lastMark.before, undefined, true));
  }
  const shift = (seconds: number, source?: string) => {
    if (workout.restUntil === null) return;
    const at = Date.now();
    const deadline = Math.max(at, workout.restUntil + seconds * 1000);
    // A recorded length moves with the rest; an unrecorded rest stays unrecorded.
    setRest(
      deadline,
      source,
      at,
      movedRestLength(restLength, deadline, seconds, at),
    );
  };
  return (
    <>
      <TakeoverBar>
        <div
          data-slot="workout-bar"
          className="contents"
          data-feedback-private
          data-feedback-redact
        >
          <span className="order-1">{back}</span>
          {/* The title keeps room for a few letters and wraps to its own line
              before it would vanish. Beside the set circles it takes at most
              40% of the bar. */}
          <span className="order-2 flex min-w-0 flex-[1_1_5rem] items-center gap-2.5 lg:max-w-[40%] lg:flex-initial">
            <SessionSwatch kind={kind} size="md" />
            <h1 className="m-0 min-w-0 truncate text-[1.0625rem] leading-tight font-bold tracking-[-0.01em] lg:text-xl">
              {workout.name}
            </h1>
            <span className="hidden flex-none text-sm text-muted-foreground lg:inline">
              {formatShortDate(workout.date)}
            </span>
          </span>
          <span
            aria-hidden="true"
            className="order-5 h-0 basis-full lg:hidden"
          />
          <span
            data-slot="set-count"
            role="img"
            aria-label={`${handled} of ${sets.length} sets handled`}
            // Two rows at most, so a long workout keeps the bar's height.
            className="order-6 flex max-h-8 min-w-0 flex-1 flex-wrap items-center gap-1 overflow-hidden lg:order-3 lg:justify-center"
          >
            {workout.exercises.flatMap((exercise, ei) =>
              exercise.sets.map((set, si) => (
                <StatusCircle
                  key={`${ei}:${si}`}
                  size={14}
                  hidden
                  state={setState(
                    set,
                    samePlace(selected, { exerciseIndex: ei, setIndex: si }),
                  )}
                />
              )),
            )}
            <span className="sr-only">
              {completed}/{sets.length} sets done
              {skipped > 0 && ` · ${skipped} skipped`}
            </span>
          </span>
          <span
            role="timer"
            aria-label="Workout elapsed time"
            className={elapsedClass}
          >
            <Icon name="clock" size={16} />
            <WorkoutElapsed clock={clock} startedAt={workout.startedAt} />
          </span>
          <Button
            appearance="outline"
            className={finishButtonClass}
            data-finish-workout
            aria-label="Finish workout"
            disabled={nextSet !== undefined}
            onClick={(_event, details) => pressFinish(details.source)}
          >
            <span>
              Finish<span className="hidden sm:inline"> workout</span>
            </span>
          </Button>
        </div>
      </TakeoverBar>
      <Page
        className="gap-5 pt-1 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-x-8"
        data-feedback-redact
        data-feedback-private
      >
        <div className="grid min-w-0 content-start gap-4 lg:col-start-1 lg:row-start-1">
          {inputs.message?.place === "finish" && (
            <p
              className="m-0 text-meta font-semibold text-missed-soft-foreground"
              role="alert"
            >
              {inputs.message.text}
            </p>
          )}
          <p className="m-0 max-w-prose text-[0.9375rem] text-secondary-foreground">
            Warm up for 5 minutes, then do light practice sets. Keep 2–3 reps in
            reserve.{" "}
            {loadNote(
              workout.exercises.map((exercise) => exercise.prescription),
              settings.units,
            )}{" "}
            Each side has its own reps.
          </p>
          <InputNotices inputs={inputs} />
          <WorkoutExercises
            workout={workout}
            settings={settings}
            kind={kind}
            inputs={inputs}
            history={history}
            selected={selected}
            onSelect={setChosen}
            act={act}
          />
          <NotesField inputs={inputs} />
          <p className="m-0 text-meta text-muted-foreground">
            Mark each set Done or Skipped to finish. Skipped sets do not count
            towards a weight increase. Results sync when the save status says
            Saved.
          </p>
          <Disclosure
            className="rounded-md border border-dashed border-border-strong px-4 text-secondary-foreground"
            summary="Discard this workout"
          >
            <div className="grid justify-items-start gap-3 pb-4">
              <p className="m-0 text-sm text-muted-foreground">
                This removes the draft. Completed history stays available.
              </p>
              <ConfirmButton
                appearance="outline"
                question={{
                  title: "Discard this workout?",
                  description:
                    "Discard this unfinished workout and the values typed on this device?",
                  confirm: "Discard draft",
                }}
                agentConfirm="Discards this unfinished workout and the values typed on this device"
                // Acts on the draft and typed values the person saw, not ones
                // changed elsewhere, such as values typed in another tab.
                target={`${seenTarget(entry)}:${typedHere}`}
                onConfirm={(source) => {
                  if (
                    inputs.typedOnDevice() !== typedHere ||
                    editStatus(entry, sync.latest(entry.id)) !== "current"
                  ) {
                    if (source === "agent")
                      throw new Error(
                        "The draft changed while the person was deciding, so it wasn't discarded.",
                      );
                    return;
                  }
                  if (sync.put(null, entry.id, draftRevision)) {
                    // Only the values the person saw; a value typed since stays.
                    inputs.clearSeen(typedHere);
                    onDiscard();
                  } else if (source === "agent")
                    throw new Error(
                      "The draft wasn't discarded. The save status at the top of the page shows why.",
                    );
                }}
              >
                Discard draft
              </ConfirmButton>
            </div>
          </Disclosure>
        </div>
        {/* The rest panel, Done and Skip, and Rest controls follow the
            exercises in the page, as they are drawn: in the column beside
            them from 1024px, with the rest panel, Done and Skip docked at
            the bottom of the screen on phones. */}
        <div className="grid min-w-0 content-start gap-4 lg:sticky lg:top-[calc(var(--header)+env(safe-area-inset-top)+1.5rem)] lg:col-start-2 lg:row-start-1">
          <WorkoutDock>
            {(quietWorkout || asking) && setClock.setAt !== null && (
              <FinishPrompt
                workout={workout}
                time={lastSetTime}
                focus={asking}
                onFinishEarlier={(source) =>
                  finish(source, setClock.setAt ?? undefined)
                }
                onFinishNow={finish}
                onKeepTraining={() => {
                  setAsked(null);
                  keepTraining();
                }}
              />
            )}
            <RestPanel
              clock={clock}
              restUntil={workout.restUntil}
              restLength={restLength}
              nextSet={nextSet}
              message={
                inputs.message?.place === "timer" ? inputs.message.text : ""
              }
              onShift={shift}
              onSkip={(source) => setRest(null, source)}
            />
            <SetBar
              workout={workout}
              names={names}
              selected={selected}
              act={act}
              undo={
                canUndoMark(workout, lastMark)
                  ? {
                      label: undoMarkLabel(
                        `${names[lastMark.place.exerciseIndex]} set ${lastMark.place.setIndex + 1}`,
                        lastMark,
                      ),
                      onUndo: undo,
                    }
                  : undefined
              }
            />
            <p className="sr-only" role="status">
              {announcement}
            </p>
          </WorkoutDock>
          <Disclosure
            className="rounded-md border border-border bg-card px-4 [&>button]:text-[0.9375rem]"
            summary="Rest controls"
          >
            <div className="grid gap-3 pb-4">
              <div className="flex flex-wrap items-end gap-2">
                <SelectField
                  label="Rest length"
                  required
                  items={[
                    {
                      value: "prescribed",
                      label: prescribedRestLabel(prescribedRest),
                    },
                    ...restOptions.map((seconds) => ({
                      value: String(seconds),
                      label: formatDuration(seconds),
                    })),
                  ]}
                  value={
                    restOverride === null ? "prescribed" : String(restOverride)
                  }
                  onValueChange={(value) => {
                    if (value === "prescribed") {
                      clearRestOverride();
                      return;
                    }
                    const seconds = Number(value);
                    // Only an offered length; a blank one would make a 0:00 rest.
                    if (value && restOptions.includes(seconds))
                      setRestLength(seconds);
                  }}
                />
                <Button
                  appearance="ghost"
                  className="bg-accent text-accent-foreground"
                  onClick={(_event, details) =>
                    setRest(Date.now() + restDuration * 1000, details.source)
                  }
                >
                  Start new {formatDuration(restDuration)} rest
                </Button>
              </div>
              <p className="m-0 text-sm text-muted-foreground">
                Applies to sets marked Done in this workout on this device. Rest
                starts when you mark a set Done.
              </p>
            </div>
          </Disclosure>
        </div>
      </Page>
    </>
  );
}

/**
 * The time the workout's elapsed time and rest timer show. It reads the
 * device clock every second while either is on screen, and is set to the
 * moment of a press that changes the rest, so the countdown reads from the
 * press. Only the parts that show it redraw when it changes.
 */
function createWorkoutClock() {
  let now = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<() => void>();
  const change = (at: number) => {
    now = at;
    for (const listener of listeners) listener();
  };
  return {
    read: () => now,
    set: change,
    subscribe(listener: () => void) {
      listeners.add(listener);
      timer ??= setInterval(() => change(Date.now()), 1000);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        clearInterval(timer);
        timer = undefined;
      };
    },
  };
}
type WorkoutClock = ReturnType<typeof createWorkoutClock>;

function useWorkoutClock(clock: WorkoutClock) {
  return useSyncExternalStore(clock.subscribe, clock.read, clock.read);
}

/** The workout's elapsed time in the workout bar. */
function WorkoutElapsed({
  clock,
  startedAt,
}: {
  clock: WorkoutClock;
  startedAt: string;
}) {
  const now = useWorkoutClock(clock);
  return (
    <strong className="font-medium">
      {formatDuration(elapsedSeconds(startedAt, now))}
    </strong>
  );
}

/**
 * The rest timer. While it runs it is the screen's one ink surface, with
 * the time left in volt at 88 px (64 px on phones); its last 3 seconds
 * beat. At 0:00 it turns `done-soft` and says Rest done. With reduced
 * motion the change is instant and nothing beats.
 */
function RestPanel({
  clock,
  restUntil,
  restLength,
  nextSet,
  message,
  onShift,
  onSkip,
}: {
  clock: WorkoutClock;
  /** The running rest's deadline, from the workout. */
  restUntil: number | null;
  /** The running rest's full length, when this page saw it start. */
  restLength: number | null;
  nextSet: { name: string; index: number } | undefined;
  message: string;
  onShift: (seconds: number, source?: string) => void;
  onSkip: (source?: string) => void;
}) {
  const now = useWorkoutClock(clock);
  const rest = remainingRest(restUntil, now);
  // The rest that ended while the page was open; it vibrates the phone once.
  const runningDeadline = useRef<number | null>(null);
  const [endedDeadline, setEndedDeadline] = useState<number | null>(null);
  useEffect(() => {
    if (rest > 0) runningDeadline.current = restUntil;
    else if (restUntil !== null && runningDeadline.current === restUntil) {
      runningDeadline.current = null;
      setEndedDeadline(restUntil);
      navigator.vibrate?.([200, 100, 200]);
    }
  }, [rest, restUntil]);
  const restDone =
    endedDeadline !== null &&
    endedDeadline === restUntil &&
    now - endedDeadline < restNoticeSeconds * 1000;
  const running = rest > 0;
  const state = running ? "running" : restDone ? "rest-finished" : "idle";
  const controlClass =
    "min-h-10 flex-1 rounded-md border border-ink-foreground/15 bg-transparent px-2 text-sm font-semibold text-ink-foreground transition-colors hover:bg-ink-foreground/10";
  return (
    <div
      data-slot="workout-timing"
      data-state={state}
      className="grid gap-3 rounded-xl border border-border bg-card p-3 text-card-foreground transition-colors duration-400 ease-out data-[state=rest-finished]:border-done-border data-[state=rest-finished]:bg-done-soft data-[state=rest-finished]:text-foreground data-[state=running]:border-ink-border data-[state=running]:bg-ink data-[state=running]:text-ink-foreground max-lg:grid-cols-[auto_minmax(0,1fr)] max-lg:items-center max-lg:gap-x-4 max-lg:shadow-lift lg:p-5 [&_:focus-visible]:outline-current"
    >
      <p className="m-0 flex items-center gap-1.5 text-meta font-medium text-muted-foreground in-data-[state=rest-finished]:text-done-soft-foreground in-data-[state=running]:text-ink-muted max-lg:hidden">
        <Icon
          name="timer"
          size={16}
          className="in-data-[state=running]:text-volt"
        />
        {running
          ? restLength !== null && `of ${formatDuration(restLength)}`
          : "Rest"}
      </p>
      <div
        role="timer"
        aria-label="Rest timer"
        className="flex min-h-12 items-center gap-3 max-lg:col-start-1 max-lg:row-start-1 lg:min-h-22"
      >
        {restDone && <RestDoneMark />}
        <strong
          className={cn(
            "inline-block origin-left font-mono leading-none font-semibold tracking-[-0.04em] tabular-nums",
            running
              ? "text-[2.75rem] text-volt lg:text-[5.5rem]"
              : "text-2xl text-muted-foreground in-data-[state=rest-finished]:text-done-soft-foreground",
            running && rest <= 3 && "motion-safe:animate-beat",
          )}
        >
          {running
            ? formatDuration(rest)
            : restDone
              ? "Rest done"
              : "Not running"}
        </strong>
      </div>
      {running && (
        <>
          {/* A rest this page didn't see start has no known length, so no bar. */}
          {restLength !== null && (
            <ProgressBar
              value={restLength > 0 ? 1 - rest / restLength : 1}
              className="h-1.5 bg-ink-foreground/15 max-lg:col-span-full"
            />
          )}
          <div className="flex gap-2 max-lg:col-start-2 max-lg:row-start-1">
            <Button
              className={controlClass}
              aria-label="Shorten by 15 s"
              onClick={(_event, details) => onShift(-15, details.source)}
            >
              − 15 s
            </Button>
            <Button
              className={controlClass}
              aria-label="Lengthen by 15 s"
              onClick={(_event, details) => onShift(15, details.source)}
            >
              + 15 s
            </Button>
            <Button
              className={controlClass}
              aria-label="Skip rest"
              onClick={(_event, details) => onSkip(details.source)}
            >
              <Icon name="skip" size={16} className="mx-auto" />
            </Button>
          </div>
        </>
      )}
      {/* Visually hidden while empty rather than removed, so screen readers
          read the text it gets when a rest ends. */}
      <p
        data-slot="rest-announcement"
        className="m-0 text-sm font-semibold empty:sr-only max-lg:col-span-full"
        role="status"
      >
        {restDone
          ? `Rest done.${nextSet ? ` Next: ${nextSet.name}, set ${nextSet.index + 1}.` : " Every set is handled."}`
          : ""}
      </p>
      {message && (
        <p className="m-0 font-semibold max-lg:col-span-full" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}

/**
 * The rest timer with Done and Skip under it. On phones it is pinned to the
 * bottom of the screen. The page keeps room for its current height, so
 * nothing at the end of the workout sits under it, and focus scrolls
 * controls clear of it.
 */
function WorkoutDock({ children }: { children: ReactNode }) {
  const dock = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = dock.current;
    if (!node) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty("--rest-dock", `${node.offsetHeight}px`),
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--rest-dock");
    };
  }, []);
  return (
    <div
      ref={dock}
      data-slot="workout-dock"
      // On phones the finish question takes the idle rest panel's place.
      className="grid min-w-0 gap-2 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:z-20 lg:gap-4 max-lg:has-data-[slot=finish-prompt]:[&>[data-state=idle]]:hidden"
    >
      {children}
    </div>
  );
}

/** The Done circle that pops in when a rest ends. */
function RestDoneMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      focusable="false"
      className="size-8 flex-none overflow-visible text-done"
    >
      <circle cx="8" cy="8" r="6.25" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="3"
        fill="currentColor"
        stroke="none"
        className="origin-center [transform-box:fill-box] motion-safe:animate-pop motion-reduce:animate-fade-in"
      />
    </svg>
  );
}

/**
 * A set's status circle. When the set is marked done here, the circle
 * draws closed, its dot pops and the row flashes `done-soft`; with reduced
 * motion the dot fades in.
 */
function SetMark({
  state,
  number,
}: {
  state: "done" | "skipped" | "inProgress" | "planned";
  number: number;
}) {
  const done = state === "done";
  const motion = useMotionAllowed();
  const previous = useRef(done);
  const [justDone, setJustDone] = useState(false);
  // The draw, pop and flash play once when a set is marked done, and not at
  // all with reduced motion.
  useEffect(() => {
    const was = previous.current;
    previous.current = done;
    if (!done) {
      // Undone while it played: drop the mark at once.
      setJustDone(false);
      return;
    }
    if (was || !motion) return;
    setJustDone(true);
    const timer = setTimeout(() => setJustDone(false), 700);
    return () => clearTimeout(timer);
  }, [done, motion]);
  return (
    <span className="flex flex-none items-center gap-2 text-meta font-semibold text-muted-foreground tabular-nums">
      {done && justDone ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] motion-safe:animate-flash"
          />
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
            focusable="false"
            className="size-5 flex-none overflow-visible text-done"
          >
            <circle
              cx="8"
              cy="8"
              r="6.25"
              strokeWidth="1.5"
              strokeDasharray="40"
              transform="rotate(-90 8 8)"
              className="motion-safe:animate-draw"
            />
            <circle
              cx="8"
              cy="8"
              r="3"
              fill="currentColor"
              stroke="none"
              className="origin-center [transform-box:fill-box] motion-safe:animate-pop motion-reduce:animate-fade-in"
            />
          </svg>
        </>
      ) : (
        <StatusCircle state={state} size={20} hidden />
      )}
      {number}
    </span>
  );
}

/** A notice about typed values, on a tinted volt surface. */
const noticeClass =
  "m-0 rounded-md border border-accent-border bg-accent px-3.5 py-3 text-sm text-accent-foreground";

export function InputNotices({ inputs }: { inputs: WorkoutInputs }) {
  return (
    <>
      {/* Always shown, so saving a field never moves the controls below. */}
      <p className="m-0 text-meta text-muted-foreground">
        Typed values stay on this device until you leave the set, press Done or
        Skip, or leave this page. Then they save to your account.
      </p>
      {inputs.held.some((key) => !inputs.unconfirmed.includes(key)) && (
        <p className={noticeClass} role="alert">
          A highlighted value changed on another device. Your typed value is
          still here. Leave the field to save it, or retype the saved value.
        </p>
      )}
      {inputs.unconfirmed.length > 0 && (
        <p className={noticeClass} role="alert">
          A weight typed on this device is waiting for you to check it. Confirm
          it is in {inputs.units}, then leave the set to save it.
        </p>
      )}
      <StorageNotice message={inputs.storageError} />
    </>
  );
}

function StorageNotice({ message }: { message: string }) {
  const [previous, setPrevious] = useState(message);
  useEffect(() => {
    if (message) setPrevious(message);
  }, [message]);
  // Keep the warning's space after recovery so a blur-triggered save cannot
  // move a set button between pointer down and click.
  const text = message || previous;
  return text ? (
    <p
      role={message ? "alert" : undefined}
      aria-hidden={!message}
      className={cn(noticeClass, !message && "invisible")}
    >
      {text}
    </p>
  ) : null;
}

function SetNumber({
  inputs,
  field,
  place,
  label,
  load,
  invalid,
  inputMode,
  max,
  step,
  boxed = true,
  dense = false,
  onEdit,
}: {
  inputs: WorkoutInputs;
  field: string;
  place: string;
  label: string;
  /** Weights show two decimal places at most. */
  load: boolean;
  invalid: boolean;
  inputMode: "decimal" | "numeric";
  max: number;
  step: string;
  /** Draws the field's box; an unselected set's fields show only their values. */
  boxed?: boolean;
  /**
   * One of four fields in a row: on phones its text is 16px with less
   * padding and no steppers, so a weight such as 12.25 shows in full.
   */
  dense?: boolean;
  /**
   * A person pressed the field or typed in it. Moving focus through it
   * isn't an edit. A press selects before the last set's blur can show a
   * message and move the field.
   */
  onEdit?: () => void;
}) {
  const limits = `${label} takes a number from 0 to ${max}${step === "1" ? " in whole numbers" : load ? " with up to two decimal places" : ""}, written like ${step === "1" ? "8" : "12.5"}.`;
  // A value saves as a number, so the agent's text must be how the field
  // will show it, or the step would report the field didn't change.
  const fitsField = (value: unknown): value is string => {
    if (
      typeof value !== "string" ||
      !fits(value, { type: "number", min: 0, max, step, required: true })
    )
      return false;
    const number = Number(value);
    return String(load ? Math.round(number * 100) / 100 : number) === value;
  };
  // An agent never leaves the set, so its value saves straight away.
  const take = (value: unknown) => {
    if (!fitsField(value)) throw new Error(limits);
    if (!inputs.saveNow(field, value, place))
      throw new Error(`${label} didn't save. ${inputs.failure()}`);
  };
  // UI SDK skips a value the field already shows, so those steps are
  // checked here, before the step runs.
  useAgentCheck(label, (action, args) => {
    if (action === "clear") return limits;
    if (action !== "setValue") return undefined;
    if (!fitsField(args[0])) return limits;
    if (args[0] === inputs.typed(field))
      return `${label} already shows ${args[0]}, typed on this device and not saved yet. It saves when the person leaves the set.`;
    return undefined;
  });
  return (
    <Input
      className={cn(
        "min-h-12 w-full min-w-0 rounded-md border px-2.5 py-1.5 text-lg font-semibold text-foreground tabular-nums transition-colors group-data-[state=skipped]/set:text-muted-foreground focus:border-ring focus:bg-card aria-invalid:border-2 aria-invalid:border-missed aria-invalid:bg-missed-soft",
        boxed
          ? "border-input bg-muted group-data-selected/set:bg-card group-data-[state=done]/set:bg-card/75"
          : "border-transparent bg-transparent",
        // The browser's number steppers would take the room the value
        // needs, so they're hidden; the arrow keys still step the value.
        dense &&
          "max-sm:[appearance:textfield] max-sm:px-0.5 max-sm:text-center max-sm:text-base max-sm:[&::-webkit-inner-spin-button]:appearance-none max-sm:[&::-webkit-outer-spin-button]:appearance-none",
      )}
      // A press selects before the last set's blur can show a message and
      // move this field. Touch sends mousedown only for a completed tap, so
      // a scroll that starts here changes nothing.
      onMouseDown={onEdit}
      onClick={onEdit}
      aria-label={label}
      type="number"
      inputMode={inputMode}
      min={0}
      max={max}
      step={step}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${field}-error` : undefined}
      value={inputs.text(field)}
      onValueChange={(next, details) => {
        if (details.source === "agent") take(next);
        else {
          onEdit?.();
          inputs.setText(field, next);
        }
      }}
    />
  );
}

export function NotesField({ inputs }: { inputs: WorkoutInputs }) {
  const limits = "Session notes take text of up to 2,000 characters.";
  // An agent never leaves the field, so its notes save straight away.
  const take = (value: unknown) => {
    if (typeof value !== "string" || value.length > 2000)
      throw new Error(limits);
    if (!inputs.saveNow("notes", value, "notes"))
      throw new Error(`Session notes didn't save. ${inputs.failure()}`);
  };
  // UI SDK skips a value the field already shows, so those steps are
  // checked here, before the step runs.
  useAgentCheck("Session notes", (action, args) => {
    const value = action === "clear" ? "" : args[0];
    if (action !== "clear" && action !== "setValue") return undefined;
    if (typeof value !== "string" || value.length > 2000) return limits;
    if (value === inputs.typed("notes"))
      return `Session notes already show ${value ? "that text" : "nothing"}, typed on this device and not saved yet. They save when the person leaves the field.`;
    return undefined;
  });
  return (
    <Field>
      <FieldLabel>Session notes</FieldLabel>
      <Textarea
        value={inputs.text("notes")}
        maxLength={2000}
        aria-invalid={inputs.held.includes("notes") || undefined}
        onValueChange={(next, details) => {
          if (details.source === "agent") take(next);
          else inputs.setText("notes", next);
        }}
        onBlur={(event) => {
          // Focus an agent moves isn't the person leaving the field.
          if (!agentMovedFocus(event.relatedTarget))
            inputs.commit({ keys: ["notes"], place: "notes" });
        }}
      />
      {inputs.message?.place === "notes" && (
        <span
          className="text-meta font-semibold text-missed-soft-foreground"
          role="alert"
        >
          {inputs.message.text}
        </span>
      )}
    </Field>
  );
}

const setLabel = "grid min-w-0 gap-1";
const setLabelText =
  "text-[0.6875rem] leading-tight font-semibold text-muted-foreground";
const setError =
  "col-span-full m-0 text-meta font-semibold text-missed-soft-foreground";

/**
 * Each exercise's name in its set controls' names. When two exercises read
 * the same, every exercise gets its place, and numbered names can't match
 * each other, so each control's name is its own.
 */
export function setNames(workout: Workout) {
  const names = workout.exercises.map((exercise) => exercise.prescription.name);
  const numbered = new Set(names.map(plainName)).size < names.length;
  return names.map((name, index) =>
    numbered ? `${index + 1}. ${name}` : name,
  );
}

type Prescription = Workout["exercises"][number]["prescription"];

/** A set's number field: its heading, its accessible name and its limits. */
type SetField = {
  field: NumberField;
  heading: string;
  label: (set: string) => string;
  inputMode: "decimal" | "numeric";
  max: number;
  step: string;
};

/** Load, reps or seconds, the right side's and reps left, as recorded. */
function setFields(p: Prescription, units: Settings["units"]): SetField[] {
  const load = loadWording(p, units);
  const seconds = p.mode === "seconds";
  const amount = seconds ? "seconds" : "reps";
  const count = {
    inputMode: seconds ? "decimal" : "numeric",
    max: 600,
    step: seconds ? "any" : "1",
  } as const;
  const fields: SetField[] = [];
  if (load.weighed)
    fields.push({
      field: "loadKg",
      heading: load.heading,
      label: (set) => `${set} weight, ${load.unit}`,
      inputMode: "decimal",
      max: Math.floor(displayLoad(1000, units)),
      step: "any",
    });
  fields.push({
    field: "value",
    heading: seconds
      ? p.side
        ? "Left seconds"
        : "Seconds"
      : p.side
        ? "Left reps"
        : "Reps",
    label: (set) => `${set} ${amount}`,
    ...count,
  });
  if (p.side)
    fields.push({
      field: "right",
      heading: seconds ? "Right seconds" : "Right reps",
      label: (set) => `${set} right ${amount}`,
      ...count,
    });
  if (p.mode === "reps")
    fields.push({
      field: "rir",
      heading: "Reps left",
      // Read as "Reps left, …" like its heading, and apart from the set's
      // reps field, whose name this would otherwise hold.
      label: (set) => `Reps left, ${set}`,
      inputMode: "numeric",
      max: 10,
      step: "1",
    });
  return fields;
}

/**
 * Whether a set's fields fill a row of four, such as a weight, both sides'
 * reps and reps left. Such a row narrows its fields' text below 640px and,
 * on a screen narrower than 360px, shows them two to a row, each under its
 * own heading, so a weight such as 12.25 shows in full. The workout screen
 * and History's set editor share this layout, as the iPhone app does.
 */
function pairsFields(fields: SetField[]) {
  return fields.length > 3;
}

function SetInput({
  inputs,
  place: { exerciseIndex: ei, setIndex: si },
  set,
  spec,
  boxed,
  dense,
  onEdit,
}: {
  inputs: WorkoutInputs;
  place: SetPlace;
  /** The set's name, as "Goblet squat set 1". */
  set: string;
  spec: SetField;
  boxed?: boolean;
  dense?: boolean;
  onEdit?: () => void;
}) {
  const key = fieldKey(ei, si, spec.field);
  return (
    <SetNumber
      inputs={inputs}
      field={key}
      place={`${ei}:${si}`}
      label={spec.label(set)}
      load={spec.field === "loadKg"}
      invalid={
        Boolean(inputs.errors[key]) ||
        inputs.held.includes(key) ||
        inputs.unconfirmed.includes(key)
      }
      inputMode={spec.inputMode}
      max={spec.max}
      step={spec.step}
      boxed={boxed}
      dense={dense}
      onEdit={onEdit}
    />
  );
}

/** Saves a set's typed values once focus leaves the set. */
function leaveSet(inputs: WorkoutInputs, ei: number, si: number) {
  return (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (
      (next instanceof Node && event.currentTarget.contains(next)) ||
      // Focus an agent moves isn't the person leaving the set.
      agentMovedFocus(next)
    )
      return;
    inputs.commit({ keys: setKeys(ei, si), place: `${ei}:${si}` });
  };
}

/** A set's errors and notices about its typed values. */
function SetMessages({
  inputs,
  ei,
  si,
  units,
}: {
  inputs: WorkoutInputs;
  ei: number;
  si: number;
  units: Settings["units"];
}) {
  const keys = setKeys(ei, si);
  return (
    <>
      {keys.flatMap((key) =>
        inputs.errors[key]
          ? [
              <p
                className={setError}
                id={`${key}-error`}
                key={key}
                role="alert"
              >
                {inputs.errors[key]}
              </p>,
            ]
          : [],
      )}
      {keys.some((key) => inputs.unconfirmed.includes(key)) ? (
        <p className={setError}>
          Check this weight is in {units}, then leave the set to save it.
        </p>
      ) : (
        inputs.held.some((key) => keys.includes(key)) && (
          <p className={setError}>
            Saved on another device since you typed here.
          </p>
        )
      )}
      {inputs.message?.place === `${ei}:${si}` && (
        <p className={setError} role="alert">
          {inputs.message.text}
        </p>
      )}
    </>
  );
}

/**
 * The sets of a finished workout being corrected: every exercise open, and
 * each set with its fields, Controlled, Done and Skip.
 */
export function ExerciseList({
  workout,
  settings,
  inputs,
}: {
  workout: Workout;
  settings: Settings;
  inputs: WorkoutInputs;
}) {
  const exerciseNames = setNames(workout);
  return workout.exercises.map((exercise, ei) => {
    const p = exercise.prescription;
    /**
     * Saves a change to a set. A person's change saves the set's typed values
     * too. An agent's change leaves them on the device for the person.
     */
    function act(si: number, change: Partial<SetEntry>, source?: string) {
      const agent = source === "agent";
      const saved = inputs.commit({
        keys: agent ? [] : setKeys(ei, si),
        dropInvalid: !agent && change.skipped === true,
        place: `${ei}:${si}`,
        change: (current) =>
          applySetChange(current, ei, si, change, {
            startRest: false,
            now: Date.now(),
          }),
      });
      if (agent && !saved)
        throw new Error(
          `${p.name} set ${si + 1} didn't save. ${inputs.failure()}`,
        );
    }
    const fields = setFields(p, settings.units);
    const paired = pairsFields(fields);
    return (
      <Card
        as="article"
        data-slot="exercise"
        className="relative gap-3"
        key={ei}
      >
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <StatusCircle state={exerciseState(exercise, false)} size={20} />
          <div className="grid gap-0.5">
            <h3 className="m-0 text-card-title">{p.name}</h3>
            <p className="m-0 text-meta text-muted-foreground tabular-nums">
              {prescriptionText(p)}
            </p>
          </div>
          <ExerciseHelp id={p.id} prescription={p} />
        </div>
        <div data-slot="sets" className="@container grid gap-2">
          {exercise.sets.map((set, si) => {
            const name = `${exerciseNames[ei]} set ${si + 1}`;
            return (
              <div
                data-slot="set"
                data-state={
                  set.done ? "done" : set.skipped ? "skipped" : undefined
                }
                className={cn(
                  "group/set relative isolate grid items-end gap-2 rounded-md border border-border bg-card p-2.5 transition-colors data-[state=done]:border-done-border data-[state=skipped]:border-dashed data-[state=skipped]:bg-muted",
                  // When the sets have 50rem the set is one row; below it the
                  // number and Controlled share a top line above the fields
                  // and actions.
                  "@min-[50rem]:grid-cols-[2.75rem_repeat(4,minmax(0,6.5rem))_minmax(0,1fr)_auto]",
                  // Four fields pair up below 360px, as on the workout screen.
                  paired
                    ? "grid-cols-[repeat(4,minmax(0,1fr))] max-[360px]:grid-cols-2"
                    : "grid-cols-[repeat(3,minmax(0,1fr))]",
                )}
                key={si}
                onBlur={leaveSet(inputs, ei, si)}
              >
                <div className="col-span-full flex items-center gap-2 @min-[50rem]:contents">
                  <span className="contents @min-[50rem]:col-1 @min-[50rem]:row-1 @min-[50rem]:mb-3 @min-[50rem]:flex @min-[50rem]:self-end">
                    <SetMark number={si + 1} state={setState(set, false)} />
                  </span>
                  <Checkbox
                    className="ml-auto items-stretch gap-1.5 text-meta font-semibold text-secondary-foreground @min-[50rem]:col-6 @min-[50rem]:row-1 @min-[50rem]:self-center @min-[50rem]:justify-self-end [&_[role=checkbox]]:relative [&_[role=checkbox]]:self-center [&_[role=checkbox]]:before:absolute [&_[role=checkbox]]:before:-inset-x-1.5 [&_[role=checkbox]]:before:-inset-y-3 [&_[role=checkbox]]:before:content-[''] group-data-[state=done]/set:[&_[role=checkbox]]:data-checked:border-done group-data-[state=done]/set:[&_[role=checkbox]]:data-checked:bg-done group-data-[state=done]/set:[&_[role=checkbox]]:data-checked:text-done-foreground [&>label]:flex [&>label]:cursor-pointer [&>label]:items-center"
                    label={
                      <>
                        Controlled<Hidden>{name}</Hidden>
                      </>
                    }
                    checked={set.controlled}
                    onCheckedChange={(controlled, details) =>
                      act(si, { controlled }, details.source)
                    }
                  />
                </div>
                {fields.map((spec) => (
                  <label className={setLabel} key={spec.field}>
                    <span className={setLabelText}>{spec.heading}</span>
                    <SetInput
                      inputs={inputs}
                      place={{ exerciseIndex: ei, setIndex: si }}
                      set={name}
                      spec={spec}
                      dense={paired}
                    />
                  </label>
                ))}
                <div className="col-span-full flex items-center gap-1.5 @min-[50rem]:col-7 @min-[50rem]:row-1 @min-[50rem]:justify-end">
                  <Toggle
                    appearance={set.done ? "primary" : "outline"}
                    className={cn(
                      "flex-auto transition-transform motion-safe:active:scale-96 @min-[50rem]:flex-none",
                      set.done &&
                        "border-done bg-done text-done-foreground shadow-none hover:border-done-hover hover:bg-done-hover dark:shadow-none",
                    )}
                    aria-label={`${name} ${set.done ? "completed" : "complete"}`}
                    pressed={set.done}
                    onPressedChange={(_pressed, details) =>
                      act(si, markChange(set, "done"), details.source)
                    }
                  >
                    {set.done ? "✓ Done" : "Done"}
                  </Toggle>
                  <Toggle
                    appearance="ghost"
                    className="px-3"
                    aria-label={`${name} ${set.skipped ? "skipped" : "skip"}`}
                    pressed={set.skipped}
                    onPressedChange={(_pressed, details) =>
                      act(si, markChange(set, "skipped"), details.source)
                    }
                  >
                    {set.skipped ? "Skipped" : "Skip"}
                  </Toggle>
                </div>
                <SetMessages
                  inputs={inputs}
                  ei={ei}
                  si={si}
                  units={settings.units}
                />
              </div>
            );
          })}
        </div>
      </Card>
    );
  });
}

/** The colour of a done set's dot, by session. */
const setDot = {
  a: "bg-session-a",
  b: "bg-session-b",
  c: "bg-session-c",
  run: "bg-session-run",
  other: "bg-session-other",
} as const satisfies Record<SessionKind, string>;

/**
 * The workout's exercises. The current exercise, the first with a set to
 * handle, is open: its name at 34 px (24 px on phones), the prescription,
 * How to, its recent sessions and a row per set. Every other exercise is
 * one row with its status circle and a dot per set, done sets in the
 * session's colour; clicking it opens its sets. The selected set, the next to handle unless another is
 * chosen, has its fields boxed, Controlled and the last result for that set.
 */
/** Focus is somewhere in the exercise, its open and close control included. */
function holdsFocus(ei: number) {
  const active = document.activeElement;
  return (
    active instanceof Element &&
    active.closest("[data-slot=exercise]")?.getAttribute("data-exercise") ===
      String(ei)
  );
}

function WorkoutExercises({
  workout,
  settings,
  kind,
  inputs,
  history,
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
  /** The set Done and Skip act on. */
  selected: SetPlace | undefined;
  /** Chooses the set Done and Skip act on. */
  onSelect: (place: SetPlace) => void;
  act: (place: SetPlace, change: Partial<SetEntry>, source?: string) => void;
}) {
  const current = currentExercise(workout);
  const names = setNames(workout);
  const [opened, setOpened] = useState<readonly number[]>([]);
  // An exercise just finished stays open for its last set's Done circle,
  // then closes to its row.
  const [shownCurrent, setShownCurrent] = useState(current);
  const [finishing, setFinishing] = useState<number | null>(null);
  const [closed, setClosed] = useState<number | null>(null);
  if (shownCurrent !== current) {
    setShownCurrent(current);
    setFinishing(shownCurrent >= 0 ? shownCurrent : null);
  }
  // An exercise closing during a click would move the page between the
  // press and the click, so it waits for the press to end.
  const pressing = useRef(false);
  const waiting = useRef(new Set<() => void>());
  useEffect(() => {
    const down = () => {
      pressing.current = true;
    };
    const up = () => {
      pressing.current = false;
    };
    const pending = waiting.current;
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      for (const cancel of pending) cancel();
      pending.clear();
    };
  }, []);
  const afterPress = useCallback((run: () => void) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      window.removeEventListener("pointerup", finished);
      window.removeEventListener("pointercancel", finished);
      clearTimeout(timer);
      waiting.current.delete(cancel);
    };
    const finished = () => {
      window.removeEventListener("pointerup", finished);
      window.removeEventListener("pointercancel", finished);
      // After the click, which follows the release in the same task.
      timer = setTimeout(() => {
        cancel();
        run();
      }, 0);
    };
    waiting.current.add(cancel);
    // A tap has already released when its focus moves, so this waits for
    // its click too.
    if (!pressing.current) return finished();
    window.addEventListener("pointerup", finished);
    window.addEventListener("pointercancel", finished);
  }, []);
  useEffect(() => {
    if (finishing === null) return;
    const timer = setTimeout(
      () =>
        afterPress(() => {
          setClosed(finishing);
          setFinishing((value) => (value === finishing ? null : value));
        }),
      800,
    );
    return () => clearTimeout(timer);
  }, [finishing, afterPress]);
  // Opening or closing an exercise swaps its row for its card, so focus
  // moves to the new control.
  const list = useRef<HTMLDivElement>(null);
  const focusToggle = useRef<number | null>(null);
  useEffect(() => {
    if (focusToggle.current === null) return;
    list.current
      ?.querySelector<HTMLElement>(
        `[data-exercise-toggle="${focusToggle.current}"]`,
      )
      ?.focus();
    focusToggle.current = null;
  });
  // Exercises with a value to check stay open, so a refused save or Finish
  // shows its field.
  const flagged = new Set(
    [
      ...Object.keys(inputs.errors).filter((key) => inputs.errors[key]),
      ...inputs.unconfirmed,
      ...inputs.held,
      ...(inputs.message ? [inputs.message.place] : []),
    ].map((key) => Number(key.split(":")[0])),
  );
  // An exercise holding focus stays open, so a change of selection, such
  // as an agent's, never removes the field a person is typing in. Focus
  // on its open and close control keeps a hold it has but doesn't start
  // one, so the control can still close it.
  const [focused, setFocused] = useState<readonly number[]>([]);
  const leave = (ei: number) =>
    afterPress(() =>
      setFocused((list) =>
        holdsFocus(ei) ? list : list.filter((index) => index !== ei),
      ),
    );
  // A change of selection can remove the focused control without a blur,
  // and the press that made it may leave focus nowhere, so every hold is
  // checked again once the press ends.
  useEffect(() => {
    afterPress(() =>
      setFocused((list) => {
        const held = list.filter((ei) => holdsFocus(ei));
        return held.length === list.length ? list : held;
      }),
    );
  }, [afterPress, selected?.exerciseIndex, selected?.setIndex]);
  // Open for a reason other than a click on its row, so it has no close.
  const kept = (ei: number) =>
    ei === current ||
    ei === finishing ||
    ei === selected?.exerciseIndex ||
    flagged.has(ei);
  const toggle = (ei: number, open: boolean, source?: string) => {
    // Focus an agent moved would end the person's typing in a set, so
    // after an agent's toggle focus follows only from the control it
    // replaced.
    if (
      source !== "agent" ||
      document.activeElement?.closest(`[data-exercise-toggle="${ei}"]`)
    )
      focusToggle.current = ei;
    setOpened((list) =>
      open ? [...list, ei] : list.filter((index) => index !== ei),
    );
    // An agent's close leaves the focus hold, so an exercise the person
    // is in closes when they leave it.
    if (!open && source !== "agent")
      setFocused((list) => list.filter((index) => index !== ei));
  };
  return (
    <div ref={list}>
      <Card className="gap-0 overflow-hidden p-0 sm:p-0">
        {workout.exercises.map((exercise, ei) => {
          const open = kept(ei) || focused.includes(ei) || opened.includes(ei);
          return (
            <section
              key={ei}
              data-slot="exercise"
              data-exercise={ei}
              data-open={open || undefined}
              data-current={ei === current || undefined}
              className="border-t border-border first:border-t-0"
              onFocus={(event) => {
                if (event.target.closest("[data-exercise-toggle]")) return;
                if (!focused.includes(ei)) setFocused((list) => [...list, ei]);
                // A field another exercise held may have left the page with
                // a change of selection, which sends no blur.
                for (const index of focused) if (index !== ei) leave(index);
              }}
              // How to's guide opens from the card, so the card stays open
              // for it and for the focus it returns.
              onClickCapture={(event) => {
                if (
                  event.target instanceof Element &&
                  event.target.closest("[aria-haspopup=dialog]") &&
                  !opened.includes(ei)
                )
                  setOpened((list) => [...list, ei]);
              }}
              onBlur={(event) => {
                const next = event.relatedTarget;
                if (
                  (next instanceof Node &&
                    event.currentTarget.contains(next)) ||
                  agentMovedFocus(next)
                )
                  return;
                leave(ei);
              }}
            >
              {open ? (
                <ExerciseCard
                  workout={workout}
                  exerciseIndex={ei}
                  name={names[ei] ?? exercise.prescription.name}
                  settings={settings}
                  inputs={inputs}
                  history={history}
                  current={ei === current}
                  selected={
                    selected?.exerciseIndex === ei
                      ? selected.setIndex
                      : undefined
                  }
                  onSelect={onSelect}
                  act={act}
                  onClose={
                    kept(ei) ? undefined : (source) => toggle(ei, false, source)
                  }
                />
              ) : (
                <ExerciseRow
                  exercise={exercise}
                  exerciseIndex={ei}
                  kind={kind}
                  fade={ei === closed}
                  onOpen={(source) => toggle(ei, true, source)}
                />
              )}
            </section>
          );
        })}
      </Card>
    </div>
  );
}

/** A closed exercise: its status, name and a dot per set. */
function ExerciseRow({
  exercise,
  exerciseIndex: ei,
  kind,
  fade,
  onOpen,
}: {
  exercise: Workout["exercises"][number];
  exerciseIndex: number;
  kind: SessionKind;
  /** Fades in, as the exercise just finished closes to its row. */
  fade: boolean;
  onOpen: (source?: string) => void;
}) {
  const state = exerciseState(exercise, false);
  const done = exercise.sets.filter((set) => set.done).length;
  const planned = state === "planned";
  return (
    <h3 className={cn("m-0 text-base", fade && "motion-safe:animate-fade-in")}>
      <Button
        data-exercise-toggle={ei}
        aria-expanded={false}
        aria-label={`${exercise.prescription.name}, ${planStateLabel(state).toLowerCase()}, ${done} of ${exercise.sets.length} sets done`}
        onClick={(_event, details) => onOpen(details.source)}
        className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2"
      >
        <StatusCircle state={state} size={20} hidden />
        <span
          className={cn(
            "min-w-0 flex-1",
            planned
              ? "font-medium text-secondary-foreground"
              : "font-semibold text-foreground",
          )}
        >
          {exercise.prescription.name}
        </span>
        <span aria-hidden="true" className="flex flex-none gap-1">
          {exercise.sets.map((set, si) => (
            <span
              key={si}
              data-slot="set-dot"
              className={cn(
                "size-1.5 rounded-full",
                set.done ? setDot[kind] : "bg-border-strong",
              )}
            />
          ))}
        </span>
      </Button>
    </h3>
  );
}

function ExerciseCard({
  workout,
  exerciseIndex: ei,
  name,
  settings,
  inputs,
  history,
  current,
  selected,
  onSelect,
  act,
  onClose,
}: {
  workout: Workout;
  exerciseIndex: number;
  /** The exercise's name in its set controls' names; see `setNames`. */
  name: string;
  settings: Settings;
  inputs: WorkoutInputs;
  history: RecordEntry[];
  current: boolean;
  /** The selected set, when it is in this exercise. */
  selected: number | undefined;
  onSelect: (place: SetPlace) => void;
  act: (place: SetPlace, change: Partial<SetEntry>, source?: string) => void;
  /** Closes an exercise opened by a click; absent for one kept open. */
  onClose?: (source?: string) => void;
}) {
  const exercise = workout.exercises[ei];
  if (!exercise) return null;
  const p = exercise.prescription;
  const previous = lastExercise(history, p.id, settings.exerciseLinks, p);
  const advice = progression(p, previous, settings);
  const fields = setFields(p, settings.units);
  const state = exerciseState(exercise, current);
  const spoken = `${p.name}, ${planStateLabel(state).toLowerCase()}`;
  const title = (
    <span
      className={cn(
        "block",
        current
          ? "text-[1.5rem] leading-[1.15] font-extrabold tracking-[-0.03em] lg:text-[2.125rem]"
          : "text-card-title",
      )}
    >
      {p.name}
    </span>
  );
  const prescription = (
    <span className="mt-0.5 block text-meta font-normal text-muted-foreground tabular-nums">
      {prescriptionText(p)}
    </span>
  );
  const circle = (
    <StatusCircle
      state={state}
      size={current ? 24 : 20}
      hidden
      className={current ? "mt-1 lg:mt-2.5" : "mt-0.5"}
    />
  );
  // One track as wide as the card, so long set headings truncate rather
  // than widen the page past a phone's screen, which would push the docked
  // Done and Skip below it.
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 pt-4">
      <div className="grid gap-2 px-4">
        <div className="flex items-start gap-3">
          {onClose ? (
            <h3 className="m-0 min-w-0 flex-1">
              <Button
                data-exercise-toggle={ei}
                aria-expanded
                aria-label={`${spoken}, ${prescriptionText(p)}`}
                onClick={(_event, details) => onClose(details.source)}
                className="flex w-full items-start gap-3 rounded-md text-left"
              >
                {circle}
                <span className="min-w-0 flex-1">
                  {title}
                  {prescription}
                </span>
              </Button>
            </h3>
          ) : (
            <div className="flex min-w-0 flex-1 items-start gap-3">
              {circle}
              <div className="min-w-0 flex-1">
                <h3 className="m-0" aria-label={spoken}>
                  {title}
                </h3>
                {prescription}
              </div>
            </div>
          )}
          <ExerciseHelp id={p.id} prescription={p} />
        </div>
        {advice && (
          <p className="m-0 text-sm font-semibold text-done-soft-foreground">
            {advice.text}
          </p>
        )}
        <ExerciseHistory
          history={history}
          prescription={p}
          settings={settings}
        />
      </div>
      {/* Below 360px a four-field row pairs its fields, each under its own
          heading, so these headings give way. */}
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center gap-2 px-4 text-[0.6875rem] leading-tight font-semibold tracking-wider text-muted-foreground uppercase",
          pairsFields(fields) && "max-[360px]:hidden max-sm:gap-1.5",
        )}
      >
        <span className="w-12 flex-none">Set</span>
        {fields.map((spec) => (
          <span
            key={spec.field}
            className={cn(
              "min-w-0 flex-1 truncate",
              pairsFields(fields) && "max-sm:text-center",
            )}
          >
            {spec.heading}
          </span>
        ))}
      </div>
      <div data-slot="sets">
        {exercise.sets.map((set, si) => {
          const before = previous?.sets[si];
          return (
            <SetRow
              key={si}
              name={`${name} set ${si + 1}`}
              place={{ exerciseIndex: ei, setIndex: si }}
              set={set}
              fields={fields}
              units={settings.units}
              inputs={inputs}
              selected={selected === si}
              onSelect={onSelect}
              act={act}
              last={
                previous && before
                  ? setResult(before, previous.prescription, settings.units)
                  : undefined
              }
            />
          );
        })}
      </div>
    </div>
  );
}

function SetRow({
  name,
  place,
  set,
  fields,
  units,
  inputs,
  selected,
  onSelect,
  act,
  last,
}: {
  /** The set's name, as "Goblet squat set 1". */
  name: string;
  place: SetPlace;
  set: SetEntry;
  fields: SetField[];
  units: Settings["units"];
  inputs: WorkoutInputs;
  selected: boolean;
  onSelect: (place: SetPlace) => void;
  act: (place: SetPlace, change: Partial<SetEntry>, source?: string) => void;
  /** The last result for this set, as "16 kg × 12 reps". */
  last: string | undefined;
}) {
  const { exerciseIndex: ei, setIndex: si } = place;
  const state = setState(set, selected);
  const select = () => {
    if (!selected) onSelect(place);
  };
  const paired = pairsFields(fields);
  return (
    <div
      data-slot="set"
      data-state={set.done ? "done" : set.skipped ? "skipped" : undefined}
      data-selected={selected || undefined}
      className="group/set relative isolate grid gap-2.5 border-t border-border px-4 py-3 transition-colors data-selected:bg-muted"
      onBlur={leaveSet(inputs, ei, si)}
    >
      <div
        className={cn("flex items-center gap-2", paired && "max-sm:gap-1.5")}
      >
        <Button
          aria-pressed={selected}
          aria-label={`${name}, ${planStateLabel(state).toLowerCase()}`}
          // A press selects before the last set's blur can show a message
          // and move this button. Touch sends mousedown only for a completed
          // tap. A click covers keys and agents.
          onMouseDown={select}
          onClick={select}
          className="flex min-h-11 w-12 flex-none items-center rounded-md"
        >
          <SetMark state={state} number={si + 1} />
        </Button>
        {/* Below 360px a four-field row shows its fields two to a row, each
            under its own heading, as the iPhone app does on a narrow
            screen, so a weight such as 12.25 shows in full. */}
        <div
          className={cn(
            "contents",
            paired &&
              "max-[360px]:grid max-[360px]:min-w-0 max-[360px]:flex-1 max-[360px]:grid-cols-2 max-[360px]:gap-x-1.5 max-[360px]:gap-y-2",
          )}
        >
          {fields.map((spec) => (
            <div key={spec.field} className="min-w-0 flex-1">
              {paired && (
                <span
                  aria-hidden="true"
                  className={cn(
                    setLabelText,
                    "mb-1 hidden truncate text-center max-[360px]:block",
                  )}
                >
                  {spec.heading}
                </span>
              )}
              <SetInput
                inputs={inputs}
                place={place}
                set={name}
                spec={spec}
                boxed={selected}
                dense={paired}
                onEdit={select}
              />
            </div>
          ))}
        </div>
      </div>
      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <Checkbox
            className="items-stretch gap-1.5 text-meta font-semibold text-secondary-foreground [&_[role=checkbox]]:relative [&_[role=checkbox]]:self-center [&_[role=checkbox]]:before:absolute [&_[role=checkbox]]:before:-inset-x-1.5 [&_[role=checkbox]]:before:-inset-y-3 [&_[role=checkbox]]:before:content-[''] [&>label]:flex [&>label]:min-h-9 [&>label]:cursor-pointer [&>label]:items-center"
            label={
              <>
                Controlled<Hidden>{name}</Hidden>
              </>
            }
            checked={set.controlled}
            onCheckedChange={(controlled, details) =>
              act(place, { controlled }, details.source)
            }
          />
          {last && (
            <p
              data-slot="last-result"
              className="m-0 flex items-center gap-1 font-mono text-meta text-muted-foreground tabular-nums"
            >
              <Icon name="history" size={14} />
              <span className="sr-only">Last time: </span>
              {last}
            </p>
          )}
        </div>
      )}
      <SetMessages inputs={inputs} ei={ei} si={si} units={units} />
    </div>
  );
}

/**
 * Done and Skip for the selected set, the next to handle unless another is
 * chosen. On a set already marked, its button shows the mark and a second
 * press clears it. After a Done or Skip, Undo puts it back.
 */
function SetBar({
  workout,
  names,
  selected,
  act,
  undo,
}: {
  workout: Workout;
  names: string[];
  selected: SetPlace | undefined;
  act: (place: SetPlace, change: Partial<SetEntry>, source?: string) => void;
  /** Undo for the last Done or Skip, while it still applies. */
  undo?: { label: string; onUndo: (source?: string) => void };
}) {
  const set = selected
    ? workout.exercises[selected.exerciseIndex]?.sets[selected.setIndex]
    : undefined;
  const undoButton = undo && (
    <Button
      data-action="undo"
      appearance="outline"
      className="min-h-14 rounded-lg border-border px-4 max-lg:shadow-lift"
      aria-label={undo.label}
      onClick={(_event, details) => undo.onUndo(details.source)}
    >
      <Icon name="undo" size={18} />
      Undo
    </Button>
  );
  if (!selected || !set)
    return (
      undoButton && (
        <div data-slot="set-bar" className="flex justify-end gap-2">
          {undoButton}
        </div>
      )
    );
  const name = `${names[selected.exerciseIndex]} set ${selected.setIndex + 1}`;
  return (
    <div data-slot="set-bar" className="flex gap-2">
      <Toggle
        key={`done:${selected.exerciseIndex}:${selected.setIndex}`}
        data-action="done"
        appearance="primary"
        className={cn(
          "min-h-14 flex-1 rounded-lg text-lg font-bold transition-transform motion-safe:active:scale-96 max-lg:shadow-lift",
          set.done &&
            "border-done bg-done text-done-foreground hover:border-done-hover hover:bg-done-hover dark:shadow-none",
        )}
        aria-label={`${name} ${set.done ? "completed" : "complete"}`}
        pressed={set.done}
        onPressedChange={(_pressed, details) =>
          act(selected, markChange(set, "done"), details.source)
        }
      >
        {set.done && <Icon name="check" size={18} />}
        Done
      </Toggle>
      <Toggle
        key={`skip:${selected.exerciseIndex}:${selected.setIndex}`}
        data-action="skip"
        appearance="outline"
        className={cn(
          "min-h-14 rounded-lg px-5 max-lg:shadow-lift",
          set.skipped ? "bg-muted" : "border-border",
        )}
        aria-label={`${name} ${set.skipped ? "skipped" : "skip"}`}
        pressed={set.skipped}
        onPressedChange={(_pressed, details) =>
          act(selected, markChange(set, "skipped"), details.source)
        }
      >
        {set.skipped ? "Skipped" : "Skip"}
      </Toggle>
      {undoButton}
    </div>
  );
}

/**
 * What a screen reader hears after Done or Skip: the set's new mark, or
 * that its mark was cleared, then the set Done and Skip act on next.
 */
export function markAnnouncement(
  set: string,
  change: Pick<SetEntry, "done" | "skipped">,
  next: { name: string; index: number } | undefined,
  same: boolean,
) {
  const mark = change.done
    ? `${set} done.`
    : change.skipped
      ? `${set} skipped.`
      : `${set}: mark cleared.`;
  if (same) return mark;
  return `${mark}${next ? ` Next: ${next.name}, set ${next.index + 1}.` : " Every set is handled."}`;
}
