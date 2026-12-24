import { addDays, localDate } from "@bent/fitness-contracts/domain";
import { AppState } from "react-native";
import { WorkoutWatch } from "../../modules/workout-activity";
import { zonedTime } from "../logic/reminders";
import { activeWorkout } from "../screens/week/logic";
import { subscribeToHolds, workoutHold } from "../screens/week/workout/HoldTimer";
import { storedRestOverride, workoutInputKeys } from "../screens/week/workout/inputs";
import { setClocks } from "./finish";
import { reminderSettings } from "./reminders";
import { drafts } from "./storage";
import type { SyncEngine, SyncState } from "./sync-engine";
import { applyWatchCommand, createWatchSnapshot, runWatchRefresh } from "./watch-workout";
import type { FinishState } from "./watch-workout";

const signedOut = JSON.stringify({ version: 1, title: "Open byo.fitness on iPhone" });

export function clearWatch() {
  WorkoutWatch?.publish(signedOut);
}

export function setWatchVoiceScope(scope: string | null) {
  WorkoutWatch?.setRunVoiceScope(scope);
}

function msUntilNextLocalDay(timezone: string | undefined, now: number) {
  if (!timezone) return 60 * 60 * 1000;
  const today = localDate(timezone, new Date(now));
  const nextMidnight = zonedTime(addDays(today, 1), 0, timezone);
  // Clamp to [1s, 25h] so clock jumps or DST transitions still re-arm cleanly.
  return Math.max(1_000, Math.min(25 * 60 * 60 * 1000, nextMidnight - now + 500));
}

/** Keeps the companion in step with this sign-in, including edits made outside the logger. */
export function connectWatch(engine: SyncEngine, owner: string, signedIn: () => boolean, voiceScope: string | null) {
  const native = WorkoutWatch;
  if (!native) return () => {};
  let active = true;
  const scope = crypto.randomUUID();
  const snapshotFor = createWatchSnapshot(scope, undefined, voiceScope);
  const recent: string[] = [];
  let lastJson: string | null = null;
  let lastKey: {
    records: SyncState["records"];
    settings: SyncState["settings"];
    cloudSettings: SyncState["cloudSettings"];
    ready: boolean;
    loaded: boolean;
    storedContract: number;
    editorReset: number;
    pendingRecordIds: SyncState["pendingRecordIds"];
    hold: ReturnType<typeof workoutHold>;
    clock: FinishState["clock"];
    automatic: boolean;
    day: string;
  } | null = null;
  let midnightTimer: ReturnType<typeof setTimeout> | null = null;
  const holdFor = () => {
    const activeRecord = activeWorkout(engine.getState().records);
    return activeRecord ? workoutHold(activeRecord.id) : null;
  };
  const finishState = (): FinishState => ({
    clock: setClocks(owner).get(),
    automatic: reminderSettings.get().finish,
  });
  const scheduleMidnight = (timezone: string | undefined, now: number) => {
    if (midnightTimer) clearTimeout(midnightTimer);
    midnightTimer = setTimeout(
      () => {
        midnightTimer = null;
        publish(true);
      },
      msUntilNextLocalDay(timezone, now),
    );
  };
  const publish = (force = false) => {
    if (!active) return;
    if (!signedIn()) {
      if (force || lastJson !== signedOut) {
        lastJson = signedOut;
        lastKey = null;
        clearWatch();
      }
      return;
    }
    const state = engine.getState();
    const hold = holdFor();
    const finish = finishState();
    const now = Date.now();
    const day = state.settings ? localDate(state.settings.timezone, new Date(now)) : "";
    if (
      !force &&
      lastKey &&
      lastKey.records === state.records &&
      lastKey.settings === state.settings &&
      lastKey.cloudSettings === state.cloudSettings &&
      lastKey.ready === state.ready &&
      lastKey.loaded === state.loaded &&
      lastKey.storedContract === state.storedContract &&
      lastKey.editorReset === state.editorReset &&
      lastKey.pendingRecordIds === state.pendingRecordIds &&
      lastKey.hold === hold &&
      lastKey.clock === finish.clock &&
      lastKey.automatic === finish.automatic &&
      lastKey.day === day
    ) {
      return;
    }
    lastKey = {
      records: state.records,
      settings: state.settings,
      cloudSettings: state.cloudSettings,
      ready: state.ready,
      loaded: state.loaded,
      storedContract: state.storedContract,
      editorReset: state.editorReset,
      pendingRecordIds: state.pendingRecordIds,
      hold,
      ...finish,
      day,
    };
    const json = JSON.stringify(snapshotFor(state, hold, now, finish));
    if (force || json !== lastJson) {
      lastJson = json;
      native.publish(json);
    }
    scheduleMidnight(state.settings?.timezone, now);
  };

  const commands = native.addListener("onCommand", ({ token, request }) => {
    if (!active) return;
    if (request == null) {
      void runWatchRefresh({
        token,
        active: () => active,
        signedIn,
        refresh: () => engine.refresh(),
        publish: () => publish(true),
        isPending: (id) => native.isPending(id),
        reply: (id, message, fresh) => native.reply(id, message, fresh),
      });
      return;
    }
    if (!native.isPending(token)) return;
    let message = "Open byo.fitness on iPhone and try again.";
    if (signedIn()) {
      try {
        const state = engine.getState();
        const hold = holdFor();
        const now = Date.now();
        const finish = finishState();
        const { identity } = snapshotFor(state, hold, now, finish);
        const result = recent.includes(request)
          ? null
          : applyWatchCommand(JSON.parse(request), {
              state,
              scope,
              hold,
              now,
              identity,
              hasDraft: (id) => Object.values(workoutInputKeys(id)).some((key) => drafts.get(owner, key) !== null),
              restOverride: (id) => {
                try {
                  return storedRestOverride((key) => drafts.get(owner, key), id);
                } catch {
                  return null;
                }
              },
              clock: finish.clock,
              keepTraining: (id) => setClocks(owner).keepTraining(id),
              put: (data, id, revision) => engine.put(data, id, revision),
              latest: (id) => engine.latest(id),
            });
        if (result === null && !recent.includes(request)) {
          recent.push(request);
          if (recent.length > 24) recent.shift();
        }
        publish(true);
        native.reply(token, result, false);
        return;
      } catch {
        message = "Open byo.fitness on iPhone to check the save status.";
      }
    }
    native.reply(token, message, false);
  });
  const unsubscribe = engine.subscribe(() => publish(false));
  const unsubscribeHolds = subscribeToHolds(() => publish(false));
  const unsubscribeClock = setClocks(owner).subscribe(() => publish(false));
  const unsubscribeSettings = reminderSettings.subscribe(() => publish(false));
  const appState = AppState.addEventListener("change", (next) => {
    if (next === "active") publish(true);
  });
  publish(true);
  return () => {
    active = false;
    if (midnightTimer) clearTimeout(midnightTimer);
    unsubscribe();
    unsubscribeHolds();
    unsubscribeClock();
    unsubscribeSettings();
    appState.remove();
    commands.remove();
    clearWatch();
  };
}
