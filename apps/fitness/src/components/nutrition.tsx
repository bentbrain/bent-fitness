import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { Meter as MeterBar } from "@bent/ui/sdk/meter";
import { Meter } from "@ui-sdk/react/meter";
import {
  addDays,
  dateSearch,
  healthFoods,
  foodSummary,
  formNutrients,
  formatDate,
  formatShortDate,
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
  retainedNutrition,
  totals,
  trackedNutrients,
} from "@bent/fitness-contracts/domain";
import type { Entity, Settings } from "@bent/fitness-contracts/domain";
import { targetStatus } from "@bent/fitness-contracts/food-rings";
import { loggedMealNames } from "@bent/fitness-contracts/places";
import {
  keepMeal,
  keptMealMessage,
  mealSavedMessage,
} from "@bent/fitness-contracts/saved-meals";
import {
  removedMealCopy,
  removedMealMessage,
  restoreMeal,
  restoredMealMessage,
  withMealRemoval,
} from "@bent/fitness-contracts/removed-meal";
import type {
  FoodNotice,
  RemovedMeal,
} from "@bent/fitness-contracts/removed-meal";
import type { Sync } from "../sync";
import { useAccount } from "./account-context";
import { foodDayDetail } from "./chart-details";
import { ChartCard, spokenDetail, useDismiss } from "./chart-popover";
import { Dashboard } from "./dashboard";

import { Checkbox } from "@bent/ui/sdk/field";
import { TextField } from "./fields";
import { Icon } from "./icons";
import { FoodRings, FoodTotal } from "./food-totals";
import { savedMealLabels } from "./meal-names";
import { RepeatMeals } from "./repeat-meals";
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

import {
  emptyClass,
  mutedTextClass,
  recordButtonClass,
  recordListClass,
  recordRowClass,
  recordTextClass,
} from "./ui/screen-parts";
type Meal = Extract<Entity, { kind: "meal" }>;

/**
 * The message for the Food day that opens next, after meals are copied to
 * it from another day. Each day's card reads it once as it mounts.
 */
