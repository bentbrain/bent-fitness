import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@bent/ui/sdk/button";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import {
  formatRunClock,
  formatRunSummaryStats,
  runStepDetail,
  runTimeline,
  runZoneLabels,
} from "@bent/fitness-contracts/running";
import type {
  RunEffortZone,
  RunTimeline as RunTimelineModel,
  RunTimelineSegment,
  StructuredRun,
} from "@bent/fitness-contracts/running";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { onInk } from "./ui/tone";

/** Each run effort zone's fill, for timeline segments, dots and bars. */
export const runZoneFill: Record<RunEffortZone, string> = {
  warmup: "bg-run-warmup",
  recovery: "bg-run-recovery",
  easy: "bg-run-easy",
  tempo: "bg-run-tempo",
  fast: "bg-run-fast",
  other: "bg-run-other",
};

/** A small square in a zone's colour, beside the zone's name. */
function RunZoneDot({
  zone,
  className,
}: {
  zone: RunEffortZone;
  className?: string;
}) {
  return (
    <i
      data-slot="run-zone-dot"
      aria-hidden="true"
      className={cn(
        "inline-block size-2.5 flex-none rounded-[3px]",
        runZoneFill[zone],
        className,
      )}
    />
  );
}

/** The effort zones a run uses, with their names. */
export function RunZoneLegend({
  zones,
  className,
}: {
  zones: readonly RunEffortZone[];
  className?: string;
}) {
  return (
    <ul
      data-slot="run-zone-legend"
      className={cn(
        "m-0 flex list-none flex-wrap gap-x-3.5 gap-y-1.5 p-0 text-xs text-muted-foreground",
        onInk.muted,
        className,
      )}
      aria-label="Effort key"
    >
      {zones.map((zone) => (
        <li key={zone} className="inline-flex items-center gap-1.5">
          <RunZoneDot zone={zone} />
          <span>{runZoneLabels[zone]}</span>
        </li>
      ))}
    </ul>
  );
}

const timelineBarVariants = cva(
  "flex w-full max-w-full items-stretch overflow-hidden bg-muted in-data-[tone=ink]:bg-ink-foreground/10",
  {
    variants: {
      size: {
        default: "h-5.5 gap-px rounded-[7px] sm:gap-0.5",
        compact: "h-4 gap-px rounded-[5px] sm:gap-0.5",
        micro: "h-1.75 gap-0 rounded-[3px]",
      },
    },
  },
);

const segmentVariants = cva(
  "block h-full shrink p-0 transition-[opacity,filter]",
  {
    variants: {
      size: {
        default: "min-w-0.5 rounded-xs sm:min-w-0.75",
        compact: "min-w-0.5 rounded-xs sm:min-w-0.75",
        micro: "min-w-0 rounded-none",
      },
    },
  },
);

function segmentWindow(segment: RunTimelineSegment) {
  if (segment.startSeconds === undefined || segment.endSeconds === undefined)
    return undefined;
  return `${formatRunClock(segment.startSeconds)}–${formatRunClock(segment.endSeconds)}`;
}

