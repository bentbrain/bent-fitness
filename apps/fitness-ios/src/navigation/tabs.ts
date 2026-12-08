import type { NavigationAction } from "@react-navigation/native";

/** The screens a reminder, a widget link or a waiting Health step opens. */
const destinations = {
  week: { screen: "WeekTab", params: { screen: "Week" } },
  food: { screen: "FoodTab", params: { screen: "Food" } },
  health: { screen: "WeekTab", params: { screen: "HealthSync", initial: false } },
} as const satisfies Record<string, NonNullable<ReactNavigation.RootParamList["Tabs"]>>;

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
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "Tabs", params: destinations[destination], pop: true } });
}
