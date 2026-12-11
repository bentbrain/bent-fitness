import { useId } from "react";
import { workoutComparison } from "@bent/fitness-contracts/workout-comparison";
import type { ComparisonRow } from "@bent/fitness-contracts/workout-comparison";
import { cn } from "@bent/ui/utils";
import { useAccount } from "./account-context";
import { Section, SectionTitle } from "./ui/section";

/**
 * One result: what it measures, this session's result and the change. On
 * phones the result sits under its name.
 */
function ComparisonLine({ row }: { row: ComparisonRow }) {
  return (
    <div
      data-slot="comparison-row"
      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 border-t border-border py-2 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
    >
      <dt className="col-start-1 row-start-1 text-sm wrap-break-word">
        {row.label}
      </dt>
      <dd className="col-start-1 row-start-2 m-0 font-mono text-xs text-muted-foreground tabular-nums sm:col-start-2 sm:row-start-1">
        {row.value}
      </dd>
      <dd
        className={cn(
          "col-start-2 row-start-1 m-0 text-right font-mono text-xs whitespace-nowrap tabular-nums sm:col-start-3 sm:min-w-16",
          row.better
            ? "font-semibold text-done-soft-foreground"
            : "text-muted-foreground",
        )}
      >
        {row.change}
      </dd>
    </div>
  );
}

/**
 * A finished workout against the routine's previous session: its duration
 * and each exercise's best set, with the change. The routine's first session
 * says the next one compares with it.
 */
export function WorkoutComparison({
  workoutId,
  className,
}: {
  workoutId: string;
  className?: string;
}) {
  const { sync, settings } = useAccount();
  const heading = useId();
  const comparison = workoutComparison(sync.records, workoutId, settings);
  if (!comparison) return null;
  if (!comparison.previous)
    return (
      <p
        data-slot="workout-comparison"
        className={cn("m-0 text-sm text-muted-foreground", className)}
      >
        {comparison.title}
      </p>
    );
  if (!comparison.rows.length) return null;
  return (
    <Section
      data-slot="workout-comparison"
      aria-labelledby={heading}
      className={cn("gap-1 rounded-lg bg-muted/60 px-4 py-3", className)}
    >
      <SectionTitle id={heading} level="h3" size="eyebrow">
        {comparison.title}
      </SectionTitle>
      <dl className="m-0">
        {comparison.rows.map((row) => (
          <ComparisonLine key={row.key} row={row} />
        ))}
      </dl>
    </Section>
  );
}