let copied: { date: string; message: string } | undefined;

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
  const [notice, setNotice] = useState<FoodNotice>({ message: "" });
  const navigate = useNavigate();
  // Set after mounting, so screen readers announce it on the new day.
  useEffect(() => {
    if (copied?.date === date) setNotice({ message: copied.message });
    copied = undefined;
  }, []);
  /** Shows the copy's message, on the day the meals were copied to. */
  function showCopied(message: string, to: string) {
    if (to === date) {
      setNotice({ message });
      return;
    }
    copied = { date: to, message };
    void navigate({ to: "/food", search: dateSearch(to, today) });
  }
  function showRemoval(removal: NonNullable<FoodNotice["removal"]>) {
    setNotice((current) => withMealRemoval(current, removal));
  }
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
    if (!editing?.id && window.location.hash !== "#meal-form") return;
    nameInput.current?.scrollIntoView({ block: "center" });
    nameInput.current?.focus({ preventScroll: true });
  }, [editing?.id, formVersion]);
  const imported = healthFoods(sync.records, date);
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
    const kept = data.get("regular")
      ? keepMeal(sync.records, result.data, (meal) => sync.put(meal))
      : undefined;
    setNotice({
      message: mealSavedMessage(result.data, Boolean(target), kept),
      unsaved: kept === "notSaved" ? result.data : undefined,
    });
    open(undefined);
    element.reset();
    setError("");
  }
  /** Adds logged food to Saved meals again, without logging it twice. */
  function keepUnsaved(meal: Meal) {
    const kept = keepMeal(sync.records, meal, (saved) => sync.put(saved));
    setNotice({
      removal: notice.removal?.removed ? notice.removal : undefined,
      message: keptMealMessage(meal, kept),
      unsaved: kept === "notSaved" ? meal : undefined,
    });
  }
  /** Adds the food just removed back to its day. */
  function undoRemoval(removed: RemovedMeal) {
    const restored = restoreMeal(sync, removed);
    showRemoval({
      message: restoredMealMessage(removed.data, restored),
      removed: restored === "notRestored" ? removed : undefined,
      warning: restored === "notRestored",
    });
  }
  const { unsaved, removal } = notice;
  const removed = removal?.removed;
  const shown = editing?.data;
  const saved = live?.data.kind === "meal" ? live.data : undefined;
  const regulars = sync.records.flatMap((record) =>
    record.data.kind === "regular" ? [{ ...record, data: record.data }] : [],
  );
  const labels = savedMealLabels(regulars, formatDate(date));
  const mealNames = loggedMealNames(
    meals.map((r) => (r.data.kind === "meal" ? r.data.name : "")),
  );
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
    <Dashboard
      title="Food"
      actions={
        !editing && (
          <Button
            appearance="primary"
            size="sm"
            onClick={() => {
              nameInput.current?.focus({ preventScroll: true });
              nameInput.current?.scrollIntoView({ block: "center" });
            }}
          >
            <Icon name="plus" size={16} />
            Add meal
          </Button>
        )
      }
    >
      <div className="grid min-w-0 gap-6">
        <div
          data-slot="food-totals"
          className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl border border-border bg-card p-5"
          aria-label={`Totals for ${formatDate(date)}`}
        >
          <FoodRings
            className="size-28 lg:size-32"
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
              <FoodTotal
                nutrient="calories"
                value={total.calories}
                target={settings.calories}
                status={dayStatus.calories}
              />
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
              <FoodTotal
                nutrient="protein"
                value={total.protein}
                target={settings.protein}
                status={dayStatus.protein}
              />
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
        {/* Visually hidden while empty rather than removed, so screen readers
            read the notice it gets. */}
        <div
          data-slot="food-notice"
          className={cn(
            unsaved
              ? "flex flex-wrap items-center gap-x-3 gap-y-2"
              : "contents",
          )}
        >
          <p
            role="status"
            className={cn(
              "m-0 text-sm text-done-soft-foreground empty:sr-only",
              unsaved && "text-missed-soft-foreground",
            )}
          >
            {notice.message}
          </p>
          {unsaved && (
            <Button
              appearance="outline"
              size="sm"
              onClick={() => keepUnsaved(unsaved)}
            >
              <Icon name="plus" size={14} />
              Add to Saved meals
            </Button>
          )}
          <div
            className={
              removed
                ? "flex w-full flex-wrap items-center gap-x-3 gap-y-2"
                : "contents"
            }
          >
            <p
              data-slot="food-removal-notice"
              aria-live="polite"
              className={cn(
                "m-0 text-sm text-done-soft-foreground empty:sr-only",
                removal?.warning && "text-missed-soft-foreground",
              )}
            >
              {removal?.message}
            </p>
            {removed && (
              <Button
                appearance="outline"
                size="sm"
                onClick={() => undoRemoval(removed)}
              >
                <Icon name="undo" size={14} />
                {removedMealCopy.undo}
              </Button>
            )}
          </div>
        </div>
        <form
          id="meal-form"
          ref={form}
          data-slot="food-form"
          className={cn(
            "grid scroll-mt-24 grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 shadow-card sm:grid-cols-[minmax(0,1fr)_8rem_8rem]",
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
              label="Add to Saved meals"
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
          <div className="mb-2 flex min-h-9 items-end justify-between gap-3">
            <h2 id={`${described}-logged`} className={cn(eyebrowClass, "mb-0")}>
              {date === today ? "Today" : formatDate(date)}
            </h2>
            <RepeatMeals
              sync={sync}
              date={date}
              today={today}
              tracked={tracked}
              onCopied={showCopied}
            />
          </div>
          {imported.map((food) => (
            <div
              key={food.id}
              className="mb-2 flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2"
            >
              <div className="grid min-w-0 flex-1">
                <strong className="truncate text-sm">{food.name}</strong>
                <small className="text-xs text-muted-foreground">
                  {food.name === "Apple Health" ? "" : "Apple Health · "}
                  {food.summary}
                </small>
              </div>
              <ConfirmButton
                appearance="ghost"
                size="icon"
                aria-label={`Remove ${food.name}`}
                question={{
                  title: "Remove imported nutrition?",
                  description:
                    "This removes the entry from byo.fitness. It stays in Apple Health.",
                  confirm: "Remove",
                }}
                agentConfirm={`Remove ${food.name} · ${food.summary} from ${formatDate(date)}`}
                target={food.records.map(seenTarget).join(",")}
                onConfirm={() => {
                  for (const record of food.records) removeSeen(sync, record);
                }}
              >
                <Icon name="close" size={16} />
              </ConfirmButton>
            </div>
          ))}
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
                        aria-label={`Edit ${mealNames[index]}`}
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
                        aria-label={`Remove ${mealNames[index]}`}
                        question={{
                          title: `Remove ${r.data.name}?`,
                          confirm: "Remove",
                        }}
                        // Its calories and day tell same-name entries apart.
                        agentConfirm={`Removes ${entryWords(meals, index)} from ${formatDate(date)}`}
                        target={seenTarget(r)}
                        onConfirm={(source) => {
                          if (removeSeen(sync, r)) {
                            if (r.data.kind === "meal")
                              showRemoval({
                                message: removedMealMessage(r.data),
                                removed: {
                                  id: r.id,
                                  restoreId: crypto.randomUUID(),
                                  data: r.data,
                                },
                              });
                          } else if (source === "agent")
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
          ) : imported.length ? null : (
            <p className={cn(emptyClass, "mb-0")}>
              No food recorded for this date. Add a meal or choose a saved meal.
            </p>
          )}
        </section>
      </div>
      <aside data-slot="food-side" className="flex min-w-0 flex-col gap-6">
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
                        setNotice({
                          message: `Added ${r.data.name} for ${formatDate(date)}.`,
                        });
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
              Tick Add to Saved meals when you add food to reuse it here with
              one tap.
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
        <section aria-labelledby={`${described}-week`}>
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
    </Dashboard>
  );
}

/** A section's name above its list or chart. */
const eyebrowClass =
  "mt-0 mb-2 text-eyebrow tracking-wider text-muted-foreground uppercase";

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
