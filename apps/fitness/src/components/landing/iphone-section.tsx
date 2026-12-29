import { useId } from "react";
import type { ReactNode } from "react";
import { designTokens } from "@bent/design-tokens";
import {
  ringArcPath,
  ringLaps,
  ringPoint,
} from "@bent/fitness-contracts/food-rings";
import { cn } from "@bent/ui/utils";
import { ringArcs } from "../ui/totals-ring";
import { SectionHeading } from "./sections";

/**
 * The iPhone section: the Live Activity, Today and Food widgets, workout reminder and
 * Apple Health sync, each drawn the way iOS shows it.
 */
export function IPhoneSection({ action }: { action?: ReactNode }) {
  return (
    <section
      id="iphone"
      aria-labelledby="iphone-heading"
      className="border-t border-border"
    >
      <div className="mx-auto grid max-w-landing gap-8 px-gutter py-14 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading id="iphone-heading" eyebrow="iPhone">
            See your next set on the Lock Screen.
          </SectionHeading>
          {action}
        </div>
        <ul className="m-0 grid list-none gap-x-5 gap-y-8 p-0 sm:grid-cols-2">
          <Tile
            name="Live Activity"
            text="Your next set and rest or hold countdown on the Lock Screen and in the expanded Dynamic Island."
            {...liveActivityArtwork}
          >
            <LiveActivity />
          </Tile>
          <Tile
            name="Today and Food widgets"
            text="Today's sessions and food on your Home Screen and Lock Screen, or a widget with just the nutrition rings you choose."
            label="Home Screen widgets for Friday 4. Today: a session ring with Strength A planned and Easy run done, 1125 of 2400 kcal and 57 of 120 g protein, and Strength A next, 1 of 2 done. Food: rings for calories, protein, carbs, fat and fibre"
            wallpaper="bg-radial-[120%_90%_at_80%_0%] from-wall-sky-from via-wall-sky-via to-wall-sky-to"
          >
            {/* Smaller where the tile is too narrow for both at full size. */}
            <div className="flex [zoom:0.72] gap-3 @min-[380px]:[zoom:1]">
              <TodayWidget />
              <FoodWidget />
            </div>
          </Tile>
          <Tile
            name="Reminders"
            text="A reminder at the time you choose with the day's planned workout, and on rest days if you want one. Another if you forget to finish a workout."
            label="iPhone notification reading Today: Strength A, 6 exercises, about 45 min"
            wallpaper="bg-radial-[120%_90%_at_30%_10%] from-wall-dusk-from via-wall-dusk-via to-wall-dusk-to"
          >
            <Reminder />
          </Tile>
          <Tile
            name="Apple Health"
            text="Sync nutrition, weigh-ins, runs and strength workouts both ways. Weigh-ins, runs and walks can import in the background."
            label="Apple Health settings in byo.fitness: connected on this iPhone, last synced today at 7:02 am, one weigh-in and one run added"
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
          "@container grid h-[236px] content-center justify-items-center gap-2.5 overflow-hidden rounded-[18px] p-3.5 [font-family:-apple-system,system-ui,sans-serif]",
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

export const liveActivityArtwork = {
  label:
    "Lock Screen Live Activity and Dynamic Island showing a 1:24 rest before Goblet squat, set 3 of 4, 22.5 kg for 8 to 10 reps",
  wallpaper:
    "bg-radial-[120%_90%_at_20%_0%] from-wall-night-from via-wall-night-via to-wall-night-to",
};

export function LiveActivity() {
  return (
    <div aria-hidden="true" className="contents">
      <div className="flex h-[30px] w-[150px] items-center justify-between rounded-full bg-watch-screen px-2.5 text-[12.5px] font-semibold text-volt tabular-nums">
        <span className="size-2.5 rounded-[3px] bg-session-a-bright" />
        1:24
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
              1:24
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

/**
 * A Food bar's fill on the widget's ink card: the shades `ringLaps` gives one
 * lap of the dark theme's ring colour faded from the widget's ink, from its
 * pale start to full colour at the tip, sampled as gradient stops the way the
 * widget samples them.
 */
function fadeStops(colour: string) {
  const { arcs } = ringLaps(1, {
    colour,
    fade: designTokens.widgetInk,
    mode: "dark",
  });
  return Array.from({ length: 9 }, (_, index) => {
    const fraction = index / 8;
    const arc = arcs[Math.round(fraction * (arcs.length - 1))];
    return { offset: fraction, colour: arc?.colour ?? colour };
  });
}

const kcalStops = fadeStops(designTokens.kcalDark);
const proteinStops = fadeStops(designTokens.proteinDark);

/** "1125/2400 kcal" over a bar to the target that fades pale to full colour. */
function WidgetFood({
  value,
  target,
  unit,
  fill,
  stops,
}: {
  value: string;
  target: string;
  unit: string;
  fill: string;
  stops: { offset: number; colour: string }[];
}) {
  const gradient = useId();
  return (
    <div className="grid gap-1">
      <div className="text-[11px] whitespace-nowrap text-ink-muted tabular-nums">
        <b className="text-[12px] font-bold text-ink-foreground">{value}</b>/
        {target} {unit}
      </div>
      <div className="h-[5px] overflow-hidden rounded-full bg-ink-foreground/10">
        <svg
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          className={cn("block h-full rounded-full", fill)}
        >
          <defs>
            <linearGradient id={gradient}>
              {stops.map((stop) => (
                <stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.colour}
                />
              ))}
            </linearGradient>
          </defs>
          <rect width="1" height="1" fill={`url(#${gradient})`} />
        </svg>
      </div>
    </div>
  );
}

/**
 * The widget's session ring, like the Week totals ring without the count:
 * one segment per session from 12 o'clock in the dark theme's session colour,
 * full once done and faint while planned.
 */
function WidgetRing() {
  const size = 48;
  const stroke = 8;
  const { radius, arcs } = ringArcs(2, size, stroke);
  const segments = [
    "stroke-session-a-bright opacity-30",
    "stroke-session-run-bright",
  ];
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      className="flex-none -rotate-90"
    >
      {segments.map((className, index) => (
        <circle
          key={className}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          strokeDasharray={arcs[index]?.dasharray}
          strokeDashoffset={arcs[index]?.dashoffset}
          className={className}
        />
      ))}
    </svg>
  );
}

/**
 * The Small Today widget on its ink card: the day in volt, the session ring
 * beside calories and protein, then the next session and how the day is going.
 */
function TodayWidget() {
  return (
    <div
      aria-hidden="true"
      className="grid size-[170px] grid-rows-[auto_1fr] gap-1.5 rounded-[22px] bg-widget-ink p-4"
    >
      <div className="text-[11px] leading-none font-bold tracking-[0.06em] text-volt">
        FRI 4
      </div>
      <div className="grid grid-rows-[auto_1fr_auto]">
        <div className="flex items-center gap-2">
          <WidgetRing />
          <div className="grid min-w-0 flex-1 gap-2">
            <WidgetFood
              value="1125"
              target="2400"
              unit="kcal"
              fill="w-[47%]"
              stops={kcalStops}
            />
            <WidgetFood
              value="57"
              target="120"
              unit="g"
              fill="w-[47.5%]"
              stops={proteinStops}
            />
          </div>
        </div>
        <span />
        <div className="grid gap-px">
          <b className="truncate text-[15px] leading-tight font-extrabold text-ink-foreground">
            Strength A
          </b>
          <span className="text-[11px] text-ink-muted">1 of 2 done</span>
        </div>
      </div>
    </div>
  );
}

const dial = { size: 138, scale: 138 / 200, gap: 4, width: 14.4 };

/** Each nutrient's share of its target and ring colour, calories outermost. */
const dialRings = [
  { ratio: 1125 / 2400, colour: designTokens.kcalDark },
  { ratio: 57 / 120, colour: designTokens.proteinDark },
  { ratio: 142 / 260, colour: designTokens.widgetCarbs },
  { ratio: 38 / 70, colour: designTokens.widgetFat },
  { ratio: 21 / 30, colour: designTokens.widgetFibre },
].map(({ ratio, colour }, index) => ({
  ...ringLaps(ratio, { colour, fade: designTokens.widgetInk, mode: "dark" }),
  key: colour,
  radius: (96 - dial.width / 2 - index * (dial.width + dial.gap)) * dial.scale,
}));

/**
 * The Small Food widget on its ink card: a ring for each nutrient in one
 * dial, spaced as the widget spaces five.
 */
function FoodWidget() {
  const centre = dial.size / 2;
  const width = dial.width * dial.scale;
  return (
    <div
      aria-hidden="true"
      className="grid size-[170px] place-items-center rounded-[22px] bg-widget-ink"
    >
      <svg
        width={dial.size}
        height={dial.size}
        viewBox={`0 0 ${dial.size} ${dial.size}`}
        fill="none"
      >
        {dialRings.map(({ key, radius, start, arcs, ends }) => (
          <g key={key} strokeWidth={width}>
            <circle
              cx={centre}
              cy={centre}
              r={radius}
              className="stroke-ink-foreground/10"
            />
            {[start, ...ends].map((cap) => {
              if (!cap) return null;
              const { x, y } = ringPoint(centre, radius, cap.angle);
              return (
                <circle
                  key={cap.angle}
                  cx={x}
                  cy={y}
                  r={width / 2}
                  fill={cap.colour}
                />
              );
            })}
            {/* Every third arc, drawn three times as long, is smooth at this size. */}
            {arcs.map((arc, index) =>
              index % 3 ? null : (
                <path
                  key={arc.from}
                  d={ringArcPath(
                    centre,
                    radius,
                    arc.from,
                    arcs[index + 2]?.to ?? arcs[arcs.length - 1]?.to ?? arc.to,
                  )}
                  stroke={arc.colour}
                />
              ),
            )}
          </g>
        ))}
      </svg>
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
