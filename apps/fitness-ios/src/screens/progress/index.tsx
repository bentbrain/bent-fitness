import { pageRoute, rootRoute } from "../../navigation/options";
import { BodyScreen } from "./BodyScreen";
import { CorrectionScreen } from "./CorrectionScreen";
import { HistoryDetailScreen } from "./HistoryDetailScreen";
import { HistoryScreen } from "./HistoryScreen";
import { ProgressScreen } from "./ProgressScreen";

/** The Progress tab: summaries, workout history and bodyweight. */
export const progressScreens = {
  Progress: { screen: ProgressScreen, options: rootRoute("Progress") },
  History: { screen: HistoryScreen, options: pageRoute("History") },
  HistoryDetail: { screen: HistoryDetailScreen, options: { ...pageRoute("Session"), headerTitle: "" } },
  HistoryCorrection: { screen: CorrectionScreen, options: pageRoute("Correct results") },
  Body: { screen: BodyScreen, options: pageRoute("Bodyweight") },
};
