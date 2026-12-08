import type { RunEffortZone } from "@bent/fitness-contracts/running";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { runZoneFill } from "./run-plan";

/**
 * Parts of the plan proposal page that the landing page draws too, so its
 * picture of a proposal follows the page.
 */

/** What each day of a proposed repeating week holds. */
export const dayTypes = {
  strength: "Strength",
  run: "Run",
  rest: "Rest",
} as const;

/** A day of the proposed repeating week, tinted by what it holds. */
export const weekDayVariants = cva(
  "grid gap-0.5 rounded-md border px-3 py-2.5",
  {
    variants: {
      type: {
        strength: "border-accent-border bg-accent text-accent-foreground",
        run: "border-done-border bg-done-soft text-done-soft-foreground",
        rest: "border-dashed border-border-strong bg-card text-muted-foreground",
      },
    },
  },
);

/**
 * One of a week's runs as a bar: its size in the colour of its hardest
 * zone, or, with no zone, a short neutral bar for a run with no set length.
 */
export type RunBar = { key: string } & (
  { zone: RunEffortZone; height: number } | { zone?: undefined }
);

/** A run's bar height in pixels: its share of the largest run, at least 8. */
export function runBarHeight(value: number, max: number) {
  return Math.max(8, Math.round((value / max) * 28));
}

const runBarVariants = cva("block rounded-t-[3px] rounded-b-[1px]", {
  variants: {
    size: { default: "w-2.25", compact: "w-[3px]" },
  },
  defaultVariants: { size: "default" },
});

/** A week's runs as bars, one per run in date order. */
export function RunBars({
  bars,
  size,
  className,
}: {
  bars: readonly RunBar[];
  size?: "default" | "compact";
  className?: string;
}) {
  return (
    <span
      data-slot="run-bars"
      aria-hidden="true"
      className={cn(
        "flex h-7.5 items-end justify-center",
        size === "compact" ? "gap-px" : "gap-0.75",
        className,
      )}
    >
      {bars.map((bar) => (
        <i
          key={bar.key}
          className={cn(
            runBarVariants({ size }),
            bar.zone ? runZoneFill[bar.zone] : "bg-border-strong",
          )}
          // eslint-disable-next-line fitness/no-inline-style -- A bar's height is its run's size, known only at runtime.
          style={{ height: `${bar.zone ? bar.height : 6}px` }}
        />
      ))}
    </span>
  );
}
