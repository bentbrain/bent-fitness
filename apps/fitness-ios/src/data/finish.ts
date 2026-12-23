import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, AppState } from "react-native";
import type { Workout } from "@bent/fitness-contracts/domain";
import { finishPromptAt } from "@bent/fitness-contracts/finish";
import type { SetClock } from "@bent/fitness-contracts/finish";
import { WorkoutReminders } from "../../modules/workout-activity";
import { FinishKeeper, SetClockStore, clockOf } from "../logic/finish";
import type { FinishCenter } from "../logic/finish";
import { holdEndsAt } from "../screens/week/workout/hold";
import { subscribeToHolds, workoutHold } from "../screens/week/workout/HoldTimer";
import { setClockKey, workoutInputKeys } from "../screens/week/workout/inputs";
import { reminderSettings } from "./reminders";
import { drafts } from "./storage";
import type { SyncEngine } from "./sync-engine";

/*
 * The finish reminders on this iPhone: the clock of the workout in progress,
 * and the keeper that follows it while an account is open.
 */

const native = WorkoutReminders;
const center: FinishCenter | null = native
  ? {
      scheduleFinish: (alerts) => native.scheduleFinish(alerts),
      cancelFinish: () => native.cancelFinish(),
      showFinished: async (title, body) => {
        if (!(await native.showFinished(title, body))) Alert.alert(title, body);
      },
      takeFinishAnswers: () => native.takeFinishAnswers(),
    }
  : null;

const stores = new Map<string, SetClockStore>();

/** The account's set clock on this iPhone. */
export function setClocks(owner: string) {
  const held = stores.get(owner);
  if (held) return held;
  const store = new SetClockStore({
    get: () => drafts.get(owner, setClockKey),
    set: (value) => drafts.set(owner, setClockKey, value),
  });
  stores.set(owner, store);
  return store;
}

export function runningHoldEnd(workoutId: string) {
  const hold = workoutHold(workoutId);
  return hold ? holdEndsAt(hold) : null;
}

/** Follows the workout in progress for this sign-in. Returns what stops it. */
export function connectFinish(engine: SyncEngine, owner: string, signedIn: () => boolean) {
  const keeper = new FinishKeeper({
    owner,
    engine,
    clocks: setClocks(owner),
    center,
    enabled: () => reminderSettings.get().finish,
    signedIn,
    holdEnd: runningHoldEnd,
    hasDraft: (id) => Object.values(workoutInputKeys(id)).some((key) => drafts.get(owner, key) !== null),
  });
  const { update } = keeper;
  const unsubscribe = [
    engine.subscribe(update),
    setClocks(owner).subscribe(update),
    subscribeToHolds(update),
    reminderSettings.subscribe(update),
  ];
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") update();
  });
  const answers = native?.addListener("onFinishAnswer", update);
  update();
  return () => {
    for (const stop of unsubscribe) stop();
    appState.remove();
    answers?.remove();
    keeper.stop();
    // Signing out deletes the stored clock with the account's drafts.
    stores.delete(owner);
  };
}

/** The clock of the workout in progress, once it's known. */
export function useSetClock(owner: string, workoutId: string): SetClock | null {
  const store = setClocks(owner);
  return clockOf(useSyncExternalStore(store.subscribe, store.get), workoutId);
}

/** Whether the workout has sat long enough to ask whether it's finished. */
export function useFinishPrompt(workout: Workout, clock: SetClock | null, holdEnd: number | null) {
  const at = finishPromptAt(workout, clock, holdEnd);
  const [passed, setPassed] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return;
    const check = () => {
      if (Date.now() >= at) setPassed(at);
    };
    const timer = setTimeout(check, Math.max(0, at - Date.now()));
    // iOS holds timers back while the app is in the background.
    const subscription = AppState.addEventListener("change", check);
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [at]);
  return at !== null && passed === at;
}
