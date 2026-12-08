import { useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { session, useAccount } from "../account/AccountProvider";
import { appScheme, widget } from "../data/widget";
import { forLaunchSignIn } from "../logic/launch";
import { settingUpSnapshot, widgetLink, widgetSnapshot } from "../logic/widget";

/**
 * Keeps the Today widget's snapshot current while the account is open:
 * after each load or save, when the plan or targets change, when the day
 * changes and each time the app comes to the foreground.
 */
export function useWidgetSnapshot() {
  const { sync, settings, today } = useAccount();
  const latest = useRef({ settings, records: sync.records });
  // The sign-in this account opened under. Once it ends, its snapshots are never written.
  const [generation] = useState(() => session.generation());

  useEffect(() => {
    latest.current = { settings, records: sync.records };
    if (!settings) return;
    void widget.publish(widgetSnapshot(settings, sync.records, Date.now(), appScheme), generation);
  }, [settings, sync.records, today, generation]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      const { settings: plan, records } = latest.current;
      if (state === "active" && plan)
        void widget.publish(widgetSnapshot(plan, records, Date.now(), appScheme), generation);
    });
    return () => subscription.remove();
  }, [generation]);
}

/**
 * While `settingUp`, the Today widget asks to choose a plan instead of
 * showing an earlier snapshot, such as the signed-out one. Once the plan is
 * chosen, the account's snapshot replaces it.
 */
export function useWidgetSetup(settingUp: boolean) {
  // The sign-in this account opened under. Once it ends, its snapshots are never written.
  const [generation] = useState(() => session.generation());
  useEffect(() => {
    if (settingUp) void widget.publish(settingUpSnapshot, generation);
  }, [settingUp, generation]);
}

/** Whether the link that launched the app was handled. It opens once per launch. */
let launchLinkTaken = false;
/** The sign-in the app launched under. The link that launched the app belongs to it. */
const launchGeneration = session.generation();

/**
 * The widget link that launched the app, once, for navigation opening under
 * `generation`. After the launch sign-in ended, it never opens.
 */
export async function takeLaunchWidgetLink(generation: number) {
  if (launchLinkTaken) return null;
  launchLinkTaken = true;
  if (forLaunchSignIn(true, launchGeneration, generation) === null) return null;
  const url = await Linking.getInitialURL().catch(() => null);
  return url ? widgetLink(url, appScheme) : null;
}
