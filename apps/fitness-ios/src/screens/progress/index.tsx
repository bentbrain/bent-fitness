import { shareCopy } from "@bent/fitness-contracts/share";
import { pageRoute, rootRoute, sheetRoute } from "../../navigation/options";
import { BodyScreen } from "./BodyScreen";
import { CorrectionScreen } from "./CorrectionScreen";
import { FlyoverScreen } from "./FlyoverScreen";
import { HistoryDetailScreen } from "./HistoryDetailScreen";
import { HistoryScreen } from "./HistoryScreen";
import { ProgressScreen } from "./ProgressScreen";
import { RunResultsScreen } from "./RunResultsScreen";
import { ShareScreen } from "./ShareScreen";
import { RunScreen } from "../week/RunScreen";

/** The Progress tab: summaries, workout history, run results, sharing, the run flyover, run edits and bodyweight. */
export const progressScreens = {
  Progress: { screen: ProgressScreen, options: rootRoute("Progress") },
  History: { screen: HistoryScreen, options: pageRoute("History") },
  HistoryDetail: { screen: HistoryDetailScreen, options: { ...pageRoute("Session"), headerTitle: "" } },
  HistoryCorrection: { screen: CorrectionScreen, options: pageRoute("Correct results") },
  RunResults: { screen: RunResultsScreen, options: pageRoute("Run results") },
  // Editing a run from Progress keeps it in this stack, so going back returns to the run.
  RunEdit: { screen: RunScreen, options: pageRoute("Run") },
  Body: { screen: BodyScreen, options: pageRoute("Bodyweight") },
  Share: { screen: ShareScreen, options: sheetRoute(shareCopy.share, [1]) },
  Flyover: { screen: FlyoverScreen, options: { presentation: "fullScreenModal", headerShown: false } as const },
};
