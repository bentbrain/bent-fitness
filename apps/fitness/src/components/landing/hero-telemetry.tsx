import { useEffect, useId, useState } from "react";
import { cn } from "@bent/ui/utils";
import { useMotionAllowed } from "../ui/motion";
import { BounceShapes, bouncePoses } from "./bounce";

/**
 * The Apple Watch run screen's figures: segment 3 of 6, a tempo at
 * 4:58 /km with 1.42 km left of the segment, 31:12 into the run.
 */
const start = { seconds: 31 * 60 + 12, left: 1.42 };
/** Bounce's size on the panel, against the rig's drawing. */
const scale = 0.72;
const secondsPerKm = 4 * 60 + 58;
/** The seconds the segment's last 1.42 km take at that pace. */
const segmentSeconds = Math.round(start.left * secondsPerKm);

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Seconds into the segment, counting once a second while motion is
 * welcome and starting the segment again when it ends. Without motion the
 * readouts stay on the Watch screen's figures.
 */
function useSegmentClock(motion: boolean) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!motion) {
      setElapsed(0);
      return;
    }
    const ticker = setInterval(
      () => setElapsed((seconds) => (seconds + 1) % segmentSeconds),
      1000,
    );
    return () => clearInterval(ticker);
  }, [motion]);
  return elapsed;
}

/** An L-shaped viewfinder mark in one corner of the panel. */
function Corner({ className }: { className: string }) {
  return (
    <span
      className={cn("absolute size-4 border-graphite/55", className)}
      aria-hidden="true"
    />
  );
}

function Readout({
  value,
  unit,
  label,
  className,
}: {
  value: string;
  unit: string;
  label: string;
  className?: string;
}) {
  return (
    <span className={cn("grid gap-0.5", className)}>
      <span className="font-mono text-[0.625rem] font-semibold tracking-[0.16em] text-graphite/65 uppercase">
        {label}
      </span>
      <span className="font-mono leading-none font-semibold tracking-[-0.04em] tabular-nums">
        {value}
        <span className="ml-1 text-[0.45em] tracking-normal text-graphite/70">
          {unit}
        </span>
      </span>
    </span>
  );
}

/**
 * The hero's artwork: Bounce mid-stride on a cyan panel, framed like a
 * workout readout with the Watch run screen's figures. The track and
 * Bounce move, and the clock counts, only while motion is welcome.
 * Decorative: the page's text describes the app.
 */
export function HeroTelemetry({ className }: { className?: string }) {
  const motion = useMotionAllowed();
  const elapsed = useSegmentClock(motion);
  const grid = useId();
  const left = Math.max(0, start.left - elapsed / secondsPerKm);
  const runner = bouncePoses.run;
  return (
    <div
      data-slot="hero-telemetry"
      aria-hidden="true"
      className={cn(
        "relative isolate aspect-[6/5] w-full overflow-hidden rounded-[28px] bg-volt text-graphite shadow-2xl shadow-volt/20",
        className,
      )}
    >
      <svg
        viewBox="0 0 600 500"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 -z-10 size-full"
      >
        <defs>
          <pattern
            id={grid}
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M40 0H0V40"
              fill="none"
              className="stroke-graphite/10"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="600" height="500" fill={`url(#${grid})`} />
        {/* Lanes that slide back under Bounce's feet. */}
        {[418, 448, 478].map((y, index) => (
          <line
            key={y}
            x1="0"
            x2="600"
            y1={y}
            y2={y}
            strokeWidth={index === 0 ? 3 : 2}
            strokeDasharray={index === 0 ? "60 22" : "28 18"}
            className={
              index === 0 ? "stroke-graphite/45" : "stroke-graphite/20"
            }
          >
            {motion && (
              <animate
                attributeName="stroke-dashoffset"
                from="0"
                to={index === 0 ? 82 : 46}
                dur={`${0.34 + index * 0.08}s`}
                repeatCount="indefinite"
              />
            )}
          </line>
        ))}
        <ellipse cx="384" cy="412" rx="124" ry="8" className="fill-graphite/20">
          {motion && (
            <animate
              attributeName="rx"
              values="124;100;124"
              dur="0.44s"
              repeatCount="indefinite"
            />
          )}
        </ellipse>
        {/* Speed lines trailing behind. */}
        {[
          [84, 236, 112],
          [40, 290, 120],
          [96, 344, 80],
        ].map(([x, y, length], index) => (
          <line
            key={y}
            x1={x}
            x2={(x ?? 0) + (length ?? 0)}
            y1={y}
            y2={y}
            strokeWidth="9"
            strokeLinecap="round"
            className="stroke-graphite"
          >
            {motion && (
              <>
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  values="18 0;-26 0"
                  dur="0.66s"
                  begin={`${index * 0.22}s`}
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0;1;0"
                  dur="0.66s"
                  begin={`${index * 0.22}s`}
                  repeatCount="indefinite"
                />
              </>
            )}
          </line>
        ))}
        <g
          transform={`translate(${384 - (runner.width * scale) / 2} ${410 - runner.height * scale})`}
        >
          <g>
            {motion && (
              <animateTransform
                attributeName="transform"
                type="translate"
                values="0 0;0 -14;0 0"
                keyTimes="0;0.5;1"
                calcMode="spline"
                keySplines="0.3 0 0.4 1;0.6 0 0.7 1"
                dur="0.44s"
                repeatCount="indefinite"
              />
            )}
            <g transform={`scale(${scale})`}>
              <BounceShapes pose="run" />
            </g>
          </g>
        </g>
      </svg>
      <Corner className="top-3 left-3 border-t-2 border-l-2" />
      <Corner className="top-3 right-3 border-t-2 border-r-2" />
      <Corner className="bottom-3 left-3 border-b-2 border-l-2" />
      <Corner className="right-3 bottom-3 border-r-2 border-b-2" />
      <div className="absolute inset-x-6 top-6 flex items-start justify-between gap-4 sm:inset-x-8 sm:top-8">
        <div className="grid gap-3">
          <span className="flex items-center gap-2 font-mono text-[0.6875rem] font-semibold tracking-[0.16em] uppercase">
            <span className="size-2 rounded-full bg-graphite motion-safe:animate-beat" />
            Tempo · 3/6
          </span>
          <Readout
            label="Pace"
            value="4:58"
            unit="/km"
            className="text-[length:clamp(2.25rem,7vw,3.5rem)]"
          />
        </div>
        <div className="grid justify-items-end gap-3 text-right">
          <span className="font-mono text-[0.8125rem] font-semibold tabular-nums">
            {clock(start.seconds + elapsed)}
          </span>
          <Readout
            label="Left"
            value={left.toFixed(2)}
            unit="km"
            className="justify-items-end text-[length:clamp(1.25rem,3.4vw,1.75rem)]"
          />
        </div>
      </div>
    </div>
  );
}
