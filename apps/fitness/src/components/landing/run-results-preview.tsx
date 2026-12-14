import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { shareCopy } from "@bent/fitness-contracts/share";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";
import { Badge } from "../ui/badge";
import { RunMap } from "./run-map";
import { SectionHeading } from "./sections";

/** A synthetic tempo run's planned steps, in the app's words. */
const steps: {
  name: string;
  target: string;
  pace: string;
  kind: "easy" | "tempo" | "recover";
  onTarget: boolean;
}[] = [
  {
    name: "Warm-up",
    target: "2 km",
    pace: "5:55",
    kind: "easy",
    onTarget: true,
  },
  {
    name: "Tempo",
    target: "3 km",
    pace: "4:58",
    kind: "tempo",
    onTarget: true,
  },
  {
    name: "Recover",
    target: "3 min",
    pace: "6:00",
    kind: "recover",
    onTarget: true,
  },
  {
    name: "Tempo",
    target: "3 km",
    pace: "4:46",
    kind: "tempo",
    onTarget: false,
  },
  {
    name: "Cool-down",
    target: "1.7 km",
    pace: "6:00",
    kind: "easy",
    onTarget: true,
  },
];

/** Kilometre splits in minutes a kilometre. */
const splits = [5.92, 5.92, 4.97, 4.97, 4.97, 5.3, 4.77, 4.77, 4.85, 6.0];

const totals: [string, string][] = [
  ["10.2 km", "Distance"],
  ["54:14", "Time"],
  ["5:19 /km", "Average pace"],
  ["152 bpm", "Average heart rate"],
];

const swatch = {
  easy: "bg-session-other",
  tempo: "bg-run-tempo",
  recover: "bg-session-run",
} as const;

function paceFill(minutes: number) {
  if (minutes < 5.1) return "fill-pace-fast";
  if (minutes < 6) return "fill-pace-mid";
  return "fill-pace-slow";
}

/**
 * A link to the same example run further down the page, styled as the
 * finished run's readout.
 */
