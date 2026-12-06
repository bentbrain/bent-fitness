import type { ReactNode } from "react";
import { sessionKinds, sessionMark } from "@bent/fitness-contracts/logbook";
import type { RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";

/** Each kind's fill when done and its dashed outline when planned. Spelled out so Tailwind finds every class. */
const kindStates: Record<SessionKind, { done: string; planned: string }> = {
  a: {
    done: "bg-session-a text-session-a-foreground",
    planned: "border-session-a text-session-a-soft-foreground",
  },
  b: {
    done: "bg-session-b text-session-b-foreground",
    planned: "border-session-b text-session-b-soft-foreground",
  },
  c: {
    done: "bg-session-c text-session-c-foreground",
    planned: "border-session-c text-session-c-soft-foreground",
  },
  run: {
    done: "bg-session-run text-session-run-foreground",
    planned: "border-session-run text-session-run-soft-foreground",
  },
  other: {
    done: "bg-session-other text-session-other-foreground",
    planned: "border-session-other text-session-other-soft-foreground",
  },
};

const markVariants = cva(
  "relative inline-grid flex-none place-items-center leading-none font-bold",
  {
    variants: {
      kind: { a: "", b: "", c: "", run: "", other: "" },
      state: {
        done: "",
        planned: "border-[1.5px] border-dashed bg-card",
        notRecorded:
          "border-[1.5px] border-missed bg-missed-soft text-missed-soft-foreground line-through decoration-2",
      },
      size: {
        key: "size-4 rounded-[5px] text-[0.5625rem]",
        cell: "size-7 rounded-[8px] text-[0.6875rem] sm:size-9 sm:text-xs",
      },
    },
    compoundVariants: sessionKinds.flatMap((kind) => [
      { kind, state: "done" as const, className: kindStates[kind].done },
      { kind, state: "planned" as const, className: kindStates[kind].planned },
    ]),
    defaultVariants: { size: "cell" },
  },
);

/**
 * A session as its lettered square: A, B or C for the routines, R for a
 * run and O for anything else, in the session's colour. Done is filled,
 * planned is a dashed outline and not recorded is orange with the letter
 * struck through. `badge` sits at the top right: "+" for an added session,
 * or "+1" for more sessions on the same day. The mark is decorative; the
 * cell or row beside it says the session in words.
 */
export function SessionMark({
  kind,
  state,
  badge,
  size = "cell",
  className,
}: {
  kind: SessionKind;
  state: RingSegment["state"];
  badge?: string;
  size?: "key" | "cell";
  className?: string;
}) {
  return (
    <span
      data-slot="session-mark"
      data-kind={kind}
      data-state={state}
      aria-hidden="true"
      className={cn(markVariants({ kind, state, size }), className)}
    >
      {sessionMark(kind)}
      {badge && (
        <span
          data-slot="session-mark-badge"
          className="absolute -top-1.5 -right-1.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-card px-0.5 text-[0.5625rem] font-bold text-foreground no-underline ring-1 ring-border-strong"
        >
          {badge}
        </span>
      )}
    </span>
  );
}

/**
 * The thin ink ring around today's cell, matching the weight of the today
 * mark elsewhere. Other cells keep the same space, so rows line up.
 */
export function TodayRing({
  today,
  children,
  className,
}: {
  today: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-slot="today-ring"
      data-today={today || undefined}
      className={cn(
        "inline-grid place-items-center rounded-[11px] border-[1.5px] p-px",
        today ? "border-foreground" : "border-transparent",
        className,
      )}
    >
      {children}
    </span>
  );
}
