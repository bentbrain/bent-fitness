import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, Toggle } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";
import { useMotionAllowed } from "../ui/motion";
import { SectionHeading, TickList } from "./sections";

type WatchMode = "strength" | "run";

const strengthLede =
  "Start or resume today's strength workout from your wrist. Tap the set to adjust weight or reps with the minus and plus buttons. Tap Done to start your rest.";
const strengthPoints = [
  "Start timed holds and follow rest countdowns on your wrist",
  "Heart rate and active energy saved to Apple Health",
  "Today's plan, calories and protein on the Watch home screen",
];
const strengthNote = "Keep your paired iPhone within reach so each set saves.";
const runLede =
  "Plan a run in steps, then start it on Apple Watch even when iPhone is out of reach. Pause halfway tracking for a detour and resume it when you rejoin your route.";
/**
 * What the Watch says aloud, word for word, from RunPlan.Step.instruction,
 * RunSplits and the pace feedback in the Watch app.
 */
const runCues: [string, string][] = [
  [
    "Before tempo",
    "Next: Tempo. 2000 metres. Aim for 4 minutes 50 seconds to 5 minutes 5 seconds per kilometre.",
  ],
  ["Kilometre 6", "6 kilometres at 4 minutes 58 seconds per kilometre."],
  ["Pace check", "You're on pace."],
  ["Halfway", "Halfway. Turn around here if you're retracing your route."],
];
const runNote =
  "Apple Watch taps for kilometre splits and step changes. With Voice on, the cues play through headphones or other Bluetooth audio connected to iPhone, or on Apple Watch. Mute announcements on Apple Watch in Settings to hear them only from iPhone while it's in reach.";

const watchLabel: Record<WatchMode, string> = {
  strength:
    "Apple Watch logging set 3 of 4 for Goblet squat at 22.5 kg, then counting down the rest before set 4",
  run: "Apple Watch during a structured run, on Tempo, segment 3 of 6, with 1.42 km left at 4:58 per kilometre",
};

