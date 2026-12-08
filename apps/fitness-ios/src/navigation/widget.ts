import { useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { session, useAccount } from "../account/AccountProvider";
import { appScheme, widget } from "../data/widget";
import { forLaunchSignIn } from "../logic/launch";
import { settingUpSnapshot, widgetLink, widgetSnapshot } from "../logic/widget";

/** Where the open account is: still opening, setting up its plan, or with a plan chosen. */
export type WidgetStage = "opening" | "settingUp" | "planned";

/**
 * Keeps the Today widget's snapshot current while the account is open. With
 * a plan chosen, it publishes after each load or save, when the plan or
 * targets change, when the day changes and each time the app comes to the
 * foreground. While the plan is set up, the widget asks to choose one
 * instead of showing an earlier snapshot, such as the signed-out one.
 */
export function useWidgetSnapshot(stage: WidgetStage) {
  const { sync, settings, today } = useAccount();
  const plan = stage === "planned" ? settings : undefined;
  const latest = useRef({ plan, records: sync.records });
  // The sign-in this account opened under. Once it ends, its snapshots are never written.
  const [generation] = useState(() => session.generation());

  useEffect(() => {
    latest.current = { plan, records: sync.records };
    if (stage === "settingUp") void widget.publish(settingUpSnapshot, generation);
    else if (plan) void widget.publish(widgetSnapshot(plan, sync.records, Date.now(), appScheme), generation);
  }, [stage, plan, sync.records, today, generation]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      const { plan: current, records } = latest.current;
      if (state === "active" && current)
        void widget.publish(widgetSnapshot(current, records, Date.now(), appScheme), generation);
    });
    return () => subscription.remove();
  }, [generation]);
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
