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

/**
 * Opens a tab's screen from outside the tabs. The action returns to the
 * existing tabs route and closes any root sheet above it, such as the
 * exercise guide or the date card's calendar, instead of adding a second
 * tabs route on top of the sheet.
 */
export function openTab(
  navigation: { dispatch(action: NavigationAction): void },
  destination: keyof typeof destinations,
) {
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: destinations[destination](), pop: true } });
}
