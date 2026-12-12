import { useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import {
  displayLoad,
  formatDate,
  dateSearch,
} from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  dailyWeights,
  defaultWeightChartRange,
  weightChartPoints,
  weightChartRanges,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type { WeightChartRange } from "@bent/fitness-contracts/progress";
import {
  parseWeighIn,
  removeWeighIn,
  roundedWeight,
  saveWeighIn,
  seenWeighIn,
  shownWeight,
  weighInCopy,
  weighInEdit,
  weighInMovedOn,
  weighInOn,
  weighInRefusal,
  weighInValue,
  weightLimits,
} from "@bent/fitness-contracts/bodyweight";
import type {
  SeenWeighIn,
  Weigh,
  WeighInEdit,
} from "@bent/fitness-contracts/bodyweight";
import type { Sync } from "../sync";
import { useAccount } from "./account-context";
import { ChartPopover } from "./chart-popover";
import { weighInDetail } from "./chart-details";
import { DateNav, focusDateCard } from "./date-nav";
import { TextField } from "./fields";
import { Icon } from "./icons";
import { WeightAverage, WeightChartMarks, weightChart } from "./weight-chart";
import { ProgressTabs } from "./progress-screen";
import { ConfirmButton } from "./confirm";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { seenTarget } from "./record-edit";
import { cn } from "@bent/ui/utils";
import { Page } from "./ui/page";
import {
  ScreenHead,
  SectionLabel,
  emptyClass,
  mutedTextClass,
  recordButtonClass,
  recordListClass,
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
  const { units } = settings;
  const { today } = useAccount();
  const [formDate, setFormDate] = useState(date);
  const [weight, setWeight] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // The version of the weigh-in Edit opened; saving checks it's still current.
  const [editing, setEditing] = useState<WeighInEdit>();
  const [range, setRange] = useState<WeightChartRange>(defaultWeightChartRange);
  const weightInput = useRef<HTMLInputElement>(null);
  const dayHeading = useId();
  const daily = dailyWeights(sync.records);
  const onDay = weighInOn(sync.records, date);
  const points = weightChartPoints(daily, range);
  const chart = weightChart(points);
  const { lowest, highest, x, y } = chart;
  const shown = (kg: number) => shownWeight(kg, units);
  const { average } = weightTrend(daily);
  const limits = weightLimits(units);

  function save() {
    const result = parseWeighIn(formDate, weight, units);
    if ("error" in result) {
      setError(result.error);
      setNotice("");
      return;
    }
    const outcome = saveWeighIn(sync, sync.records, result.data, editing);
    if (outcome.result === "saved") {
      setEditing(undefined);
      setNotice(weighInCopy.saved(result.data.kg, units, result.data.date));
      setFormDate(date);
      setWeight("");
      setError("");
    } else if ("edit" in outcome) {
      // A second Save replaces only the version now shown for the form's date.
      setEditing(outcome.edit);
      setNotice("");
      setError(weighInRefusal(outcome.result, result.data.date));
    } else {
      // The save status at the top of the page says why; the form keeps
      // what was typed.
      setNotice("");
      setError(weighInCopy.saveFailed);
    }
  }
  /** Fills the form with a weigh-in, to save over the version shown. */
  function edit(weigh: Weigh) {
    setEditing(weighInEdit(sync.records, weigh.date));
    setFormDate(weigh.date);
    setWeight(weighInValue(weigh.kg, units));
    setNotice("");
    setError("");
    weightInput.current?.focus();
  }
  /** Removes the weigh-in the person confirmed, only while it's still the version they saw. */
  function remove(
    weigh: Weigh,
    seen: SeenWeighIn | undefined,
    source: string | undefined,
  ) {
    const outcome = removeWeighIn(sync, seen);
    if (outcome === "saved") {
      setNotice(weighInCopy.removed(weigh.date));
      setError("");
      return;
    }
    setNotice("");
    const message =
      outcome === "changed"
        ? weighInMovedOn.removeChanged
        : outcome === "removed"
          ? weighInMovedOn.removeRemoved
          : undefined;
    if (message) setError(message);
    if (source === "agent")
      throw new Error(
        message ??
          "The weigh-in wasn't removed. The save status at the top of the page shows why.",
      );
  }
  /** The Remove button for a weigh-in, named `label`, which asks first. */
  const removeButton = (weigh: Weigh, label: string) => {
    const seen = seenWeighIn(sync.records, weigh.id);
    return (
      <ConfirmButton
        appearance="ghost"
        className={recordButtonClass}
        aria-label={label}
        question={{
          title: weighInCopy.removeTitle,
          description: weighInCopy.removeQuestion(weigh.date),
          confirm: "Remove",
        }}
        agentConfirm={`Removes the weigh-in for ${formatDate(weigh.date)}`}
        // Acts on the weigh-in the person saw, not a newer one.
        target={seen && seenTarget(seen)}
        onConfirm={(source) => remove(weigh, seen, source)}
      >
        Remove
      </ConfirmButton>
    );
  };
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
          value={average !== null ? roundedWeight(average, units) : null}
          units={units}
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
              weighInDetail(points, index, units, {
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
      <section aria-labelledby={dayHeading} className="mb-4">
        <SectionLabel id={dayHeading}>{weighInCopy.day(date)}</SectionLabel>
        {onDay ? (
          <div className={recordListClass}>
            <div data-slot="list-row" className={recordRowClass}>
              <span className={recordTextClass}>
                <strong className="tabular-nums">{shown(onDay.kg)}</strong>
                <p>{formatDate(onDay.date)}</p>
              </span>
              {/* Named apart from All weigh-ins' Remove for this date, so a
                  browser agent's step finds one of them. */}
              <Button
                appearance="outline"
                className={recordButtonClass}
                aria-label="Edit this weigh-in"
                onClick={() => edit(onDay)}
              >
                Edit
              </Button>
              {removeButton(onDay, "Remove this weigh-in")}
            </div>
          </div>
        ) : (
          <p className={cn(emptyClass, "mb-0")}>{weighInCopy.none}</p>
        )}
      </section>
      <form
        className={cn(cardClass, "grid items-start gap-3.5 sm:grid-cols-2")}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 className="col-span-full m-0 text-card-title">
          {weighInCopy.form}
        </h2>
        <TextField
          label="Date"
          // Apart from the date card's "Choose date".
          context="weigh-in"
          name="date"
          type="date"
          value={formDate}
          onValueChange={(next) => {
            setFormDate(next);
            setError("");
          }}
          required
        />
        <TextField
          ref={weightInput}
          label={`Weight · ${units}`}
          name="weight"
          type="number"
          inputMode="decimal"
          min={limits.min}
          max={limits.max}
          step="0.01"
          value={weight}
          onValueChange={(next) => {
            setWeight(next);
            setError("");
          }}
          description={weighInCopy.hint(units)}
          required
        />
        <Button
          type="submit"
          appearance="primary"
          className="col-span-full sm:min-w-48 sm:justify-self-start"
        >
          {weighInCopy.save}
        </Button>
        {/* Visually hidden while empty rather than removed, so screen
            readers read the notice it gets. */}
        <p
          role="status"
          className="col-span-full m-0 text-sm text-done-soft-foreground empty:sr-only"
        >
          {notice}
        </p>
        {error && (
          <p
            role="alert"
            className="col-span-full m-0 text-missed-soft-foreground"
          >
            {error}
          </p>
        )}
      </form>
      <Disclosure className="mb-3" summary="All weigh-ins">
        {[...daily].reverse().map((w) => (
          <div data-slot="list-row" className={recordRowClass} key={w.id}>
            <Button
              className="-ml-2 flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-start transition-colors hover:bg-muted"
              aria-current={w.date === date ? "date" : undefined}
              render={
                <Link
                  to="/body"
                  search={dateSearch(w.date, today)}
                  // The day shows from the date card at the top, which
                  // takes focus and announces it. A modified or middle
                  // click opens a new tab and leaves this one as it is.
                  onClick={(event) => {
                    if (
                      event.button === 0 &&
                      !(
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      )
                    )
                      focusDateCard();
                  }}
                />
              }
            >
              <span className={recordTextClass}>{formatDate(w.date)}</span>
              <strong className="font-[650] tabular-nums">
                {displayLoad(w.kg, units)} {units}
              </strong>
              {/* The day the page shows, as aria-current tells screen
                  readers. Every row keeps its space, so weights line up. */}
              <Icon
                name="check"
                size={16}
                className={cn("text-emphasis", w.date !== date && "invisible")}
              />
            </Button>
            {removeButton(w, weighInCopy.remove(w.date))}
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
