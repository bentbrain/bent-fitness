import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { designTokens } from "@bent/design-tokens";
import {
  foodRingTracks,
  ringArcPath,
  ringFillAt,
  ringFillDuration,
  ringLaps,
  ringPoint,
} from "@bent/fitness-contracts/food-rings";
import type { TargetStatus } from "@bent/fitness-contracts/food-rings";
import { cn } from "@bent/ui/utils";

/**
 * Food's day totals: the calorie and protein rings, and the amount, target
 * and note beside them. Food and the landing page's Breakfast story both
 * draw them from here.
 */

/** Whether the Food rings have filled once since the page loaded. */
let ringsFilled = false;

/**
 * Milliseconds since the Food rings started filling, or Infinity once they
 * have. They fill once a page load, and draw complete with reduced motion
 * or when `fill` is off.
 */
function useFillClock(duration: number, fill: boolean) {
  const [elapsed, setElapsed] = useState(ringsFilled || !fill ? Infinity : 0);
  useEffect(() => {
    if (ringsFilled || !fill) return;
    ringsFilled = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setElapsed(Infinity);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (now - start >= duration) return setElapsed(Infinity);
      setElapsed(now - start);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      setElapsed(Infinity);
    };
  }, [duration, fill]);
  return elapsed;
}

/** A Food ring's colour, named as its design token. */
type RingColour = "kcal" | "kcalOver" | "protein" | "proteinReached";

/** A ring piece's light and dark colours, which the theme chooses between. */
function themed(light: string | undefined, dark: string | undefined) {
  return { "--ring-light": light, "--ring-dark": dark } as CSSProperties;
}

const ringStroke = "stroke-(--ring-light) dark:stroke-(--ring-dark)";
const ringFill = "fill-(--ring-light) dark:fill-(--ring-dark)";

/**
 * One ring from 12 o'clock over its faint track. Each lap fades from a pale
 * start to full colour at its round end, and laps blend where they overlap:
 * multiplied in light mode and screened in dark mode. The colours come from
 * `ringLaps` for both themes, so the iPhone draws the same ones. Four laps at
 * most; the legend carries anything beyond.
 */
function LapRing({
  radius,
  width,
  ratio,
  colour,
}: {
  radius: number;
  width: number;
  ratio: number;
  colour: RingColour;
}) {
  const laps = useMemo(
    () => ({
      light: ringLaps(ratio, {
        colour: designTokens[`${colour}Light`],
        fade: designTokens.ringFadeLight,
        mode: "light",
      }),
      dark: ringLaps(ratio, {
        colour: designTokens[`${colour}Dark`],
        fade: designTokens.ringFadeDark,
        mode: "dark",
      }),
    }),
    [ratio, colour],
  );
  const c = ringSize / 2;
  const { light, dark } = laps;
  const start = light.start && ringPoint(c, radius, light.start.angle);
  return (
    <>
      <circle
        cx={c}
        cy={c}
        r={radius}
        fill="none"
        strokeWidth={width}
        className="stroke-muted"
      />
      {light.start && start && (
        <circle
          cx={start.x}
          cy={start.y}
          r={width / 2}
          className={ringFill}
          // eslint-disable-next-line fitness/no-inline-style -- Each piece's colour depends on the day's total, known only at runtime.
          style={themed(light.start.colour, dark.start?.colour)}
        />
      )}
      {light.arcs.map((arc, index) => (
        <path
          key={index}
          d={ringArcPath(c, radius, arc.from, arc.to)}
          fill="none"
          strokeWidth={width}
          className={ringStroke}
          // eslint-disable-next-line fitness/no-inline-style -- Each piece's colour depends on the day's total, known only at runtime.
          style={themed(arc.colour, dark.arcs[index]?.colour)}
        />
      ))}
      {light.ends.map((end, index) => {
        const { x, y } = ringPoint(c, radius, end.angle);
        return (
          <circle
            key={index}
            cx={x}
            cy={y}
            r={width / 2}
            className={ringFill}
            // eslint-disable-next-line fitness/no-inline-style -- Each piece's colour depends on the day's total, known only at runtime.
            style={themed(end.colour, dark.ends[index]?.colour)}
          />
        );
      })}
    </>
  );
}

