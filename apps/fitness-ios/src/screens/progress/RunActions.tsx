import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { shareCopy } from "@bent/fitness-contracts/share";
import { activityWords, runSessions } from "@bent/fitness-contracts/week";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { useTabNavigation } from "../../navigation/hooks";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { cn } from "../../ui/utils";
import { confirm } from "./confirm";
import { sessionLabel } from "./history";
import type { RunEntry } from "./history";
import { historyNotice } from "./notice";

/**
 * A recorded run's actions: its results when the run has details, editing
 * it in Progress, sharing it from History, and removing it, which closes
 * the run's page.
 */
export function RunActions({
  run,
  results,
  share,
  className,
}: {
  run: RunEntry;
  results?: boolean;
  share?: boolean;
  className?: string;
}) {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings } = useConfiguredAccount();
  const words = activityWords(run.data);
  const label = sessionLabel(run, runSessions(settings, sync.records));
  return (
    <View className={cn("flex-row flex-wrap gap-2", className)}>
      {results && run.data.details ? (
        <Button
          label={runResultsCopy.viewResults}
          size="compact"
          icon="chart.xyaxis.line"
          accessibilityLabel={`View results for the ${label}`}
          testID={`history-run-results-${run.id}`}
          onPress={() => navigation.navigate("RunResults", { runId: run.id })}
        />
      ) : null}
      <Button
        label={words.edit}
        tone="secondary"
        size="compact"
        icon="pencil"
        accessibilityLabel={`Edit ${label}`}
        testID={`run-edit-${run.id}`}
        onPress={() => navigation.navigate("RunEdit", { date: run.data.date, runId: run.id })}
      />
      {share ? (
        <Button
          label={shareCopy.share}
          tone="secondary"
          size="compact"
          icon="square.and.arrow.up"
          accessibilityLabel={`${shareCopy.share} ${label}`}
          testID={`run-share-${run.id}`}
          onPress={() => navigation.navigate("Share", { recordId: run.id })}
        />
      ) : null}
      <Button
        label="Remove"
        tone="danger"
        size="compact"
        accessibilityLabel={`Remove ${label}`}
        testID={`run-remove-${run.id}`}
        onPress={() =>
          confirm(words.remove, `Remove the ${label}?`, "Remove", () => {
            if (sync.put(null, run.id, run.revision)) {
              haptic("success");
              historyNotice.set(`Removed the ${label}.`);
              navigation.goBack();
            }
          })
        }
      />
    </View>
  );
}
