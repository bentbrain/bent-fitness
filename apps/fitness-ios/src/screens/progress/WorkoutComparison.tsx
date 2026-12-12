import { workoutComparison } from "@bent/fitness-contracts/workout-comparison";
import type { ComparisonRow } from "@bent/fitness-contracts/workout-comparison";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { AppText, Eyebrow } from "../../ui/Text";
import { cn } from "../../ui/utils";

/** One result: what it measures and the change, with this session's result under its name. */
function ComparisonLine({ row, first }: { row: ComparisonRow; first: boolean }) {
  return (
    <View className={cn("gap-0.5 py-2", !first && "border-t border-border")} accessible accessibilityLabel={row.spoken}>
      <View className="flex-row items-baseline gap-3">
        <AppText textRole="footnote" className="flex-1">
          {row.label}
        </AppText>
        <AppText
          numeric
          weight={row.better ? "semibold" : "regular"}
          tone={row.better ? "done" : "muted"}
          className="font-mono text-[13px] leading-4"
        >
          {row.change}
        </AppText>
      </View>
      <AppText numeric tone="secondary" className="font-mono text-[13px] leading-4">
        {row.value}
      </AppText>
    </View>
  );
}

/**
 * A finished workout against the routine's previous session: its duration
 * and each exercise's best set, with the change. The routine's first session
 * says the next one compares with it.
 */
export function WorkoutComparison({ workoutId, className }: { workoutId: string; className?: string }) {
  const { sync, settings } = useConfiguredAccount();
  const comparison = workoutComparison(sync.records, workoutId, settings);
  if (!comparison) return null;
  if (!comparison.previous)
    return (
      <AppText textRole="footnote" tone="muted" className={className} testID="workout-comparison">
        {comparison.title}
      </AppText>
    );
  if (!comparison.rows.length) return null;
  return (
    <View className={cn("rounded-xl bg-card-alt px-4 py-3 border-continuous", className)} testID="workout-comparison">
      <Eyebrow accessibilityRole="header">{comparison.title}</Eyebrow>
      <View className="mt-1">
        {comparison.rows.map((row, index) => (
          <ComparisonLine key={row.key} row={row} first={index === 0} />
        ))}
      </View>
    </View>
  );
}