/** The Apple Watch section: strength logging and spoken run cues. */
export function WatchSection() {
  const [mode, setMode] = useState<WatchMode>("strength");
  const motion = useMotionAllowed();
  // The visitor's own choice wins; until they make one, the strength demo
  // plays while motion is welcome. Turning motion off pauses it, and it
  // stays paused until the visitor plays it again.
  const [choice, setChoice] = useState<"auto" | "play" | "pause">("auto");
  const playing = choice === "play" || (choice === "auto" && motion);
  const hadMotion = useRef(motion);
  useEffect(() => {
    if (hadMotion.current && !motion) setChoice("pause");
    hadMotion.current = motion;
  }, [motion]);
  return (
    <section
      id="watch"
      aria-labelledby="watch-heading"
      className="border-t border-ink-foreground/10 bg-graphite text-ink-foreground"
    >
      <div className="mx-auto grid max-w-landing gap-8 px-gutter py-14 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading id="watch-heading" eyebrow="Apple Watch" tone="ink">
            Sets on your wrist.
            <br />
            Cues in your ear.
          </SectionHeading>
          <div
            role="group"
            aria-label="Apple Watch workout type"
            className="inline-flex rounded-full border border-ink-foreground/15 bg-ink-foreground/8 p-[3px]"
          >
            {(["strength", "run"] as const).map((option) => (
              <Toggle
                key={option}
                pressed={mode === option}
                onPressedChange={(pressed) => {
                  if (!pressed) return;
                  setMode(option);
                }}
                className="h-10 rounded-full px-5 text-[0.9375rem] font-semibold text-ink-muted transition-colors hover:text-ink-foreground aria-pressed:bg-volt aria-pressed:text-volt-foreground"
              >
                {option === "strength" ? "Strength" : "Run"}
              </Toggle>
            ))}
          </div>
        </div>
        <div className="grid items-center gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-12">
          <div className="grid justify-items-center gap-6 rounded-3xl bg-radial from-ink-foreground/12 to-transparent py-4 md:py-10">
            <Watch label={watchLabel[mode]}>
              {mode === "strength" ? (
                <StrengthScreens playing={playing} />
              ) : (
                <RunScreen />
              )}
            </Watch>
            {/* Kept in place on Run, so the section doesn't shift. */}
            <Button
              onClick={() => setChoice(playing ? "pause" : "play")}
              className={cn(
                "h-10 rounded-full border-[1.5px] border-ink-foreground/30 px-4 text-[0.8125rem] font-semibold text-ink-foreground",
                mode === "run" && "invisible",
              )}
            >
              {playing ? "Pause demo" : "Play demo"}
            </Button>
          </div>
          <div className="grid">
            <div
              aria-hidden="true"
              className="invisible hidden [grid-area:1/1] md:block"
            >
              <StrengthSide />
            </div>
            <div
              aria-hidden="true"
              className="invisible hidden [grid-area:1/1] md:block"
            >
              <RunSide shown={runCues.length} />
            </div>
            <div className="self-center [grid-area:1/1]">
              {mode === "strength" ? <StrengthSide /> : <LiveRunSide />}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Lede({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 max-w-[34rem] text-[1.0625rem] leading-relaxed text-ink-foreground/80">
      {children}
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[0.8125rem] text-ink-muted">{children}</p>;
}

function StrengthSide() {
  return (
    <div className="grid gap-5">
      <Lede>{strengthLede}</Lede>
      <TickList items={strengthPoints} />
      <Note>{strengthNote}</Note>
    </div>
  );
}

function LiveRunSide() {
  const motion = useMotionAllowed();
  const [shown, setShown] = useState(motion ? 0 : runCues.length);
  useEffect(() => {
    if (!motion) {
      setShown(runCues.length);
      return;
    }
    setShown(0);
    const timers = runCues.map((_, index) =>
      setTimeout(() => setShown(index + 1), 300 + index * 1500),
    );
    return () => timers.forEach(clearTimeout);
  }, [motion]);
  return <RunSide shown={shown} />;
}

function RunSide({ shown }: { shown: number }) {
  return (
    <div className="grid gap-5">
      <Lede>{runLede}</Lede>
      <ul aria-label="Spoken cues" className="m-0 grid list-none gap-3 p-0">
        {runCues.map(([moment, cue], index) => (
          <li
            key={moment}
            className={cn(
              "flex items-start gap-3 transition-[opacity,translate] duration-400",
              index < shown ? "opacity-100" : "translate-y-1.5 opacity-0",
            )}
          >
            <span className="grid size-8 flex-none place-items-center rounded-full bg-volt text-volt-foreground">
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M3 6h2.5L9 3v10L5.5 10H3z" fill="currentColor" />
                <path d="M11.5 5.5a3.5 3.5 0 010 5M13.5 3.5a6.5 6.5 0 010 9" />
              </svg>
            </span>
            <span className="grid gap-1 rounded-2xl rounded-bl-[5px] border border-ink-foreground/15 bg-ink-foreground/8 px-3.5 py-2.5 text-[0.9375rem]">
              <span className="text-[0.6875rem] font-bold tracking-[0.06em] text-ink-muted uppercase">
                {moment}
              </span>
              “{cue}”
            </span>
          </li>
        ))}
      </ul>
      <Note>{runNote}</Note>
    </div>
  );
}

/** An Apple Watch case with a black watchOS screen. */
function Watch({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="relative mx-auto h-[244px] w-[200px] rounded-[54px] bg-watch-case p-2.5 shadow-watch"
    >
      <span className="absolute top-[62px] -right-[7px] h-[34px] w-[7px] rounded-r-[4px] bg-watch-edge" />
      <div
        aria-hidden="true"
        className="grid size-full content-start gap-1 overflow-hidden rounded-[44px] bg-watch-screen px-[13px] pt-[13px] pb-2.5 [font-family:ui-rounded,-apple-system,system-ui,sans-serif] text-[12px] text-watch-label"
      >
        {children}
      </div>
    </div>
  );
}

const secondary = "text-watch-secondary";

function Adjuster({ value, unit }: { value: string; unit: string }) {
  const button =
    "grid h-[30px] place-items-center rounded-[10px] bg-watch-control text-[16px] font-bold";
  return (
    <div className="grid grid-cols-[30px_1fr_30px] items-center gap-[3px]">
      <span className={button}>−</span>
      <div className="text-center">
        <b className="block text-[15px] leading-[1.1] tabular-nums">{value}</b>
        <small className={cn("block text-[9px]", secondary)}>{unit}</small>
      </div>
      <span className={button}>+</span>
    </div>
  );
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Set 3 on a loop while playing: the reps go up to 10, Done is tapped and the
 * rest countdown runs, then the set starts again. Pausing holds the screen
 * showing, and playing again starts the set over.
 */
function StrengthScreens({ playing }: { playing: boolean }) {
  const [round, setRound] = useState(0);
  const [reps, setReps] = useState(10);
  const [editing, setEditing] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!playing) return;
    setReps(9);
    setEditing(false);
    setPressed(false);
    setRestEnd(null);
    const timers = [
      setTimeout(() => setEditing(true), 1300),
      setTimeout(() => setReps(10), 2200),
      setTimeout(() => setEditing(false), 3100),
      setTimeout(() => setPressed(true), 4200),
      setTimeout(() => {
        setNow(Date.now());
        setRestEnd(Date.now() + 90_000);
      }, 4500),
      setTimeout(() => setRound((count) => count + 1), 10000),
    ];
    return () => timers.forEach(clearTimeout);
  }, [playing, round]);

  // One ticker for the countdown, measured against a fixed end so it never
  // drifts or doubles up.
  useEffect(() => {
    if (restEnd === null || !playing) return;
    const ticker = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(ticker);
  }, [restEnd, playing]);

  if (restEnd !== null) {
    const left = Math.max(0, Math.ceil((restEnd - now) / 1000));
    return (
      <>
        <div className="rounded-xl border border-watch-panel-border bg-watch-panel px-[9px] py-1">
          <span className="block text-[10px] font-semibold text-volt/80">
            Rest
          </span>
          <b className="block text-[36px] leading-[1.05] font-extrabold text-volt tabular-nums">
            {clock(left)}
          </b>
        </div>
        <div className="text-[13px] font-semibold">Next: Goblet squat</div>
        <div className={cn("-mt-1 text-[10.5px]", secondary)}>Set 4 of 4</div>
        <div className="mt-0.5 grid h-9 place-items-center rounded-full bg-volt text-[12.5px] font-semibold text-watch-panel">
          Skip rest
        </div>
      </>
    );
  }
  if (editing)
    return (
      <>
        <div className="mt-2 text-center text-[14px] font-bold">
          Goblet squat
        </div>
        <Adjuster value="22.5" unit="kg / dumbbell" />
        <Adjuster value={String(reps)} unit="Reps" />
        <div className="mt-1 grid h-8 place-items-center rounded-full bg-watch-control font-semibold">
          Back to set
        </div>
      </>
    );
  return (
    <>
      <div className="mt-1 text-[11px] font-semibold text-volt">Set 3 of 4</div>
      <div className="text-[15px] font-bold">Goblet squat</div>
      <div className="my-0.5 flex items-center justify-between rounded-xl bg-watch-control px-2.5 py-1.5">
        <div className="grid tabular-nums">
          <span className={cn("text-[11px] font-medium", secondary)}>
            22.5 kg / dumbbell
          </span>
          <b className="text-[18px] leading-tight">{reps} reps</b>
        </div>
        <Icon name="pencil" size={14} />
      </div>
      <div
        className={cn(
          "grid h-9 place-items-center rounded-full bg-volt text-[12.5px] font-semibold text-watch-panel motion-safe:transition-transform motion-safe:duration-150",
          pressed && "scale-[0.92]",
        )}
      >
        Done
      </div>
      <div className={cn("mt-1 text-center text-[11px]", secondary)}>
        Skip set
      </div>
    </>
  );
}

function RunScreen() {
  const big = "text-[20px] font-semibold tabular-nums";
  const unit = "text-[11px] font-semibold text-watch-secondary";
  return (
    <>
      <div className="mt-1 flex justify-between text-[13px] font-semibold">
        <span className="text-volt">Tempo</span>
        <span className={secondary}>3/6</span>
      </div>
      <div className="mt-1 flex items-baseline gap-[3px]">
        <b className="text-[40px] leading-none font-semibold tabular-nums">
          1.42
        </b>
        <span className={cn("text-[13px] font-semibold", secondary)}>
          km left
        </span>
      </div>
      <div className="mt-0.5 flex items-baseline justify-between">
        <span className="text-watch-on-pace">
          <b className={big}>4:58</b>
          <span className={unit}> /km</span>
        </span>
        <span>
          <b className={big}>6.58</b>
          <span className={unit}> km</span>
        </span>
      </div>
      <div className="flex justify-between text-[11.5px] font-medium">
        <span className={cn("tabular-nums", secondary)}>31:12</span>
        <span className="text-watch-on-pace">You're on pace.</span>
      </div>
      <div className="mt-[5px] grid grid-cols-2 gap-[5px]">
        <span className="grid h-[38px] place-items-center rounded-full bg-watch-pause text-watch-panel">
          <svg viewBox="0 0 16 16" className="size-4 fill-current">
            <rect x="3" y="2" width="3.5" height="12" rx="1" />
            <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
          </svg>
        </span>
        <span className="grid h-[38px] place-items-center rounded-full bg-watch-panel-border text-watch-label">
          <svg viewBox="0 0 18 16" className="h-4 w-[18px] fill-current">
            <path d="M2 2.5v11l8-5.5zM9 2.5v11l6.5-5.5z" />
            <rect x="15" y="2" width="2" height="12" rx="1" />
          </svg>
        </span>
      </div>
    </>
  );
}
