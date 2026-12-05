import { createNativeStackScreen } from "@react-navigation/native-stack";
import { pageRoute, rootRoute } from "../../navigation/options";
import { PlanSettingsScreen } from "../settings/PlanSettingsScreen";
import { PlanScreen } from "./PlanScreen";
import { runRouteId } from "./logic";
import { RunScreen } from "./RunScreen";
import { WeekScreen } from "./WeekScreen";
import { WorkoutScreen } from "./workout/WorkoutScreen";

/** The Week tab: the planner, a day's plan, workouts, runs and the repeating week. */
export const weekScreens = {
  Week: { screen: WeekScreen, options: rootRoute("Week") },
  Plan: { screen: PlanScreen, options: pageRoute("Workout plan") },
  Workout: {
    screen: WorkoutScreen,
    // Keep the sticky timer below the native navigation bar.
    options: { ...pageRoute("Workout"), headerTransparent: false, headerBlurEffect: undefined },
  },
  // A different run or day opens its own form.
  Run: createNativeStackScreen({
    screen: RunScreen,
    options: pageRoute("Run"),
    getId: ({ params }) => runRouteId(params),
  }),
  Schedule: { screen: PlanSettingsScreen, options: pageRoute("Repeating week") },
};
