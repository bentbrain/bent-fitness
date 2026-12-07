import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { useMotionAllowed } from "../ui/motion";
import { SectionHeading } from "./sections";

/**
 * The iPhone section: the Live Activity, Today widget, daily reminder and
 * Apple Health sync, each drawn the way iOS shows it. `action` is the beta
 * link, when the beta is open.
 */
export function IPhoneSection({ action }: { action?: ReactNode }) {
  return (
    <section
      aria-labelledby="iphone-heading"
      className="border-t border-border"
    >
      <div className="mx-auto grid max-w-page gap-8 px-gutter py-14 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading id="iphone-heading" eyebrow="iPhone">
            Timers, widgets, reminders and Apple Health.
          </SectionHeading>
          {action}
        </div>
        <ul className="m-0 grid list-none gap-x-5 gap-y-8 p-0 sm:grid-cols-2">
          <Tile
            name="Live Activity"
            text="Your next set and rest or hold countdown on the Lock Screen and in the Dynamic Island."
            label="Lock Screen Live Activity and Dynamic Island showing a 1:24 rest before Goblet squat, set 3 of 4, 22.5 kg for 8 to 10 reps"
            wallpaper="bg-radial-[120%_90%_at_20%_0%] from-wall-night-from via-wall-night-via to-wall-night-to"
          >
            <LiveActivity />
          </Tile>
          <Tile
            name="Today widget"
            text="Today's session, calories and protein on your Home Screen and Lock Screen."
            label="Home Screen Today widget showing Strength A planned, 6 exercises, about 45 minutes, with calorie and protein progress"
            wallpaper="bg-radial-[120%_90%_at_80%_0%] from-wall-sky-from via-wall-sky-via to-wall-sky-to"
          >
            <TodayWidget />
          </Tile>
          <Tile
            name="Reminders"
            text="A daily notification at the time you choose with what's planned for the day."
            label="iPhone notification reading Today: Strength A, 6 exercises, about 45 min"
            wallpaper="bg-radial-[120%_90%_at_30%_10%] from-wall-dusk-from via-wall-dusk-via to-wall-dusk-to"
          >
            <Reminder />
          </Tile>
          <Tile
            name="Apple Health"
            text="New weigh-ins and runs import from Apple Health in the background."
            label="Apple Health settings in Fitness: connected on this iPhone, last synced today at 7:02 am, one weigh-in and one run added"
            wallpaper="bg-ios-separator"
          >
            <HealthSettings />
          </Tile>
        </ul>
      </div>
    </section>
  );
}

function Tile({
  name,
  text,
  label,
  wallpaper,
  children,
}: {
  name: string;
  text: string;
  label: string;
  wallpaper: string;
  children: ReactNode;
}) {
  return (
    <li className="grid content-start gap-3">
      <div
        role="img"
        aria-label={label}
        className={cn(
          "grid h-[236px] content-center justify-items-center gap-2.5 overflow-hidden rounded-[18px] p-3.5 [font-family:-apple-system,system-ui,sans-serif]",
          wallpaper,
        )}
      >
        {children}
      </div>
      <div className="grid gap-1">
        <strong className="text-card-title">{name}</strong>
        <span className="text-meta text-muted-foreground">{text}</span>
      </div>
    </li>
  );
}

