import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { designTokens } from "@bent/design-tokens";
import { Link } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { Meter as MeterBar } from "@bent/ui/sdk/meter";
import { Meter } from "@ui-sdk/react/meter";
import {
  addDays,
  dateSearch,
  foodSummary,
  formNutrients,
  formatDate,
  formatShortDate,
  matchesSavedMeal,
  mealEntryError,
  mealFromSaved,
  mealNutrientValues,
  mealSchema,
  nutrientCoverage,
  nutrientInfo,
  nutrientList,
  nutrientNote,
  nutrientTone,
  nutrientTotals,
  regularSchema,
  retainedNutrition,
  totals,
  trackedNutrients,
} from "@bent/fitness-contracts/domain";
import type { Entity, Settings } from "@bent/fitness-contracts/domain";
import {
  centreTotalKeepsRingColour,
  foodRingTracks,
  ringArcPath,
  ringFillAt,
  ringFillDuration,
  ringLaps,
  ringPoint,
  targetStatus,
} from "@bent/fitness-contracts/food-rings";
import type { TargetStatus } from "@bent/fitness-contracts/food-rings";
import type { Sync } from "../sync";
import { useAccount } from "./account-context";
import { foodDayDetail } from "./chart-details";
import { ChartCard, spokenDetail, useDismiss } from "./chart-popover";
import { DateNav } from "./date-nav";
import { foodPageClass } from "./skeletons";
import { Checkbox } from "@bent/ui/sdk/field";
import { TextField } from "./fields";
import { Icon } from "./icons";
import { savedMealLabels } from "./meal-names";
import {
  EditConflict,
  editStatus,
  removeSeen,
  seenTarget,
} from "./record-edit";
import type { Opened } from "./record-edit";
import { ConfirmButton } from "./confirm";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { cn } from "@bent/ui/utils";
import { Page, PageActions, PageHeader, PageTitle } from "./ui/page";
import {
  emptyClass,
  mutedTextClass,
  recordButtonClass,
  recordListClass,
  recordRowClass,
  recordTextClass,
} from "./ui/screen-parts";
type Meal = Extract<Entity, { kind: "meal" }>;

