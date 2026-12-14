import { useMemo } from "react";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { cn } from "@bent/ui/utils";
import { exerciseHistory } from "@bent/fitness-contracts/progress";
import type {
  Exercise,
  RecordEntry,
  Settings,
} from "@bent/fitness-contracts/domain";

const cell = "py-1.5 pr-3 align-baseline last:pr-0 sm:pr-10 sm:last:pr-0";

/**
 * Recent sessions under an open exercise in a workout: up to three earlier
 * sessions, newest first, each with its date, best completed set and the
 * change from the session before. Nothing shows before the exercise's
 * first completed session.
 */
export function ExerciseHistory({
  history,
  prescription,
  settings,
  className,
}: {
  /** Earlier workouts; the workout in progress is left out. */
  history: RecordEntry[];
  prescription: Pick<Exercise, "id" | "mode" | "side" | "load">;
  settings: Pick<Settings, "exerciseLinks" | "units">;
  className?: string;
}) {
  const { heading, sessions } = useMemo(
    () => exerciseHistory(history, prescription, settings),
    [history, prescription, settings],
  );
  if (!sessions.length) return null;
  return (
    <Disclosure
      data-slot="exercise-history"
      className={cn("-my-1 text-sm text-secondary-foreground", className)}
      summary="Recent sessions"
    >
      <table className="mb-1 w-full border-collapse text-left text-meta tabular-nums sm:w-auto">
        <thead>
          <tr className="text-[0.6875rem] leading-tight font-semibold tracking-wider text-muted-foreground uppercase">
            <th scope="col" className={cn(cell, "font-semibold")}>
              Date
            </th>
            <th scope="col" className={cn(cell, "font-semibold")}>
              {heading}
            </th>
            <th scope="col" className={cn(cell, "font-semibold")}>
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => (
            <tr key={session.key} className="border-t border-border">
              <th
                scope="row"
                className={cn(
                  cell,
                  "font-medium whitespace-nowrap text-muted-foreground",
                )}
              >
                {session.day}
              </th>
              <td className={cn(cell, "font-semibold text-foreground")}>
                {session.best}
              </td>
              <td className={cell}>{session.change}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Disclosure>
  );
}