/** The rest countdown, looping from 1:30 while motion is allowed. */
function useRestCountdown(start: number) {
  const motion = useMotionAllowed();
  const [seconds, setSeconds] = useState(start);
  useEffect(() => {
    if (!motion) return;
    const ticker = setInterval(
      () => setSeconds((left) => (left <= 1 ? 90 : left - 1)),
      1000,
    );
    return () => clearInterval(ticker);
  }, [motion]);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function LiveActivity() {
  const rest = useRestCountdown(84);
  return (
    <div aria-hidden="true" className="contents">
      <div className="flex h-[30px] w-[150px] items-center justify-between rounded-full bg-watch-screen px-2.5 text-[12.5px] font-semibold text-volt tabular-nums">
        <span className="size-2.5 rounded-[3px] bg-session-a-bright" />
        {rest}
      </div>
      <div className="grid w-full max-w-[300px] gap-1.5 rounded-[20px] bg-ios-surface px-3.5 py-2.5 text-ios-label">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold">
          <span className="size-[9px] rounded-[3px] bg-session-a" />
          Strength A
          <span className="ml-auto font-normal text-ios-secondary tabular-nums">
            18:42
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-bold tracking-[-0.01em]">
              Next: Goblet squat
            </div>
            <div className="text-[11px] text-ios-secondary">
              Set 3 of 4 · 22.5 kg × 8–10 reps
            </div>
          </div>
          <div className="grid h-14 w-[92px] flex-none content-center justify-items-center rounded-[13px] bg-ios-label">
            <span className="text-[9.5px] font-semibold tracking-[0.04em] text-volt/80">
              REST
            </span>
            <b className="text-[28px] leading-none font-black text-volt tabular-nums">
              {rest}
            </b>
          </div>
        </div>
        <div className="flex h-[5px] gap-[3px]">
          {Array.from({ length: 16 }, (_, index) => (
            <span
              key={index}
              className={cn(
                "flex-1 rounded-full",
                index < 7 ? "bg-ios-label" : "bg-ios-track",
              )}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function WidgetAmount({
  label,
  value,
  fill,
}: {
  label: string;
  value: string;
  fill: string;
}) {
  return (
    <div className="grid gap-[3px]">
      <div className="flex justify-between text-[10px]">
        <span className="text-ios-secondary">{label}</span>
        <b className="font-semibold tabular-nums">{value}</b>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-ios-track">
        <span className={cn("block h-full rounded-full bg-ios-label", fill)} />
      </div>
    </div>
  );
}

function TodayWidget() {
  return (
    <div
      aria-hidden="true"
      className="grid size-[150px] grid-rows-[auto_1fr_auto] rounded-[24px] bg-ios-surface p-3.5 text-ios-label"
    >
      <div className="flex gap-[7px]">
        <span className="w-1 flex-none rounded-full bg-session-a" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <b className="text-[14px]">Strength A</b>
            <span className="size-[15px] flex-none rounded-full border-[1.8px] border-ios-label" />
          </div>
          <div className="mt-0.5 text-[10px] leading-[1.3] text-ios-secondary">
            6 exercises · about 45 min
          </div>
        </div>
      </div>
      <span />
      <div className="grid gap-[5px]">
        <WidgetAmount label="Calories" value="1125/2400 kcal" fill="w-[47%]" />
        <WidgetAmount label="Protein" value="57/120 g" fill="w-[47.5%]" />
      </div>
    </div>
  );
}

function Reminder() {
  return (
    <div aria-hidden="true" className="contents">
      <div className="text-center text-ios-surface">
        <div className="text-[12px] font-semibold opacity-85">
          Friday 4 December
        </div>
        <div className="text-[44px] leading-none font-bold tracking-[-0.02em]">
          6:30
        </div>
      </div>
      <div className="grid w-full max-w-[310px] grid-cols-[34px_1fr] items-center gap-2.5 rounded-[20px] bg-ios-banner px-3 py-2.5 text-[12.5px] text-ios-label backdrop-blur-xl">
        <span className="grid size-[34px] place-items-center rounded-lg bg-ios-label">
          <span className="size-4 rounded-[4px] bg-volt" />
        </span>
        <div>
          <div className="flex justify-between">
            <b>Today: Strength A</b>
            <span className="text-[11px] text-ios-banner-muted">now</span>
          </div>
          <div>6 exercises · about 45 min</div>
        </div>
      </div>
    </div>
  );
}

function HealthRow({
  label,
  value,
  link,
}: {
  label: string;
  value?: string;
  link?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex justify-between border-t-[0.5px] border-ios-separator px-2.5 py-[5px] first:border-t-0",
        link && "text-ios-link",
      )}
    >
      {label}
      {value && <span className="text-ios-tertiary">{value}</span>}
    </div>
  );
}

function HealthSettings() {
  const group = "overflow-hidden rounded-[10px] bg-ios-surface";
  const header = "px-2.5 text-[10px] text-ios-tertiary uppercase";
  return (
    <div
      aria-hidden="true"
      className="grid w-full max-w-[300px] gap-1 rounded-[14px] bg-ios-grouped p-2 text-[11.5px] text-ios-label"
    >
      <div className="px-1 pt-0.5 text-[15px] font-bold">Apple Health</div>
      <div className={header}>Connected on this iPhone</div>
      <div className={group}>
        <HealthRow label="Account" value="you@example.com" />
        <HealthRow label="Last sync" value="Today, 7:02 am" />
        <HealthRow label="Sync now" link />
      </div>
      <div className={header}>Weigh-ins</div>
      <div className={group}>
        <HealthRow label="added" value="1" />
      </div>
      <div className={header}>Runs</div>
      <div className={group}>
        <HealthRow label="added" value="1" />
      </div>
    </div>
  );
}
