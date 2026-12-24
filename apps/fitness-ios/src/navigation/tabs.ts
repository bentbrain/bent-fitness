import type { NavigationAction } from "@react-navigation/native";

type TabsParams = NonNullable<ReactNavigation.RootParamList["Tabs"]>;

/**
 * The screens a reminder, a widget link or a waiting Health step opens. Each
 * call builds new params: React Navigation opens a nested screen only for
 * params it hasn't handled yet, and it tells them apart by object.
 */
const destinations = {
  week: () => ({ screen: "WeekTab", params: { screen: "Week" } }),
  food: () => ({ screen: "FoodTab", params: { screen: "Food" } }),
  health: () => ({ screen: "WeekTab", params: { screen: "HealthSync", initial: false } }),
} as const satisfies Record<string, () => TabsParams>;

/** The tab screens a link returns to, below anything pushed over them. */
const roots = {
  week: { tab: "WeekTab", screen: "Week" },
  food: { tab: "FoodTab", screen: "Food" },
} as const;

type NestedState = { key?: string; routes: readonly { name: string; state?: NestedState }[] };

/** The parts of the navigation container that opening a tab uses. */
type TabNavigation = {
  dispatch(action: NavigationAction): void;
  getRootState(): NestedState | undefined;
};

/**
 * A tab's stack, once the tab has opened. Opening a tab returns to the
 * topmost tabs route, as the root stack's `pop` does, so the stack comes
 * from that route too.
 */
function tabStack(navigation: TabNavigation, tab: string) {
  const tabs = navigation.getRootState()?.routes.findLast((route) => route.name === "Tabs")?.state;
  return tabs?.routes.find((route) => route.name === tab)?.state?.key;
}

/**
 * Opens a tab's screen from outside the tabs. The action returns to the
 * existing tabs route and closes any root sheet above it, such as the
 * exercise guide or the date card's calendar, instead of adding a second
 * tabs route on top of the sheet.
 *
 * Once the Week or Food tab has opened, its stack goes back to its Week or
 * Food screen instead of pushing a second one above a screen such as an
 * active workout. A screen with unsaved changes asks before it closes.
 */
export function openTab(navigation: TabNavigation, destination: keyof typeof destinations) {
  const root = destination === "health" ? undefined : roots[destination];
  const stack = root && tabStack(navigation, root.tab);
  if (root && stack) {
    navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: { screen: root.tab }, pop: true } });
    navigation.dispatch({ type: "NAVIGATE", payload: { name: root.screen, pop: true }, target: stack });
    return;
  }
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: destinations[destination](), pop: true } });
}

/**
 * Opens a workout in the Week tab from outside the tabs, going back to it
 * when it's already open there.
 */
export function openWorkout(navigation: TabNavigation, workoutId: string) {
  const params = { workoutId };
  const stack = tabStack(navigation, "WeekTab");
  if (stack) {
    navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: { screen: "WeekTab" }, pop: true } });
    navigation.dispatch({ type: "NAVIGATE", payload: { name: "Workout", params, pop: true }, target: stack });
    return;
  }
  const tabs = { screen: "WeekTab", params: { screen: "Workout", params, initial: false } } satisfies TabsParams;
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: tabs, pop: true } });
}