function segmentSpoken(segment: RunTimelineSegment, total: number) {
  const window = segmentWindow(segment);
  return [
    `Step ${segment.index + 1} of ${total}`,
    segment.step.name,
    segment.repeatLabel,
    segment.detail,
    window ? `at ${window}` : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

export function RunTimelineBar({
  timeline,
  size = "default",
  interactive = size !== "micro",
  activeIndex: controlledActive,
  onActiveChange,
  onSelectStep,
  showFormula = false,
  showLegend = false,
  showBreakdown = false,
}: {
  timeline: RunTimelineModel;
  size?: "default" | "compact" | "micro";
  interactive?: boolean;
  activeIndex?: number | null;
  onActiveChange?: (index: number | null) => void;
  onSelectStep?: (index: number) => void;
  showFormula?: boolean;
  showLegend?: boolean;
  showBreakdown?: boolean;
}) {
  const [internalActive, setInternalActive] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const [popoverLeft, setPopoverLeft] = useState<number | null>(null);
  const [popoverBelow, setPopoverBelow] = useState(false);
  const segRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const trackWrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const active =
    controlledActive !== undefined ? controlledActive : internalActive;
  const setActive = (next: number | null) => {
    if (onActiveChange) onActiveChange(next);
    else setInternalActive(next);
  };

  const activeSegment = active !== null ? timeline.segments[active] : undefined;

  const midpoints = useMemo(() => {
    let cursor = 0;
    return timeline.segments.map((segment) => {
      const mid = cursor + segment.fraction / 2;
      cursor += segment.fraction;
      return mid;
    });
  }, [timeline.segments]);

  const activeMid = active !== null ? (midpoints[active] ?? 0.5) : 0.5;
  const showFloatingPopover = interactive && Boolean(activeSegment);

  useLayoutEffect(() => {
    if (!showFloatingPopover || active === null) return;
    const position = () => {
      const wrap = trackWrapRef.current;
      const pop = popoverRef.current;
      if (!wrap || !pop) return;
      const wrapRect = wrap.getBoundingClientRect();
      const segRect = segRefs.current[active]?.getBoundingClientRect();
      const anchorX = segRect
        ? segRect.left - wrapRect.left + segRect.width / 2
        : activeMid * wrapRect.width;
      const popWidth = pop.offsetWidth;
      const maxLeft = Math.max(0, wrapRect.width - popWidth);
      const clamped = Math.max(0, Math.min(maxLeft, anchorX - popWidth / 2));
      setPopoverLeft(clamped);
      // Open above the bar unless the app header or the top of the window
      // would cover it, as when the bar sits just under the header.
      const gap = 8;
      const needed = pop.offsetHeight + gap;
      const header = document.querySelector("[role=banner]");
      const visibleTop = Math.max(
        0,
        header?.getBoundingClientRect().bottom ?? 0,
      );
      const roomAbove = wrapRect.top - visibleTop;
      const roomBelow = window.innerHeight - wrapRect.bottom;
      setPopoverBelow(roomAbove < needed && roomBelow > roomAbove);
    };
    position();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(position)
        : undefined;
    if (observer) {
      if (trackWrapRef.current) observer.observe(trackWrapRef.current);
      if (popoverRef.current) observer.observe(popoverRef.current);
    }
    window.addEventListener("resize", position);
    // Capture scrolls inside scrolling panels too.
    window.addEventListener("scroll", position, {
      capture: true,
      passive: true,
    });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, { capture: true });
    };
  }, [showFloatingPopover, active, activeMid]);

  const hasRepeats = timeline.groups.some((group) => group.repeats > 1);

  return (
    <div
      data-slot="run-timeline"
      data-active={activeSegment ? "" : undefined}
      className={cn(
        "group/timeline grid max-w-full min-w-0 gap-2",
        size === "micro" && "mt-1 w-full gap-0",
      )}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !pinned) setActive(null);
      }}
    >
      <div className="relative max-w-full min-w-0" ref={trackWrapRef}>
        <div
          data-slot="run-timeline-bar"
          className={timelineBarVariants({ size })}
          role="group"
          aria-label="Run workout timeline"
        >
          {timeline.segments.map((segment, index) => {
            const isActive = active === index;
            const segmentClass = cn(
              segmentVariants({ size }),
              runZoneFill[segment.zone],
              "group-data-active/timeline:opacity-40",
              isActive &&
                "ring-2 ring-card/85 brightness-106 ring-inset group-data-active/timeline:opacity-100",
            );
            const grow = { flexGrow: segment.fraction, flexBasis: 0 };
            if (!interactive) {
              return (
                <span
                  key={index}
                  data-slot="run-timeline-seg"
                  className={segmentClass}
                  // eslint-disable-next-line fitness/no-inline-style -- Each step's share of the run is known only at runtime.
                  style={grow}
                  aria-hidden="true"
                />
              );
            }
            return (
              <Button
                key={index}
                ref={(node) => {
                  segRefs.current[index] = node;
                }}
                type="button"
                className={segmentClass}
                // eslint-disable-next-line fitness/no-inline-style -- Each step's share of the run is known only at runtime.
                style={grow}
                aria-label={segmentSpoken(segment, timeline.segments.length)}
                aria-pressed={isActive && pinned ? true : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") {
                    setPinned(false);
                    setActive(index);
                  }
                }}
                onFocus={() => setActive(index)}
                onBlur={() => {
                  if (!pinned) setActive(null);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  if (onSelectStep) {
                    setActive(index);
                    onSelectStep(index);
                    return;
                  }
                  if (pinned && active === index) {
                    setPinned(false);
                    setActive(null);
                  } else {
                    setPinned(true);
                    setActive(index);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    const next = Math.min(
                      timeline.segments.length - 1,
                      index + 1,
                    );
                    setActive(next);
                    segRefs.current[next]?.focus();
                  } else if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    const prev = Math.max(0, index - 1);
                    setActive(prev);
                    segRefs.current[prev]?.focus();
                  } else if (event.key === "Escape") {
                    setPinned(false);
                    setActive(null);
                  }
                }}
              />
            );
          })}
        </div>

        {showFloatingPopover && activeSegment && (
          <div
            ref={popoverRef}
            data-slot="run-timeline-popover"
            data-side={popoverBelow ? "below" : "above"}
            className="pointer-events-none absolute bottom-[calc(100%+0.5rem)] z-30 grid max-w-[min(16.25rem,100%)] min-w-45 gap-1.5 rounded-md bg-ink px-3 py-2.5 wrap-anywhere text-ink-foreground shadow-lift data-[side=below]:top-[calc(100%+0.5rem)] data-[side=below]:bottom-auto dark:border dark:border-ink-border"
            // eslint-disable-next-line fitness/no-inline-style -- The popover follows the hovered step, measured at runtime.
            style={{ left: popoverLeft === null ? 0 : `${popoverLeft}px` }}
            role="tooltip"
          >
            <p className="m-0 flex flex-wrap items-center gap-1.5 text-meta">
              <RunZoneDot zone={activeSegment.zone} />
              <strong className="min-w-0 wrap-anywhere">
                {activeSegment.step.name}
              </strong>
              {activeSegment.repeatLabel && (
                <span className="text-xs text-ink-muted">
                  {activeSegment.repeatLabel}
                </span>
              )}
            </p>
            <dl className="m-0 grid gap-0.75 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Target</dt>
                <dd className="m-0 font-mono font-semibold">
                  {activeSegment.targetText}
                </dd>
              </div>
              {activeSegment.paceText && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Pace</dt>
                  <dd className="m-0 font-mono font-semibold">
                    {activeSegment.paceText}
                  </dd>
                </div>
              )}
              {segmentWindow(activeSegment) && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Time</dt>
                  <dd className="m-0 font-mono font-semibold">
                    {segmentWindow(activeSegment)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Step</dt>
                <dd className="m-0 font-mono font-semibold">
                  {activeSegment.index + 1} of {timeline.segments.length}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>

      {/* The popover floats over the page, so screen readers hear the step
          from this hidden region instead. */}
      {interactive && (
        <p
          data-slot="run-timeline-status"
          className="sr-only"
          aria-live="polite"
        >
          {activeSegment
            ? segmentSpoken(activeSegment, timeline.segments.length)
            : ""}
        </p>
      )}

      {showFormula && (
        <p
          data-slot="run-timeline-formula"
          className={cn(
            "m-0 text-meta leading-normal wrap-anywhere text-muted-foreground",
            onInk.muted,
          )}
        >
          {timeline.formula}
        </p>
      )}

      {showLegend && timeline.zones.length > 1 && (
        <RunZoneLegend zones={timeline.zones} />
      )}

      {showBreakdown && (
        <div className="grid min-w-0 gap-2">
          <ul
            data-slot="run-group-list"
            className="m-0 grid min-w-0 list-none gap-1 p-0"
          >
            {timeline.groups.map((group) => {
              const isGroupActive =
                active !== null && group.stepIndices.includes(active);
              const primary = group.steps[0];
              if (!primary) return null;
              const row = (
                <>
                  <span className="inline-flex max-w-full min-w-0 items-center gap-2">
                    <RunZoneDot zone={primary.zone} />
                    <strong className="min-w-0 wrap-anywhere">
                      {group.summary}
                    </strong>
                  </span>
                  <span className="font-mono text-meta wrap-anywhere text-muted-foreground">
                    {group.steps
                      .map((item) => item.paceText ?? item.targetText)
                      .filter(Boolean)
                      .join(" / ")}
                  </span>
                </>
              );
              const rowClass =
                "flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-sm border border-transparent px-2.5 py-2 text-left text-sm text-foreground";
              return (
                <li key={group.index} className="min-w-0">
                  {/* Without step details there is no step to pick, so the row is text. */}
                  {interactive ? (
                    <Button
                      type="button"
                      data-active={isGroupActive ? "" : undefined}
                      className={cn(
                        rowClass,
                        "transition-colors hover:border-border hover:bg-muted data-active:border-border data-active:bg-muted",
                      )}
                      onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") {
                          setPinned(false);
                          setActive(group.stepIndices[0] ?? null);
                        }
                      }}
                      onClick={() => {
                        setPinned(true);
                        setActive(group.stepIndices[0] ?? null);
                      }}
                    >
                      {row}
                    </Button>
                  ) : (
                    <div className={rowClass}>{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {hasRepeats && (
            <Disclosure
              className="min-w-0 border-t border-border pt-2"
              summary={`Show all ${timeline.segments.length} steps`}
            >
              <ol className="m-0 mt-2 grid gap-2 pl-5.5 marker:font-bold marker:text-emphasis">
                {timeline.segments.map((segment) => (
                  <li
                    key={segment.index}
                    className="leading-normal wrap-anywhere text-secondary-foreground"
                  >
                    <strong className="text-foreground">
                      {segment.step.name}
                    </strong>{" "}
                    · {runStepDetail(segment.step)}
                  </li>
                ))}
              </ol>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}

export function RunSteps({ run }: { run: StructuredRun }) {
  const timeline = useMemo(() => runTimeline(run), [run]);
  const stats = formatRunSummaryStats(timeline);
  return (
    <div data-slot="run-steps-block" className="grid min-w-0 gap-3">
      {stats && (
        <p className="m-0 font-mono text-meta text-muted-foreground">{stats}</p>
      )}
      {/* A one-step run's breakdown row already says everything about the
          step, so the bar has no step details to pick from. */}
      <RunTimelineBar
        timeline={timeline}
        interactive={timeline.segments.length > 1}
        showLegend
        showBreakdown
      />
    </div>
  );
}