export function Nutrition({
  sync,
  date,
  settings,
}: {
  sync: Sync;
  date: string;
  settings: Settings;
}) {
  const { today } = useAccount();
  const described = useId();
  const [error, setError] = useState("");
  const total = totals(sync.records, date);
  const tracked = trackedNutrients(settings);
  // Every nutrient field the form has shown stays until it resets, so a
  // tracking change made elsewhere never drops a typed value.
  const [shownFields, setShownFields] = useState(tracked);
  const fields = formNutrients(shownFields, tracked);
  const fieldKey = fields.join();
  useEffect(() => {
    if (fields.length > shownFields.length) setShownFields(fields);
  }, [fieldKey]);
  const eaten = nutrientTotals(sync.records, date);
  const [notice, setNotice] = useState("");
  // The meal version the form opened with. Saving checks it is still current.
  const [editing, setEditing] = useState<Opened<Meal>>();
  const opened = useRef<Opened<Meal>>(undefined);
  const [formVersion, setFormVersion] = useState(0);
  const [checked, setChecked] = useState<"changed" | "removed">();
  const live = editing
    ? sync.records.find((record) => record.id === editing.id)
    : undefined;
  const derived = editStatus(editing, live);
  const status = derived === "current" ? checked : derived;
  const form = useRef<HTMLFormElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing?.id) return;
    nameInput.current?.scrollIntoView({ block: "center" });
    nameInput.current?.focus({ preventScroll: true });
  }, [editing?.id, formVersion]);
  const meals = sync.records.filter(
    (record) => record.data.kind === "meal" && record.data.date === date,
  );
  /** Opens a version in the form. `reload` replaces the typed values. */
  function open(next: Opened<Meal> | undefined, reload = true) {
    opened.current = next;
    setEditing(next);
    setChecked(undefined);
    if (!reload) return;
    setShownFields(trackedNutrients(settings));
    setFormVersion((value) => value + 1);
  }
  function savedVersion() {
    const target = opened.current;
    const current = target ? sync.latest(target.id) : undefined;
    return target && current?.data?.kind === "meal"
      ? { id: target.id, revision: current.revision, data: current.data }
      : undefined;
  }
  /**
   * Saves the form over `target`, or as new food without one. `source` is
   * the version the form opened, whose values for untracked nutrients stay.
   */
  function save(
    element: HTMLFormElement,
    target: Opened<Meal> | undefined,
    source = target,
  ) {
    const data = new FormData(element);
    // Values for nutrients the account doesn't track stay on the meal.
    const values = mealNutrientValues(source?.data ?? {});
    for (const nutrient of fields) {
      const text = String(data.get(nutrient) ?? "").trim();
      if (text === "") delete values[nutrient];
      else values[nutrient] = Number(text);
    }
    const calories = Number(data.get("calories"));
    const protein = Number(data.get("protein"));
    const result = mealSchema.safeParse({
      kind: "meal",
      date: target?.data.date ?? date,
      name: data.get("name"),
      calories,
      protein,
      nutrition: retainedNutrition(source?.data, {
        calories,
        protein,
        ...values,
      }),
      ...values,
    });
    if (!result.success) {
      setError(mealEntryError(fields));
      return;
    }
    if (target) {
      const state = editStatus(target, sync.latest(target.id));
      if (state !== "current") {
        setChecked(state);
        setError("");
        return;
      }
    }
    if (!sync.put(result.data, target?.id, target?.revision ?? 0)) return;
    const duplicate = sync.records.some(
      (record) =>
        record.data.kind === "regular" &&
        matchesSavedMeal(record.data, result.data),
    );
    if (data.get("regular") && !duplicate)
      sync.put(
        regularSchema.parse({
          kind: "regular",
          name: result.data.name,
          calories: result.data.calories,
          protein: result.data.protein,
          nutrition: result.data.nutrition,
          ...mealNutrientValues(result.data),
        }),
      );
    setNotice(
      `${target ? "Updated" : "Added"} ${result.data.name} for ${formatDate(result.data.date)}.${data.get("regular") && duplicate ? " It is already in Regular meals." : ""}`,
    );
    open(undefined);
    element.reset();
    setError("");
  }
  const shown = editing?.data;
  const saved = live?.data.kind === "meal" ? live.data : undefined;
  const regulars = sync.records.flatMap((record) =>
    record.data.kind === "regular" ? [{ ...record, data: record.data }] : [],
  );
  const labels = savedMealLabels(regulars, formatDate(date));
  const dayStatus = {
    calories: targetStatus(total.calories, settings.calories, "calories"),
    protein: targetStatus(total.protein, settings.protein, "protein"),
  };
  const recentDays = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6));
  const highest = Math.max(
    settings.calories,
    ...recentDays.map((day) => totals(sync.records, day).calories),
  );
  return (
    <Page
      // From 1024px the last 7 days and saved meals sit beside the day.
      className={foodPageClass}
      data-feedback-redact
      data-feedback-private
    >
      <PageHeader className="lg:col-span-full">
        <PageTitle ket="default">Food</PageTitle>
        <PageActions className="sm:justify-end">
          <DateNav path="/food" screen="food" className="w-full sm:w-88" />
        </PageActions>
      </PageHeader>
      <div className="grid min-w-0 gap-6">
        <div
          data-slot="food-totals"
          className="flex flex-wrap items-center gap-x-6 gap-y-4"
          aria-label={`Totals for ${formatDate(date)}`}
        >
          <FoodRings
            calories={total.calories}
            calorieTarget={settings.calories}
            calorieStatus={dayStatus.calories}
            proteinStatus={dayStatus.protein}
          />
          <div className="grid gap-3">
            <Meter
              className="grid gap-0.5"
              aria-label="Calories toward the daily target"
              value={total.calories}
              max={settings.calories}
              getValueLabel={() =>
                `${Math.round(total.calories)} of ${settings.calories} kcal. ${dayStatus.calories.note}.`
              }
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <i
                  className={cn(
                    "h-1.5 w-4 rounded-full",
                    ringMark[kcalColour(dayStatus.calories)],
                  )}
                />
                kcal
              </span>
              <span
                className={cn(
                  "font-mono text-lg font-semibold tabular-nums",
                  ringText[kcalColour(dayStatus.calories)],
                )}
              >
                {Math.round(total.calories)}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {settings.calories}
                </span>
              </span>
              <span
                data-slot="food-calories-note"
                className={cn(
                  "text-xs font-semibold",
                  ringText[kcalColour(dayStatus.calories)],
                )}
              >
                {dayStatus.calories.note}
              </span>
            </Meter>
            <Meter
              className="grid gap-0.5"
              aria-label="Protein toward the daily target"
              value={total.protein}
              max={settings.protein}
              getValueLabel={() =>
                `${Math.round(total.protein)}g of ${settings.protein}g. ${dayStatus.protein.note}.`
              }
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <i
                  className={cn(
                    "h-1.5 w-4 rounded-full",
                    ringMark[proteinColour(dayStatus.protein)],
                  )}
                />
                Protein · g
              </span>
              <span
                className={cn(
                  "font-mono text-lg font-semibold tabular-nums",
                  ringText[proteinColour(dayStatus.protein)],
                )}
              >
                {Math.round(total.protein)}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  / {settings.protein}
                </span>
              </span>
              <span
                data-slot="food-protein-note"
                className={cn(
                  "text-xs font-semibold",
                  ringText[proteinColour(dayStatus.protein)],
                )}
              >
                {dayStatus.protein.note}
              </span>
            </Meter>
          </div>
          {tracked.length > 0 && (
            <dl
              className="m-0 grid min-w-0 flex-1 basis-56 grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-3"
              aria-label={`${nutrientList(tracked)} for ${formatDate(date)}`}
            >
              {tracked.map((nutrient) => {
                const { label } = nutrientInfo[nutrient];
                const target = settings.nutrients?.[nutrient]?.target ?? null;
                const grams = eaten[nutrient].grams;
                const coverage = nutrientCoverage(eaten[nutrient], eaten.meals);
                return (
                  <div className="grid content-start gap-1" key={nutrient}>
                    <dt className="text-xs text-muted-foreground">
                      {label} · g
                    </dt>
                    <dd className="m-0 grid gap-1">
                      <span className="font-mono text-base font-semibold tabular-nums">
                        {Math.round(grams)}
                        {target !== null && (
                          <span className="text-sm font-normal text-muted-foreground">
                            {" "}
                            / {target}
                          </span>
                        )}
                      </span>
                      {target !== null && (
                        <MeterBar
                          className="[--bent-meter-height:4px]"
                          aria-label={`${label} toward the daily target`}
                          tone={nutrientTone(nutrient, grams, target)}
                          value={grams}
                          max={target}
                          getValueLabel={() =>
                            `${Math.round(grams)}g of ${target}g`
                          }
                        />
                      )}
                      {target !== null && (
                        <small className="text-[0.6875rem] text-muted-foreground">
                          {nutrientNote(nutrient, grams, target)}
                        </small>
                      )}
                      {coverage && (
                        <small className="text-[0.6875rem] text-secondary-foreground">
                          {coverage}
                        </small>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
        <p
          role="status"
          className="m-0 text-sm text-done-soft-foreground empty:hidden"
        >
          {notice}
        </p>
        <form
          ref={form}
          data-slot="food-form"
          className={cn(
            "grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 shadow-card sm:grid-cols-[minmax(0,1fr)_8rem_8rem]",
            editing && "border-emphasis shadow-none ring-3 ring-accent",
          )}
          key={`${editing?.id ?? "new"}:${formVersion}`}
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget, opened.current);
          }}
        >
          {editing && (
            <h2 className="col-span-full m-0 text-card-title">Edit food</h2>
          )}
          <div className="col-span-full sm:col-span-1">
            <TextField
              label="Meal or snack"
              ref={nameInput}
              name="name"
              required
              maxLength={160}
              placeholder="e.g. “2 eggs on toast”"
              defaultValue={shown?.name ?? ""}
            />
          </div>
          <TextField
            label="Calories · kcal"
            defaultValue={shown?.calories ?? ""}
            name="calories"
            type="number"
            inputMode="decimal"
            min="0"
            max="10000"
            step="any"
            required
          />
          <TextField
            label="Protein · g"
            defaultValue={shown?.protein ?? ""}
            name="protein"
            type="number"
            inputMode="decimal"
            min="0"
            max="500"
            step="any"
            required
          />
          {fields.length > 0 && (
            <div className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
              {fields.map((nutrient) => (
                <TextField
                  key={nutrient}
                  label={`${nutrientInfo[nutrient].label} · g, optional`}
                  defaultValue={shown?.[nutrient] ?? ""}
                  name={nutrient}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={nutrientInfo[nutrient].mealMax}
                  step="any"
                />
              ))}
            </div>
          )}
          {status && (
            <EditConflict
              status={status}
              noun="food"
              current={
                saved
                  ? `${saved.name} · ${foodSummary(saved, tracked)}`
                  : undefined
              }
              onKeepMine={() => {
                const next = savedVersion();
                if (!next) return;
                open(next, false);
                if (form.current) save(form.current, next);
              }}
              onUseCurrent={() => open(savedVersion())}
              onSaveAsNew={() => {
                if (form.current) save(form.current, undefined, opened.current);
              }}
            />
          )}
          <div className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-3">
            <Checkbox
              className="mr-auto"
              name="regular"
              label="Save as a regular meal"
            />
            {editing && (
              <Button appearance="outline" onClick={() => open(undefined)}>
                Cancel edit
              </Button>
            )}
            <Button
              appearance="primary"
              type="submit"
              className="rounded-xl px-5 font-bold whitespace-nowrap motion-safe:transition-transform motion-safe:active:scale-95 max-sm:flex-1"
              disabled={Boolean(status)}
            >
              <Icon name={editing ? "check" : "plus"} size={16} />
              {editing ? "Save food changes" : "Add food"}
            </Button>
          </div>
          {error && (
            <p
              role="alert"
              className="col-span-full m-0 text-missed-soft-foreground"
            >
              {error}
            </p>
          )}
        </form>
        <section aria-labelledby={`${described}-logged`}>
          <h2 id={`${described}-logged`} className={eyebrowClass}>
            {date === today ? "Today" : formatDate(date)}
          </h2>
          {meals.length ? (
            <ul
              data-slot="entries"
              className="m-0 list-none divide-y divide-border overflow-hidden rounded-xl border border-border bg-card p-0 shadow-card"
            >
              {meals.map(
                (r, index) =>
                  r.data.kind === "meal" && (
                    <li
                      data-slot="list-row"
                      className="flex min-h-13 items-center gap-3 py-1.5 pr-1.5 pl-3.5"
                      key={r.id}
                    >
                      <span className="grid min-w-0 flex-1">
                        <strong className="truncate text-sm font-semibold">
                          {r.data.name}
                        </strong>
                        {mealDetails(r.data, tracked) && (
                          <small className="text-xs wrap-anywhere text-muted-foreground">
                            {mealDetails(r.data, tracked)}
                          </small>
                        )}
                      </span>
                      <span className="font-mono text-sm tabular-nums">
                        {Math.round(r.data.calories)}
                        <span className="sr-only"> kcal</span>
                      </span>
                      <span className="w-12 text-right font-mono text-xs text-muted-foreground tabular-nums">
                        {Math.round(r.data.protein)} g
                        <span className="sr-only"> protein</span>
                      </span>
                      <Button
                        appearance="ghost"
                        size="icon"
                        className="size-9 text-muted-foreground"
                        aria-label={`Edit ${r.data.name}`}
                        onClick={() =>
                          r.data.kind === "meal" &&
                          open({ id: r.id, revision: r.revision, data: r.data })
                        }
                      >
                        <Icon name="pencil" size={16} />
                      </Button>
                      <ConfirmButton
                        appearance="ghost"
                        size="icon"
                        className="size-9 text-muted-foreground"
                        aria-label={`Remove ${r.data.name}`}
                        question={{
                          title: `Remove ${r.data.name}?`,
                          confirm: "Remove",
                        }}
                        // Its calories and day tell same-name entries apart.
                        agentConfirm={`Removes ${entryWords(meals, index)} from ${formatDate(date)}`}
                        target={seenTarget(r)}
                        onConfirm={(source) => {
                          if (!removeSeen(sync, r) && source === "agent")
                            throw new Error(
                              "The entry wasn't removed. The save status at the top of the page shows why.",
                            );
                        }}
                      >
                        <Icon name="close" size={16} />
                      </ConfirmButton>
                    </li>
                  ),
              )}
            </ul>
          ) : (
            <p className={cn(emptyClass, "mb-0")}>
              No food recorded for this date. Add a meal or choose a regular
              meal.
            </p>
          )}
        </section>
      </div>
      <aside
        data-slot="food-side"
        className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-[calc(var(--header)+1.5rem)]"
      >
        <section aria-labelledby={`${described}-saved`}>
          <h2 id={`${described}-saved`} className={eyebrowClass}>
            Saved meals
          </h2>
          {regulars.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {regulars.map((r) => (
                <li key={r.id} className="max-w-full">
                  <Button
                    className="flex min-h-9 max-w-full items-start gap-1 rounded-lg bg-card px-2.5 py-1.5 text-left text-xs font-semibold text-foreground ring-1 ring-border-strong transition-colors hover:bg-muted"
                    aria-label={labels.get(r.id)?.add}
                    title={foodSummary(r.data, tracked)}
                    onClick={() => {
                      if (sync.put(mealFromSaved(r.data, date)))
                        setNotice(
                          `Added ${r.data.name} for ${formatDate(date)}.`,
                        );
                    }}
                  >
                    <Icon name="plus" size={14} className="mt-px" />
                    <span className="wrap-anywhere">{r.data.name}</span>
                    {/* Calories tell meals with the same name apart. */}
                    <span className="font-mono font-normal whitespace-nowrap text-muted-foreground tabular-nums">
                      {Math.round(r.data.calories)} kcal
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={cn(mutedTextClass, "mb-0")}>
              Tick Save as a regular meal when you add food to reuse it here
              with one tap.
            </p>
          )}
          {regulars.length > 0 && (
            <Disclosure
              className="mt-3 text-xs text-muted-foreground"
              summary="Manage saved meals"
            >
              <p className="mt-2 mb-2 text-xs text-muted-foreground">
                Food you already logged stays on its day.
              </p>
              <ul data-slot="saved-list" className={recordListClass}>
                {regulars.map((r) => (
                  <li
                    data-slot="saved-row"
                    className={recordRowClass}
                    key={r.id}
                  >
                    <div className={recordTextClass}>
                      <strong>{r.data.name}</strong>
                      <p>{foodSummary(r.data, tracked)}</p>
                    </div>
                    <ConfirmButton
                      appearance="ghost"
                      className={recordButtonClass}
                      aria-label={labels.get(r.id)?.remove}
                      question={{
                        title: `Remove ${r.data.name}?`,
                        description:
                          "Food you already logged stays on its day.",
                        confirm: "Remove",
                      }}
                      // The control's own words, which tell same-name meals apart.
                      agentConfirm={`Removes the ${(labels.get(r.id)?.remove ?? `Remove saved meal ${r.data.name}`).replace(/^Remove /, "")}`}
                      target={seenTarget(r)}
                      onConfirm={(source) => {
                        if (!removeSeen(sync, r) && source === "agent")
                          throw new Error(
                            "The saved meal wasn't removed. The save status at the top of the page shows why.",
                          );
                      }}
                    >
                      Remove
                    </ConfirmButton>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </section>
        <section
          aria-labelledby={`${described}-week`}
          // The week leads the side column on wide screens.
          className="lg:order-first"
        >
          <h2 id={`${described}-week`} className={eyebrowClass}>
            Last 7 days
          </h2>
          <DayStrip
            days={recentDays}
            date={date}
            today={today}
            highest={highest}
            target={settings.calories}
            records={sync.records}
          />
          <Button
            className="text-xs font-semibold text-foreground underline underline-offset-2"
            render={<Link to="/settings" search={{}} />}
          >
            Change targets
          </Button>
        </section>
      </aside>
    </Page>
  );
}

/** A section's name above its list or chart. */
const eyebrowClass =
  "mt-0 mb-2 text-eyebrow tracking-wider text-muted-foreground uppercase";

/** Whether the Food rings have filled once since the page loaded. */
let ringsFilled = false;

/**
 * Milliseconds since the Food rings started filling, or Infinity once they
 * have. They fill once a page load, and draw complete with reduced motion.
 */
function useFillClock(duration: number) {
  const [elapsed, setElapsed] = useState(ringsFilled ? Infinity : 0);
  useEffect(() => {
    if (ringsFilled) return;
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
  }, [duration]);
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

/** Large text, such as the centre total, in each ring's colour, which meets 3:1. */
const ringLargeText: Record<RingColour, string> = {
  kcal: "text-kcal",
  kcalOver: "text-kcal-over",
  protein: "text-protein",
  proteinReached: "text-protein-reached",
};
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
 * targets, with the calories in the middle. Past a target a ring laps over
 * itself; the centre and the legend say how far. Calories are blue up to the
 * target and rose once over it; protein is green. The meters beside it carry
 * the values for screen readers, so the rings are hidden from them.
 */
function FoodRings({
  calories,
  calorieTarget,
  calorieStatus,
  proteinStatus,
}: {
  calories: number;
  calorieTarget: number;
  calorieStatus: TargetStatus;
  proteinStatus: TargetStatus;
}) {
  const over = calorieStatus.state === "over";
  const elapsed = useFillClock(
    Math.max(
      ringFillDuration(calorieStatus.ratio),
      ringFillDuration(proteinStatus.ratio),
    ),
  );
  // Colours follow the final totals, so a ring never changes colour as it fills.
  const kcal = kcalColour(calorieStatus);
  return (
    <div
      data-slot="food-rings"
      className="relative grid size-40 flex-none place-items-center lg:size-[11.25rem]"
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
      <span className="relative grid justify-items-center">
        <span
          className={cn(
            "font-mono leading-none font-semibold tabular-nums",
            // Five digits take a size down to stay inside the protein ring.
            Math.round(calories) >= 10_000 ? "text-2xl" : "text-3xl",
            centreTotalKeepsRingColour(calories)
              ? ringLargeText[kcal]
              : ringText[kcal],
          )}
        >
          {Math.round(calories)}
        </span>
        <span
          data-slot="food-rings-centre"
          className={cn(
            "mt-1 text-[0.6875rem]",
            over
              ? cn("font-semibold", ringText[kcal])
              : "text-muted-foreground",
          )}
        >
          {over ? `${calorieStatus.over} over` : `of ${calorieTarget}`}
        </span>
      </span>
    </div>
  );
}

/**
 * Calories for each of the last seven days against the target. Each day
 * links to its log. Below the days, a space kept for them shows the totals
 * of the day hovered or focused, else of the day this page shows, so the
 * page doesn't move and the totals never cover another day.
 */
function DayStrip({
  days,
  date,
  today,
  highest,
  target,
  records,
}: {
  days: string[];
  date: string;
  today: string;
  highest: number;
  target: number;
  records: Sync["records"];
}) {
  const [active, setActive] = useState<number | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const described = useId();
  const day = active === null ? undefined : days[active];
  const shown = day ?? (days.includes(date) ? date : undefined);
  useDismiss(active !== null, () => setActive(null), frame);
  return (
    <div
      data-slot="chart-frame"
      className="relative"
      ref={frame}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setActive(null);
      }}
    >
      <ol
        data-slot="day-strip"
        className="m-0 mb-2 grid list-none grid-cols-7 items-end gap-2 p-0"
        aria-label="Calories for the last 7 days"
      >
        {days.map((day, index) => {
          const eaten = totals(records, day);
          const value = eaten.calories;
          return (
            <li
              key={day}
              onPointerEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
            >
              <Button
                className="group grid w-full justify-items-center gap-1.5 text-[0.625rem] font-semibold text-muted-foreground no-underline aria-[current=page]:font-bold aria-[current=page]:text-foreground"
                render={
                  <Link
                    to="/food"
                    search={dateSearch(day, today)}
                    activeOptions={{ exact: true }}
                    aria-current={day === date ? "page" : undefined}
                    aria-label={`${formatDate(day)}: ${Math.round(value)} kcal`}
                    aria-describedby={`${described}-${index}`}
                  />
                }
              >
                <span
                  data-slot="bar"
                  className="relative h-28 w-full group-aria-[current=page]:rounded-md group-aria-[current=page]:outline-2 group-aria-[current=page]:outline-offset-2 group-aria-[current=page]:outline-emphasis lg:h-40"
                >
                  <span
                    data-slot="fill"
                    className={cn(
                      "absolute inset-x-0 bottom-0 rounded-t-md transition-opacity group-hover:opacity-80",
                      // Today's bar is faint: the day isn't over.
                      day === today ? "bg-emphasis/35" : "bg-emphasis",
                    )}
                    // eslint-disable-next-line fitness/no-inline-style -- The bar's height is the day's calories, known only at runtime.
                    style={{ height: `${(value / highest) * 100}%` }}
                  />
                  <i
                    data-slot="target"
                    className="absolute -inset-x-1 border-t-2 border-dashed border-done"
                    // eslint-disable-next-line fitness/no-inline-style -- The target line's height is the target, known only at runtime.
                    style={{
                      bottom: `${(target / highest) * 100}%`,
                    }}
                  />
                </span>
                {formatShortDate(day).split(" ")[0]}
              </Button>
              <span id={`${described}-${index}`} className="sr-only">
                {spokenDetail(foodDayDetail(day, eaten, target))}
              </span>
            </li>
          );
        })}
      </ol>
      <div data-slot="chart-detail" className="min-h-[6.25rem]">
        {shown && (
          <ChartCard
            flow
            detail={foodDayDetail(shown, totals(records, shown), target)}
          />
        )}
      </div>
    </div>
  );
}

/**
 * What a logged meal holds beyond the kcal and protein its row shows: its
 * tracked nutrients, serving size and nutrition source.
 */
function mealDetails(...[meal, tracked]: Parameters<typeof foodSummary>) {
  return foodSummary(meal, tracked).split(" · ").slice(2).join(" · ");
}

/**
 * How an approval names a logged entry, within the 200 characters UI SDK
 * shows: its place among entries that read the same, then its calories and
 * protein, then its name, shortened, so a long name can't hide the rest.
 */
function entryWords(entries: { data: Entity }[], index: number) {
  const round = (value: number) => Math.round(value * 10) / 10;
  const words = ({ data }: { data: Entity }) =>
    data.kind === "meal"
      ? `${round(data.calories)} kcal, ${round(data.protein)}g protein: ${data.name.length > 60 ? `${data.name.slice(0, 59)}…` : data.name}`
      : "this entry";
  const own = entries[index];
  if (!own) return "this entry";
  const same = entries.filter((entry) => words(entry) === words(own));
  return same.length > 1
    ? `entry ${same.indexOf(own) + 1} of ${same.length} that read the same, ${words(own)}`
    : words(own);
}
