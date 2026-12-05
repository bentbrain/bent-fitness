import type { ReactNode } from "react";
import {
  planStateLabel,
  planStateTones,
} from "@bent/fitness-contracts/logbook";
import type { PlanState } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";

const circleVariants = cva(
  "relative inline-grid flex-none place-items-center [&>svg]:col-start-1 [&>svg]:row-start-1 [&>svg]:size-full [&>svg]:overflow-visible",
  {
    variants: {
      tone: {
        muted: "text-muted-foreground",
        emphasis: "text-emphasis",
        done: "text-done",
        missed: "text-missed",
        volt: "text-volt-foreground",
      },
      size: {
        14: "size-3.5",
        16: "size-4",
        20: "size-5",
        24: "size-6",
      },
    },
    defaultVariants: { size: 16 },
  },
);

/** The surface the added badge knocks out of, so it reads on any background. */
const knockout = {
  card: "fill-card",
  page: "fill-background",
  volt: "fill-volt",
  muted: "fill-muted",
} as const;

export type StatusCircleSurface = keyof typeof knockout;

const ring = <circle cx="8" cy="8" r="6.25" fill="none" strokeWidth="1.5" />;

const shapes: Record<Exclude<PlanState, "inProgress">, ReactNode> = {
  planned: ring,
  done: (
    <>
      {ring}
      <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" />
    </>
  ),
  notRecorded: (
    <>
      {ring}
      <path d="M3.6 12.4 12.4 3.6" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  skipped: (
    <>
      {ring}
      <path d="M5 8h6" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  rest: <path d="M5.25 8h5.5" strokeWidth="1.75" strokeLinecap="round" />,
};

/**
 * The Logbook status circle: one shape per state, so it reads without
 * colour. Planned is an empty circle, in progress a dashed one that turns
 * once every 8 s (still under reduced motion), done has a centre dot, not
 * recorded is struck through, skipped has a bar and a rest day is a dash.
 * `added` puts a plus badge at the top right, knocked out of `surface`. On
 * a volt surface every state draws in ink. It never takes the session
 * colour.
 *
 * The circle is an image labelled with the words it replaces, with a hover
 * title. Pass `hidden` when the row's own label already says the state.
 */
export function StatusCircle({
  state,
  added = false,
  size = 16,
  surface = "card",
  label,
  hidden = false,
  className,
}: {
  state: PlanState;
  added?: boolean;
  size?: 14 | 16 | 20 | 24;
  surface?: StatusCircleSurface;
  label?: string;
  hidden?: boolean;
  className?: string;
}) {
  const text = label ?? planStateLabel(state, added);
  return (
    <span
      data-slot="status-circle"
      data-state={state}
      data-added={added || undefined}
      className={cn(
        circleVariants({
          tone: surface === "volt" ? "volt" : planStateTones[state],
          size,
        }),
        className,
      )}
      {...(hidden
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": text })}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
        focusable="false"
        className={cn(
          state === "inProgress" &&
            "motion-safe:animate-turn motion-reduce:animate-none",
        )}
      >
        {!hidden && <title>{text}</title>}
        {state === "inProgress" ? (
          <circle
            cx="8"
            cy="8"
            r="6.25"
            strokeWidth="1.75"
            strokeDasharray="2.6 2.31"
            strokeLinecap="butt"
          />
        ) : (
          shapes[state]
        )}
      </svg>
      {added && (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <circle
            cx="13.4"
            cy="2.6"
            r="3.4"
            stroke="none"
            className={knockout[surface]}
          />
          <path
            d="M13.4 .9v3.4M11.7 2.6h3.4"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      )}
    </span>
  );
}
