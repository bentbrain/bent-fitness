import { Dimensions, PixelRatio } from "react-native";
import { pageRoute, rootRoute, sheetRoute } from "../../navigation/options";
import { PlanSettingsScreen } from "../settings/PlanSettingsScreen";
import { DaySheetScreen } from "./DaySheet";
import { PlanScreen } from "./PlanScreen";
import { daySheetDetents } from "./router";
import { RunScreen } from "./RunScreen";
import { WeekScreen } from "./WeekScreen";
import { WorkoutScreen } from "./workout/WorkoutScreen";

/** The Week tab: the planner, a day's plan, workouts, runs and the repeating week. */
export const weekScreens = {
  Week: { screen: WeekScreen, options: rootRoute("Week") },
  // The selected day's plan. At its first detent the week above stays undimmed and in reach.
  // Its heights follow the window and text size when it opens.
  WeekDay: {
    screen: DaySheetScreen,
    options: () => ({
      ...sheetRoute("Day", daySheetDetents(Dimensions.get("window").height, PixelRatio.getFontScale())),
      headerShown: false,
      sheetLargestUndimmedDetentIndex: 0,
    }),
  },
  Plan: { screen: PlanScreen, options: pageRoute("Workout plan") },
  Workout: {
    screen: WorkoutScreen,
    // Keep the sticky timer below the native navigation bar.
    options: { ...pageRoute("Workout"), headerTransparent: false, headerBlurEffect: undefined },
  },
  Run: { screen: RunScreen, options: pageRoute("Run") },
  Schedule: { screen: PlanSettingsScreen, options: pageRoute("Repeating week") },
};
