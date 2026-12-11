import { useState } from "react";
import { Button } from "@bent/ui/sdk/button";
import {
  displayLoad,
  formatDate,
  toKg,
  weightSchema,
} from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  defaultWeightChartRange,
  weightChartPoints,
  weightChartRanges,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type { WeightChartRange } from "@bent/fitness-contracts/progress";
import type { Sync } from "../sync";
import { ChartPopover } from "./chart-popover";
import { weighInDetail } from "./chart-details";
import { DateNav } from "./date-nav";
import { TextField } from "./fields";
import { WeightAverage, WeightChartMarks, weightChart } from "./weight-chart";
import { ProgressTabs } from "./progress-screen";
import { ConfirmButton } from "./confirm";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { removeSeen, seenTarget } from "./record-edit";
import { cn } from "@bent/ui/utils";
import { Page } from "./ui/page";
import {
  ScreenHead,
  mutedTextClass,
  recordButtonClass,
  recordRowClass,
  recordTextClass,
  surfaceClass,
} from "./ui/screen-parts";

/** The card these weigh-in parts sit on. */
const cardClass = cn(surfaceClass, "mb-4 p-4.5");

export function Bodyweight({
  sync,
  date,
  settings,
}: {
  sync: Sync;
  date: string;
  settings: Settings;
}) {
  const [error, setError] = useState("");
  const [range, setRange] = useState<WeightChartRange>(defaultWeightChartRange);
  const weights = sync.records
    .flatMap((r) =>
      r.data.kind === "weight"
        ? [{ ...r.data, id: r.id, revision: r.revision, record: r }]
        : [],
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const daily = weights.filter(
    (w, i) => weights.findLastIndex((v) => v.date === w.date) === i,
  );
  const points = weightChartPoints(daily, range);
  const chart = weightChart(points);
  const { lowest, highest, x, y } = chart;
  const rounded = (kg: number) =>
    (Math.round(displayLoad(kg, settings.units) * 10) / 10).toFixed(1);
  const shown = (kg: number) => `${rounded(kg)} ${settings.units}`;
  const { average } = weightTrend(daily);
  return (
    <Page
      className="block gap-0 wrap-normal"
      data-feedback-redact
      data-feedback-private
    >
      <ScreenHead>Bodyweight</ScreenHead>
      <ProgressTabs />
      <DateNav path="/body" screen="body" className="mb-4" />
      <div className={cardClass}>
        <WeightAverage
          value={average !== null ? rounded(average) : null}
          units={settings.units}
        />
        {points.length > 0 && (
          <div
            role="group"
            aria-label="Chart range"
            className="mt-3 flex w-full gap-0.5 rounded-full border border-border bg-muted p-0.75 sm:w-fit"
          >
            {weightChartRanges.map((option) => (
              <Button
                key={option.value}
                type="button"
                className="min-h-8 min-w-0 flex-1 rounded-full px-0.5 py-1.5 text-[0.6875rem] font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-card sm:flex-none sm:px-3 sm:text-meta"
                aria-pressed={range === option.value}
                onClick={() => setRange(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        )}
        {points.length ? (
          <ChartPopover
            slot="weight-chart"
            className="mt-3 block h-auto max-h-80 w-full text-secondary-foreground"
            name="Weigh-in chart"
            width={600}
            height={250}
            plot={{ top: 36, bottom: 190 }}
            label={`Bodyweight across ${points.length} recorded dates, from ${shown(lowest)} to ${shown(highest)}. All weigh-ins are listed below.`}
            points={points.map((w) => ({
              key: w.date,
              x: x(w.date),
              y: y(w.kg),
            }))}
            detail={(index) =>
              weighInDetail(points, index, settings.units, {
                kg: points[index]?.average ?? 0,
                count: points[index]?.count ?? 0,
              })
            }
          >
            <WeightChartMarks points={points} chart={chart} shown={shown} />
          </ChartPopover>
        ) : (
          <p className="mt-0 mb-4">
            Add your first weigh-in to start the chart.
          </p>
        )}
      </div>
      {points.length > 0 && (
        <p className="mt-0 mb-[1em] text-[0.8125rem] text-muted-foreground">
          Solid line: each weigh-in. Dashed line: average of up to 7 weigh-ins
          ending on that date. Dotted lines mark your highest and lowest
          weigh-ins in this view. Hover over or tap the chart, or use the arrow
          keys, to see each date's weigh-in, average and change.
        </p>
      )}
      <form
        className={cn(
          cardClass,
          "grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3.5",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const data = new FormData(f);
          const result = weightSchema.safeParse({
            kind: "weight",
            date: data.get("date"),
            kg: toKg(Number(data.get("weight")), settings.units),
          });
          if (!result.success) {
            setError("Enter a valid date and weight.");
            return;
          }
          const existing = sync.records.find(
            (r) => r.data.kind === "weight" && r.data.date === result.data.date,
          );
          if (sync.put(result.data, existing?.id)) {
            f.reset();
            setError("");
          }
        }}
      >
        <TextField
          label="Date"
          // Apart from the date card's "Choose date".
          context="weigh-in"
          name="date"
          type="date"
          defaultValue={date}
          required
        />
        <TextField
          label={`Weight · ${settings.units}`}
          name="weight"
          type="number"
          inputMode="decimal"
          min={Math.ceil(displayLoad(20, settings.units) * 10) / 10}
          max={Math.floor(displayLoad(500, settings.units) * 10) / 10}
          step="0.01"
          required
        />
        <Button type="submit" appearance="primary">
          Save weigh-in
        </Button>
        {error && (
          <p
            role="alert"
            className="col-span-full mt-0 mb-4 text-missed-soft-foreground"
          >
            {error}
          </p>
        )}
      </form>
      <Disclosure className="mb-3" summary="All weigh-ins">
        {[...daily].reverse().map((w) => (
          <div data-slot="list-row" className={recordRowClass} key={w.id}>
            <span className={recordTextClass}>{formatDate(w.date)}</span>
            <strong className="font-[650]">
              {displayLoad(w.kg, settings.units)} {settings.units}
            </strong>
            <ConfirmButton
              appearance="ghost"
              className={recordButtonClass}
              aria-label={`Remove weigh-in ${formatDate(w.date)}`}
              question={{
                title: "Remove weigh-in?",
                description: `Remove weigh-in for ${formatDate(w.date)}?`,
                confirm: "Remove",
              }}
              agentConfirm={`Removes the weigh-in for ${formatDate(w.date)}`}
              // Acts on the weigh-in the person saw, not a newer one.
              target={seenTarget(w.record)}
              onConfirm={(source) => {
                if (!removeSeen(sync, w.record) && source === "agent")
                  throw new Error(
                    "The weigh-in wasn't removed. The save status at the top of the page shows why.",
                  );
              }}
            >
              Remove
            </ConfirmButton>
          </div>
        ))}
      </Disclosure>
      <p className={mutedTextClass}>
        Compare trends over 2–3 weeks under similar weighing conditions.
        Carbohydrate changes and starting creatine shift water weight; let them
        settle before adjusting calories.
      </p>
    </Page>
  );
}
