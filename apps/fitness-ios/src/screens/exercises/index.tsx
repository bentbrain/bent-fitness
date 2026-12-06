import { rootRoute, sheetRoute } from "../../navigation/options";
import { ExerciseScreen } from "./ExerciseScreen";
import { ExercisesScreen } from "./ExercisesScreen";

/** The Exercises tab: the catalogue and each exercise's How to sheet. */
export const exerciseScreens = {
  Exercises: { screen: ExercisesScreen, options: rootRoute("Exercises") },
  // The sheet draws its own title and close button.
  Exercise: { screen: ExerciseScreen, options: { ...sheetRoute("How to", [0.9, 1]), headerShown: false } },
};