export function RunSummary({ className }: { className?: string }) {
  return (
    <a
      href="#run"
      aria-label="See run results for Tempo intervals"
      className={cn(
        "group grid min-w-0 gap-4 rounded-2xl border border-ink-foreground/15 bg-graphite/95 p-5 text-ink-foreground shadow-2xl backdrop-blur-lg transition-colors hover:border-volt/70",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 flex-none place-items-center rounded-full bg-volt text-volt-foreground">
          <Icon name="run" size={18} />
        </span>
        <span className="grid">
          <span className="font-mono text-[0.625rem] font-semibold tracking-[0.16em] text-ink-muted uppercase">
            Run results
          </span>
          <span className="font-semibold">Tempo intervals</span>
        </span>
        <Icon
          name="arrowRight"
          size={18}
          className="ml-auto -rotate-45 text-ink-muted transition-transform group-hover:text-volt motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
        />
      </div>
      <svg viewBox="0 0 300 44" aria-hidden="true" className="w-full text-volt">
        <defs>
          <linearGradient id="pace-fade" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".35" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M0 10H300M0 26H300M0 42H300"
          className="stroke-ink-foreground/15"
          strokeDasharray="3 4"
        />
        <path
          d="M0 36 5 33 9 35 15 30 18 32 24 30 29 33 34 28 39 30 44 27 49 31 53 30 57 32 62 17 65 19 69 13 72 16 77 12 80 15 85 10 90 13 93 11 98 14 104 10 110 14 114 9 118 13 124 11 129 15 132 13 137 16 142 10 147 12 152 30 156 33 161 28 165 30 171 11 175 14 179 8 184 12 189 7 195 10 199 7 204 11 211 5 215 9 219 6 224 12 229 7 235 11 240 8 244 11 249 9 253 17 258 31 263 28 269 35 273 30 277 32 283 28 288 32 293 29 300 33"
          fill="url(#pace-fade)"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex justify-between gap-3">
        {totals.slice(0, 3).map(([value, label]) => (
          <span key={label} className="grid gap-0.5">
            <strong className="font-mono text-lg leading-tight font-semibold tracking-tight tabular-nums">
              {value}
            </strong>
            <span className="text-xs text-ink-muted">{label}</span>
          </span>
        ))}
      </div>
    </a>
  );
}

/** The run results section, with a tempo run as the app shows it. */
export function RunResultsSection() {
  return (
    <section
      id="run"
      aria-labelledby="run-results-heading"
      className="mx-auto grid max-w-landing gap-8 px-gutter py-14 md:py-20"
    >
      <SectionHeading
        id="run-results-heading"
        eyebrow="Run results"
        lede="Record a planned run on Apple Watch. Turn on Apple Health sync and allow run details to compare each segment with your target in Progress. Drag across the charts to check your pace, heart rate and cadence."
      >
        Where did you pick up the pace?
      </SectionHeading>
      <figure className="m-0 grid gap-3">
        <div
          role="img"
          aria-label="Run results for a 10.2 km tempo run: route map coloured by pace, five planned steps with the second tempo faster than target, kilometre splits, and totals of 54:14 at 5:19 per kilometre with an average heart rate of 152 bpm, and buttons to edit, share or remove the run, with Flyover on the route map"
          className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
        >
          <div aria-hidden="true">
            <div className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-3">
              <div>
                <div className="text-card-title font-bold">Tempo intervals</div>
                <div className="text-meta text-muted-foreground">
                  Thu 3 Dec · 6:42 am
                </div>
              </div>
              <Badge variant="done">Done</Badge>
            </div>
            <div className="flex gap-2 px-4 pb-3">
              {["Edit run", shareCopy.share, "Remove"].map((label) => (
                <span
                  key={label}
                  className={cn(
                    "rounded-lg border border-border px-3 py-1 text-meta font-semibold",
                    label === "Remove" && "text-destructive",
                  )}
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="grid gap-4 px-4 pb-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <RouteMap />
              <div className="grid content-start gap-2.5">
                <span className="text-eyebrow text-muted-foreground uppercase">
                  {runResultsCopy.steps}
                </span>
                <ol className="m-0 grid list-none gap-2 p-0">
                  {steps.map((step, index) => (
                    <li
                      key={index}
                      className="flex items-center gap-2.5 text-[0.875rem]"
                    >
                      <span
                        className={cn(
                          "size-2.5 flex-none rounded-[3px]",
                          swatch[step.kind],
                        )}
                      />
                      <span className="min-w-0 flex-1 font-semibold">
                        {step.name}{" "}
                        <span className="font-medium text-muted-foreground">
                          {step.target}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          step.onTarget
                            ? "text-done-soft-foreground"
                            : "text-missed-soft-foreground",
                        )}
                      >
                        {step.pace} /km
                      </span>
                    </li>
                  ))}
                </ol>
                <span className="mt-2 text-eyebrow text-muted-foreground uppercase">
                  {runResultsCopy.splits}
                </span>
                <svg viewBox="0 0 240 60" className="h-[60px] w-full">
                  {splits.map((minutes, index) => {
                    const height = (7 - minutes) * 22;
                    return (
                      <rect
                        key={index}
                        x={index * 24 + 2}
                        y={60 - height}
                        width={18}
                        height={height}
                        rx={3}
                        className={paceFill(minutes)}
                      />
                    );
                  })}
                </svg>
              </div>
            </div>
            <dl className="m-0 grid grid-cols-2 border-t border-border md:grid-cols-4">
              {totals.map(([value, label], index) => (
                <div
                  key={label}
                  className={cn(
                    "grid gap-0.5 border-border px-4 py-3",
                    index % 2 === 1 && "border-l",
                    index >= 2 && "border-t md:border-t-0",
                    index === 2 && "md:border-l",
                  )}
                >
                  <dt className="row-start-2 text-meta text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="row-start-1 m-0 font-mono text-[1.0625rem] font-bold tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <figcaption className="text-meta text-muted-foreground">
          Review splits, planned steps and charts on the web or iPhone. The
          route map stays on your iPhone, where Flyover replays your run in 3D.
        </figcaption>
      </figure>
    </section>
  );
}

function RouteMap() {
  return (
    <div className="relative min-h-[200px] overflow-hidden rounded-xl bg-map-land">
      <RunMap className="absolute inset-0" />
      <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-[0.6875rem] font-semibold shadow-card">
        Slower
        <span className="h-1.5 w-14 rounded-full bg-linear-to-r from-pace-slow via-pace-mid to-pace-fast" />
        Faster
      </span>
      <span className="absolute right-2.5 bottom-2.5 rounded-full bg-ink px-3 py-1 text-[0.6875rem] font-semibold text-ink-foreground shadow-card">
        {shareCopy.flyover}
      </span>
    </div>
  );
}