const ringSize = 180;
const ringTracks = foodRingTracks(ringSize);

/** Small text in a shade of each ring's colour that meets 4.5:1. */
const ringText: Record<RingColour, string> = {
  kcal: "text-kcal-text",
  kcalOver: "text-kcal-over-text",
  protein: "text-protein",
  proteinReached: "text-protein-reached",
};
/** Legend marks in each ring's colour. */
const ringMark: Record<RingColour, string> = {
  kcal: "bg-kcal",
  kcalOver: "bg-kcal-over",
  protein: "bg-protein",
  proteinReached: "bg-protein-reached",
};

/** The calorie ring's colour: blue up to the target, rose once over it. */
function kcalColour(status: TargetStatus): RingColour {
  return status.state === "over" ? "kcalOver" : "kcal";
}

/** The protein ring's colour: green, a brighter green in dark mode once reached. */
function proteinColour(status: TargetStatus): RingColour {
  return status.state === "under" ? "protein" : "proteinReached";
}

/**
 * Calories (outer ring) and protein (inner ring) against the day's
 * targets. Past a target a ring laps over itself; the legend says how
 * far. Calories are blue up to the target and rose once over it; protein is
 * green. The meters beside it carry the values for screen readers, so the
 * rings are hidden from them. With `fill` off they draw complete at once.
 */
export function FoodRings({
  calorieStatus,
  proteinStatus,
  fill = true,
  className,
}: {
  calorieStatus: TargetStatus;
  proteinStatus: TargetStatus;
  fill?: boolean;
  className?: string;
}) {
  const elapsed = useFillClock(
    Math.max(
      ringFillDuration(calorieStatus.ratio),
      ringFillDuration(proteinStatus.ratio),
    ),
    fill,
  );
  // Colours follow the final totals, so a ring never changes colour as it fills.
  const kcal = kcalColour(calorieStatus);
  return (
    <div
      data-slot="food-rings"
      className={cn(
        "relative grid size-40 flex-none place-items-center lg:size-[11.25rem]",
        className,
      )}
      aria-hidden="true"
    >
      <svg
        viewBox={`0 0 ${ringSize} ${ringSize}`}
        className="absolute inset-0 size-full"
        focusable="false"
      >
        <LapRing
          {...ringTracks.outer}
          ratio={ringFillAt(calorieStatus.ratio, elapsed)}
          colour={kcal}
        />
        <LapRing
          {...ringTracks.inner}
          ratio={ringFillAt(proteinStatus.ratio, elapsed)}
          colour={proteinColour(proteinStatus)}
        />
      </svg>
    </div>
  );
}

/** The words each total goes by beside the rings. */
const totalNames = {
  calories: { name: "kcal", colour: kcalColour, slot: "food-calories-note" },
  protein: {
    name: "Protein · g",
    colour: proteinColour,
    slot: "food-protein-note",
  },
} as const;

/**
 * One total beside the rings: a mark in its ring's colour and its name, the
 * day's amount over the target, and a note such as "1390 kcal left". Food
 * wraps it in a meter that reads it to screen readers.
 */
export function FoodTotal({
  nutrient,
  value,
  target,
  status,
}: {
  nutrient: keyof typeof totalNames;
  value: number;
  target: number;
  status: TargetStatus;
}) {
  const { name, colour, slot } = totalNames[nutrient];
  const ring = colour(status);
  return (
    <>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <i className={cn("h-1.5 w-4 rounded-full", ringMark[ring])} />
        {name}
      </span>
      <span
        className={cn(
          "font-mono text-lg font-semibold tabular-nums",
          ringText[ring],
        )}
      >
        {Math.round(value)}{" "}
        <span className="text-sm font-normal text-muted-foreground">
          / {target}
        </span>
      </span>
      <span
        data-slot={slot}
        className={cn("text-xs font-semibold", ringText[ring])}
      >
        {status.note}
      </span>
    </>
  );
}
