import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { shareCopy } from "@bent/fitness-contracts/share";
import { cn } from "@bent/ui/utils";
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

/** The run results section, with a tempo run as the app shows it. */
export function RunResultsSection() {
  return (
    <section
      aria-labelledby="run-results-heading"
      className="mx-auto grid max-w-page gap-6 px-gutter py-14 md:py-20"
    >
      <SectionHeading
        id="run-results-heading"
        eyebrow="Run results"
        lede="Finish a run on Apple Watch and it saves your planned segments to Apple Health. With Apple Health sync on and run details allowed, open the run from Progress to see the kilometre splits, segment results, and pace, heart rate and cadence charts that Apple Health has for it. Drag across the charts to read each one's value at any moment. Edit, share or remove the run on the same page, or open Flyover from the route map to replay the run in 3D on iPhone."
      >
        See how each segment of your run went.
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
          The route map stays on your iPhone. Splits, planned steps and charts
          show on both iPhone and the website.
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
