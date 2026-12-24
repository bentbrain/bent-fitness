import { useEffect, useRef, useState } from "react";
import { Button } from "@bent/ui/sdk/button";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import {
  finishCopy,
  finishPromptAt,
  nextSetClock,
  parseSetClock,
  setsLeft,
} from "@bent/fitness-contracts/finish";
import type { SetClock } from "@bent/fitness-contracts/finish";
import { setClockKey } from "../storage-keys";
import { Card } from "./ui/card";

function storedClock(owner: string) {
  try {
    return parseSetClock(window.localStorage.getItem(setClockKey(owner)));
  } catch {
    return null;
  }
}

/** When this workout's sets were last marked, kept on this device through reloads. */
export function useSetClock(
  owner: string,
  entry: RecordEntry & { data: Workout },
) {
  const [kept, setKept] = useState<SetClock | null>(() => storedClock(owner));
  const clock = nextSetClock(kept, entry);
  if (clock !== kept) setKept(clock);
  useEffect(() => {
    try {
      window.localStorage.setItem(setClockKey(owner), JSON.stringify(clock));
    } catch {
      // The clock still counts until the page closes.
    }
  }, [owner, clock]);
  return {
    clock,
    keepTraining: () => setKept({ ...clock, quiet: true }),
  };
}

/** Whether the workout has sat long enough to ask whether it's finished. */
export function useFinishPrompt(workout: Workout, clock: SetClock) {
  const at = finishPromptAt(workout, clock);
  const [passed, setPassed] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return;
    const check = () => {
      if (Date.now() >= at) setPassed(at);
    };
    const timer = setTimeout(check, Math.max(0, at - Date.now()));
    // A sleeping laptop or phone holds timers back.
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [at]);
  return at !== null && passed === at;
}

/**
 * Asks whether a quiet workout is finished, offering the last set's time as
 * its end. `focus` moves to it when Finish opened the question.
 */
export function FinishPrompt({
  workout,
  time,
  focus,
  onFinishEarlier,
  onFinishNow,
  onKeepTraining,
}: {
  workout: Workout;
  /** The last set's time of day. */
  time: string;
  focus: boolean;
  onFinishEarlier: (source?: string) => void;
  onFinishNow: (source?: string) => void;
  onKeepTraining: () => void;
}) {
  const earlier = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) earlier.current?.querySelector("button")?.focus();
  }, [focus]);
  const { title, body } = finishCopy.prompt(workout, time);
  return (
    <Card
      data-slot="finish-prompt"
      role="group"
      aria-labelledby="finish-prompt-title"
      className="gap-3 p-4 max-lg:shadow-lift"
    >
      <div className="grid gap-1">
        <h2 id="finish-prompt-title" className="m-0 text-base font-bold">
          {title}
        </h2>
        <p className="m-0 text-sm text-secondary-foreground">{body}</p>
      </div>
      <div ref={earlier} className="flex flex-wrap gap-2">
        <Button
          appearance="primary"
          className="flex-1 whitespace-nowrap"
          onClick={(_event, details) => onFinishEarlier(details.source)}
        >
          {finishCopy.finishAt(time)}
        </Button>
        {setsLeft(workout) === 0 && (
          <Button
            appearance="outline"
            className="whitespace-nowrap"
            onClick={(_event, details) => onFinishNow(details.source)}
          >
            {finishCopy.finishNow}
          </Button>
        )}
        <Button
          appearance="ghost"
          className="flex-1 whitespace-nowrap"
          onClick={onKeepTraining}
        >
          {finishCopy.stillTraining}
        </Button>
      </div>
    </Card>
  );
}
