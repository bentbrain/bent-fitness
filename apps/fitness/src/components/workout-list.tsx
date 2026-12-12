import { useState, useLayoutEffect, useRef, useId } from "react";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import type { Routine, Workout } from "@bent/fitness-contracts/domain";
import { workoutPreview, setSummary } from "@bent/fitness-contracts/week";
import { formatDuration } from "@bent/fitness-contracts/timing";
import { guideThumbPath } from "@bent/fitness-contracts/guides";
import { useAccount } from "./account-context";
import { ExerciseHelp } from "./exercises";
import { Card } from "./ui/card";
import { Icon } from "./icons";

const panel = "min-w-0 gap-0 rounded-2xl p-4 shadow-none sm:p-6";
const small = "text-xs font-medium text-muted-foreground";
const title = "text-lg font-bold tracking-tight";

function Details({ item }: { item: ReturnType<typeof workoutPreview> }) {
  const { ex, wording, advice } = item;
  const thumb = guideThumbPath(ex.id);
  return (
    <div
      className="grid min-w-0 gap-4 px-2 pt-3 pb-4 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center sm:gap-5 sm:px-3"
      data-slot="plan-details"
    >
      <div className="grid gap-2">
        <h3 className={small}>Last time</h3>
        {item.last.map((line, i) => (
          <p key={i} className="text-sm font-semibold tabular-nums">
            {line}
          </p>
        ))}
        <p className="text-sm/relaxed text-secondary-foreground">
          {advice.text}
        </p>
        {wording.weighed && <p className={small}>{wording.note}</p>}
      </div>
      <div className="flex items-center justify-between gap-3">
        {thumb && (
          <img
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
            src={thumb}
            width={512}
            height={206}
            alt=""
            className="hidden w-full rounded-xl border border-border bg-white sm:block"
          />
        )}
        <span className={cn(small, "sm:hidden")}>
          {formatDuration(ex.rest)} rest
        </span>
      </div>
    </div>
  );
}

export function WorkoutList({
  routine,
  intro,
}: {
  routine: Routine;
  intro: boolean;
}) {
  const { settings, sync } = useAccount();
  const [selected, select] = useState<number | null>(null);
  const expanded = useRef<HTMLLIElement>(null);
  const detailsId = useId();
  useLayoutEffect(() => {
    if (selected !== null)
      expanded.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const items = routine.exercises.map((exercise) =>
    workoutPreview(exercise, intro, settings, sync.records),
  );
  return (
    <Card
      as="section"
      aria-label={`${routine.name} exercises`}
      className={cn(panel, "gap-1")}
    >
      <div className="flex items-center justify-between gap-2 pb-1">
        <h2 className={title}>In this workout</h2>
        <span className={cn(small, "pr-6 sm:pr-8")}>Suggested load</span>
      </div>
      <ol className="-mx-2 divide-y divide-border">
        {items.map((item, i) => {
          const { ex, load, wording } = item;
          const current = i === selected;
          return (
            <li
              key={i}
              data-slot="plan-exercise"
              ref={current ? expanded : undefined}
              className="min-w-0 scroll-mt-20 scroll-mb-22 py-1"
            >
              <div
                className={cn(
                  "relative grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 rounded-xl px-2 py-2 text-left sm:grid-cols-[2rem_minmax(0,1fr)_auto_1rem] sm:gap-3 sm:px-3",
                  current ? "bg-muted" : "hover:bg-muted/60",
                )}
              >
                <span
                  className={cn(
                    "hidden size-8 place-items-center rounded-lg text-xs font-bold tabular-nums sm:grid",
                    current
                      ? "bg-volt text-volt-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="flex items-center gap-x-1 sm:gap-x-2">
                    <Button
                      aria-label={`${ex.name} details`}
                      aria-expanded={current}
                      aria-controls={current ? detailsId : undefined}
                      onClick={() => select(current ? null : i)}
                      className="min-w-0 text-left text-[15px] leading-snug font-semibold tracking-tight wrap-anywhere after:absolute after:inset-0 after:rounded-xl sm:text-base"
                    >
                      {ex.name}
                    </Button>
                    <ExerciseHelp id={ex.id} prescription={ex} compact />
                  </span>
                  <span className="text-xs leading-snug text-muted-foreground tabular-nums sm:text-sm">
                    {item.range}
                    <span className="max-sm:hidden">
                      {" "}
                      · {formatDuration(ex.rest)} rest
                    </span>
                  </span>
                </span>
                <span className="grid gap-0.5 text-right">
                  <strong className="text-sm tracking-tight tabular-nums sm:text-base">
                    {item.suggestion}
                  </strong>
                  {load !== null && (
                    <span className={cn(small, "text-[11px] sm:text-xs")}>
                      {wording.tag}
                    </span>
                  )}
                </span>
                <Icon
                  name="down"
                  size={16}
                  className={cn(
                    "text-muted-foreground",
                    current && "rotate-180",
                  )}
                />
              </div>
              {current && (
                <div id={detailsId}>
                  <Details item={item} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="mt-1 flex items-start gap-2 border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">
        <Icon name="timer" size={16} className="mt-0.5" />
        <p>
          <strong className="text-foreground">Warm up for 5 minutes.</strong>{" "}
          Follow with light practice sets. Keep 2–3 reps in reserve.
        </p>
      </div>
    </Card>
  );
}

export function LoggedList({ workout }: { workout: Workout }) {
  const { settings } = useAccount();
  return (
    <Card className={panel}>
      <h2 className={title}>Recorded sets</h2>
      <ul className="mt-2 divide-y divide-border">
        {workout.exercises.map((exercise, i) => (
          <li
            key={i}
            className="grid grid-cols-[1fr_auto] items-center gap-3 py-3"
          >
            <div>
              <p className="text-[15px] font-semibold">
                {exercise.prescription.name}
              </p>
              {setSummary(exercise, settings.units).map((line, j) => (
                <p
                  key={j}
                  className="mt-1 text-sm text-muted-foreground tabular-nums"
                >
                  {line}
                </p>
              ))}
            </div>
            <ExerciseHelp
              id={exercise.prescription.id}
              prescription={exercise.prescription}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
