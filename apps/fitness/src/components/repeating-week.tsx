import type { RepeatingDay } from "@bent/fitness-contracts/repeating-week";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { cn } from "@bent/ui/utils";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";

/**
 * Each later colour covers the corner beyond a diagonal, so two colours
 * split the cell from top right to bottom left, and three or four make
 * bands.
 */
const bands: Record<number, string[]> = {
  2: ["[clip-path:polygon(100%_0,100%_100%,0_100%)]"],
  3: [
    "[clip-path:polygon(66.7%_0,100%_0,100%_100%,0_100%,0_66.7%)]",
    "[clip-path:polygon(100%_33.3%,100%_100%,33.3%_100%)]",
  ],
  4: [
    "[clip-path:polygon(50%_0,100%_0,100%_100%,0_100%,0_50%)]",
    "[clip-path:polygon(100%_0,100%_100%,0_100%)]",
    "[clip-path:polygon(100%_50%,100%_100%,50%_100%)]",
  ],
};

/** A strength day's colours: one routine fills the cell; more share it diagonally. */
function DayMark({ day }: { day: RepeatingDay }) {
  // Routines past the third share the Other colour, so it shows once.
  const kinds = [...new Set<SessionKind>(day.sessions.map(({ kind }) => kind))];
  const [first, ...rest] = kinds;
  if (!first) return <StatusCircle state="rest" size={20} hidden />;
  if (!rest.length) return <SessionSwatch kind={first} size="cell" />;
  return (
    <span
      aria-hidden="true"
      data-slot="split-swatch"
      className="relative inline-block size-5 flex-none overflow-hidden rounded-[5px]"
    >
      <SessionSwatch
        kind={first}
        size="cell"
        className="absolute inset-0 rounded-none"
      />
      {rest.map((kind, index) => (
        <SessionSwatch
          key={kind}
          kind={kind}
          size="cell"
          className={cn(
            "absolute inset-0 rounded-none",
            bands[kinds.length]?.[index],
          )}
        />
      ))}
    </span>
  );
}

/**
 * The repeating week drawn as seven cells: each weekday with its session
 * colours, a strength day that alternates split diagonally, and a dash for
 * rest. Each cell's label says the day in words. Pass `hidden` when a
 * surrounding link already reads the week.
 */
export function RepeatingWeek({
  days,
  hidden = false,
  className,
}: {
  days: RepeatingDay[];
  hidden?: boolean;
  className?: string;
}) {
  return (
    <ol
      data-slot="repeating-week"
      aria-label={hidden ? undefined : "Repeating week"}
      aria-hidden={hidden || undefined}
      className={cn("m-0 grid list-none grid-cols-7 gap-1.5 p-0", className)}
    >
      {days.map((day) => (
        <li
          key={day.weekday}
          className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg bg-muted px-0.5 py-2"
        >
          <span
            aria-hidden="true"
            className="text-[0.625rem] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
          >
            {day.weekday}
          </span>
          <span className="sr-only">{day.label}</span>
          <span aria-hidden="true" className="grid h-5 place-items-center">
            <DayMark day={day} />
          </span>
        </li>
      ))}
    </ol>
  );
}
