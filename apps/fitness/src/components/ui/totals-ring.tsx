import { ringCount, ringLabel } from "@bent/fitness-contracts/logbook";
import type { RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { cn } from "@bent/ui/utils";

const sessionStroke: Record<SessionKind, string> = {
  a: "stroke-session-a",
  b: "stroke-session-b",
  c: "stroke-session-c",
  run: "stroke-session-run",
  other: "stroke-session-other",
};

/**
 * The arcs of a segmented ring: one per segment, starting at 12 o'clock,
 * with gaps of up to 3 px (narrower when the ring is dense, so every
 * segment still draws).
 */
export function ringArcs(count: number, size: number, stroke: number) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const slot = count ? circumference / count : 0;
  const gap = count > 1 ? Math.min(3, slot / 4) : 0;
  const length = slot - gap;
  return {
    radius,
    arcs: Array.from({ length: count }, (_, index) => ({
      dasharray: `${length} ${circumference - length}`,
      dashoffset: -index * slot,
    })),
  };
}

/**
 * The Logbook totals ring: one segment per session, in its session colour.
 * A full stroke is done, the same colour faint is still planned and a thin
 * muted line is not recorded. The count of planned sessions done sits in
 * the centre, and the ring is one image labelled like "Strength: 2 of 3
 * planned done, 1 added, 1 not recorded".
 */
export function TotalsRing({
  title,
  segments,
  size = 44,
  stroke = 5,
  className,
}: {
  title: string;
  segments: readonly RingSegment[];
  size?: number;
  stroke?: number;
  className?: string;
}) {
  const { radius, arcs } = ringArcs(segments.length, size, stroke);
  const centre = size / 2;
  const label = ringLabel(title, segments);
  return (
    <span
      data-slot="totals-ring"
      role="img"
      aria-label={label}
      className={cn(
        "relative inline-grid flex-none place-items-center",
        className,
      )}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        fill="none"
        aria-hidden="true"
        focusable="false"
        className="col-start-1 row-start-1 -rotate-90"
      >
        <title>{label}</title>
        {segments.length === 0 && (
          <circle
            cx={centre}
            cy={centre}
            r={radius}
            strokeWidth={1.5}
            className="stroke-border-strong"
          />
        )}
        {segments.map((segment, index) => {
          const missed = segment.state === "notRecorded";
          const arc = arcs[index];
          return (
            <circle
              key={index}
              cx={centre}
              cy={centre}
              r={radius}
              strokeWidth={missed ? 1.5 : stroke}
              strokeDasharray={arc?.dasharray}
              strokeDashoffset={arc?.dashoffset}
              className={cn(
                missed
                  ? "stroke-muted-foreground opacity-60"
                  : sessionStroke[segment.kind],
                segment.state === "planned" && "opacity-25",
              )}
            />
          );
        })}
      </svg>
      <span className="col-start-1 row-start-1 font-mono text-[0.6875rem] leading-none font-semibold tabular-nums">
        {ringCount(segments)}
      </span>
    </span>
  );
}

/** The day's food as one arc in the emphasis colour, with the kcal inside. */
export function FoodArc({
  calories,
  target,
  size = 44,
  stroke = 5,
}: {
  calories: number;
  target: number;
  size?: number;
  stroke?: number;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = target > 0 ? Math.min(1, calories / target) : 0;
  const centre = size / 2;
  return (
    <span
      data-slot="food-arc"
      className="relative inline-grid flex-none place-items-center"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        fill="none"
        aria-hidden="true"
        focusable="false"
        className="col-start-1 row-start-1 -rotate-90"
      >
        <circle
          cx={centre}
          cy={centre}
          r={radius}
          strokeWidth={stroke}
          className="stroke-border"
        />
        {share > 0 && (
          <circle
            cx={centre}
            cy={centre}
            r={radius}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${share * circumference} ${circumference}`}
            className="stroke-emphasis"
          />
        )}
      </svg>
      <span className="col-start-1 row-start-1 font-mono text-[0.6875rem] leading-none font-semibold tabular-nums">
        {Math.round(calories)}
      </span>
    </span>
  );
}
