import { formatRunClock } from "@bent/fitness-contracts/running";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import type { SessionFacts } from "@bent/fitness-contracts/week";
import { cva } from "class-variance-authority";
import type { ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Icon } from "./icons";
import type { IconName } from "./icons";

const fillVariants = cva("block h-full rounded-full", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
  },
});

function Fact({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Icon name={icon} size={14} className="opacity-80" />
      <span>{children}</span>
    </span>
  );
}

/** Whether a session's facts have anything to draw. */
function hasFacts(facts: SessionFacts) {
  if (facts.kind === "none") return false;
  if (facts.kind === "plan")
    return (
      facts.minutes !== undefined ||
      facts.exercises !== undefined ||
      facts.km !== undefined
    );
  return true;
}

/**
 * A session's facts as icons with numbers: a bar of the sets handled in the
 * session colour once a workout is done, distance and time once a run is
 * done, and the length, exercises and set limit while planned. The words
 * live in the row's or heading's label, so the line is hidden from screen
 * readers.
 */
export function SessionFactsLine({
  facts,
  kind,
  size = "sm",
  className,
}: {
  facts: SessionFacts;
  kind: SessionKind;
  size?: "sm" | "lg";
  className?: string;
}) {
  if (!hasFacts(facts)) return null;
  return (
    <span
      data-slot="session-facts"
      aria-hidden="true"
      className={cn(
        "inline-flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums",
        size === "lg" ? "text-[0.9375rem]" : "text-xs",
        className,
      )}
    >
      {facts.kind === "sets" ? (
        <span className="inline-flex items-center gap-2">
          <span className="block h-1.5 w-12 overflow-hidden rounded-full bg-current/15">
            <span
              className={fillVariants({ kind })}
              // eslint-disable-next-line fitness/no-inline-style -- the bar's length is the share of sets done.
              style={{
                width: `${facts.total ? (facts.done / facts.total) * 100 : 0}%`,
              }}
            />
          </span>
          {facts.done}/{facts.total}
        </span>
      ) : facts.kind === "run" ? (
        <Fact icon="route">
          {facts.km} km · {formatRunClock(facts.seconds)}
        </Fact>
      ) : facts.kind === "plan" ? (
        <>
          {facts.minutes !== undefined && (
            <Fact icon="timer">
              {facts.approximate ? "~" : ""}
              {facts.minutes} min
            </Fact>
          )}
          {facts.km !== undefined && (
            <Fact icon="route">
              {facts.approximateKm ? "~" : ""}
              {facts.km} km
            </Fact>
          )}
          {facts.exercises !== undefined && (
            <Fact icon="exercises">{facts.exercises}</Fact>
          )}
          {facts.maxSets !== undefined && (
            <Fact icon="layers">≤{facts.maxSets}</Fact>
          )}
        </>
      ) : null}
    </span>
  );
}
