import { repeatCopy } from "@bent/fitness-contracts/repeat-meals";
import { pageRoute, rootRoute, sheetRoute } from "../../navigation/options";
import { FoodScreen } from "./FoodScreen";
import { FoodMealScreen } from "./MealSheet";
import { FoodRepeatScreen } from "./RepeatSheet";
import { FoodSavedMealsScreen } from "./SavedMealsScreen";

/** The Food tab: the day's meals, saved meals and the seven-day comparison. */
export const foodScreens = {
  Food: { screen: FoodScreen, options: rootRoute("Food") },
  FoodMeal: { screen: FoodMealScreen, options: sheetRoute("Add food", [0.75, 1]) },
  // Taller than the other sheets, so the Copy button shows with a few meals listed.
  FoodRepeat: { screen: FoodRepeatScreen, options: sheetRoute(repeatCopy.title, [0.85, 1]) },
  FoodSavedMeals: { screen: FoodSavedMealsScreen, options: pageRoute("Saved meals") },
};
