import { useId, useState } from "react";
import { Dialog } from "@ui-sdk/react/dialog";
import { Button } from "@bent/ui/sdk/button";
import { Checkbox } from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import { foodSummary, formatDate } from "@bent/fitness-contracts/domain";
import type { Nutrient } from "@bent/fitness-contracts/domain";
import {
  addMealsLabel,
  mealsLoggedOn,
  portionLabel,
  portionStepLabel,
  recentMeals,
  repeatCopy,
  repeatFromDate,
  repeatAddsTo,
  repeatMeals,
  repeatNoneOn,
  repeatedMessage,
  spokenPortion,
  steppedPortion,
} from "@bent/fitness-contracts/repeat-meals";
import type {
  LoggedMeal,
  RepeatPick,
} from "@bent/fitness-contracts/repeat-meals";
import type { Sync } from "../sync";
import { ChoiceField, TextField } from "./fields";
import { Icon } from "./icons";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  sheetCloseClass,
} from "./ui/sheet";
import { emptyClass } from "./ui/screen-parts";

type Props = {
  sync: Sync;
  /** The day the chosen meals are added to. */
  date: string;
  tracked: readonly Nutrient[];
  /** Called with the message once every chosen meal is added. */
  onAdded: (message: string) => void;
};

/**
 * The Repeat meals button and sheet: choose recent meals or meals from an
 * earlier day, set each portion and add them to `date`. Shown once any
 * food is logged.
 */
export function RepeatMeals(props: Props) {
  const [open, setOpen] = useState(false);
  if (!props.sync.records.some((record) => record.data.kind === "meal"))
    return null;
  return (
    <>
      <Button appearance="outline" size="sm" onClick={() => setOpen(true)}>
        <Icon name="repeat" size={14} />
        {repeatCopy.open}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <SheetBackdrop />
        <SheetContent
          className="sm:max-w-120"
          data-feedback-private
          data-feedback-redact
        >
          {open && <RepeatSheet {...props} onClose={() => setOpen(false)} />}
        </SheetContent>
      </Dialog>
    </>
  );
}

function RepeatSheet({
  sync,
  date,
  tracked,
  onAdded,
  onClose,
}: Props & { onClose: () => void }) {
  const [source, setSource] = useState<"recent" | "date">("recent");
  const latest = repeatFromDate(date);
  const [from, setFrom] = useState(latest);
  // Chosen meals by source record, kept when the list changes.
  const [chosen, setChosen] = useState<ReadonlyMap<string, RepeatPick>>(
    new Map(),
  );
  const [message, setMessage] = useState("");
  const invalidDate =
    source === "date" && (from.length !== latest.length || from > latest);
  const meals = invalidDate
    ? []
    : source === "recent"
      ? recentMeals(sync.records)
      : mealsLoggedOn(sync.records, from);

  function choose(meal: LoggedMeal, portion: number | undefined) {
    const next = new Map(chosen);
    if (portion === undefined) next.delete(meal.id);
    else next.set(meal.id, { id: meal.id, meal: meal.data, portion });
    setChosen(next);
  }

  function add() {
    const { added, left } = repeatMeals([...chosen.values()], date, (meal) =>
      sync.put(meal),
    );
    if (!left.length) {
      onAdded(repeatedMessage(added, [], date));
      onClose();
      return;
    }
    // Meals already added drop out, so trying again adds only the rest.
    setChosen(new Map(left.map((pick) => [pick.id, pick])));
    setMessage(
      repeatedMessage(
        added,
        left.map((pick) => pick.meal),
        date,
      ),
    );
  }

  return (
    <>
      <SheetHeader>
        <div className="grid gap-0.5">
          <SheetTitle>{repeatCopy.title}</SheetTitle>
          <SheetDescription>{repeatAddsTo(date)}</SheetDescription>
        </div>
        <Button
          className={sheetCloseClass}
          aria-label="Close"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </SheetHeader>
      <SheetBody>
        <ChoiceField
          label="Choose from"
          items={[
            { value: "recent", label: repeatCopy.recent },
            { value: "date", label: repeatCopy.byDate },
          ]}
          value={source}
          onValueChange={(next) =>
            setSource(next === "date" ? "date" : "recent")
          }
          segmentsClassName="max-w-none"
        />
        {source === "date" && (
          <TextField
            label={repeatCopy.loggedOn}
            type="date"
            value={from}
            max={latest}
            required
            aria-invalid={invalidDate}
            onValueChange={setFrom}
          />
        )}
        {invalidDate ? (
          <p role="alert" className="m-0 text-sm text-missed-soft-foreground">
            Choose a date before {formatDate(date)}.
          </p>
        ) : meals.length ? (
          <ul
            data-slot="repeat-list"
            className="m-0 grid list-none divide-y divide-border rounded-xl border border-border p-0"
          >
            {meals.map((meal) => (
              <RepeatRow
                key={meal.id}
                meal={meal}
                portion={chosen.get(meal.id)?.portion}
                summary={foodSummary(meal.data, tracked)}
                onChange={(portion) => choose(meal, portion)}
              />
            ))}
          </ul>
        ) : (
          <p className={cn(emptyClass, "m-0")}>
            {source === "recent" ? repeatCopy.noRecent : repeatNoneOn(from)}
          </p>
        )}
        {message && (
          <p role="alert" className="m-0 text-sm text-missed-soft-foreground">
            {message}
            {sync.error && <span className="block">{sync.error}</span>}
          </p>
        )}
        <Button
          appearance="primary"
          className="rounded-xl font-bold"
          disabled={invalidDate || chosen.size === 0}
          onClick={add}
        >
          <Icon name="plus" size={16} />
          {addMealsLabel(chosen.size)}
        </Button>
      </SheetBody>
    </>
  );
}

/** One meal to choose, and its portion once chosen. */
function RepeatRow({
  meal,
  portion,
  summary,
  onChange,
}: {
  meal: LoggedMeal;
  /** The chosen portion, or undefined when the meal isn't chosen. */
  portion: number | undefined;
  summary: string;
  onChange: (portion: number | undefined) => void;
}) {
  const described = useId();
  const { name } = meal.data;
  const smaller =
    portion === undefined ? undefined : steppedPortion(meal.data, portion, -1);
  const larger =
    portion === undefined ? undefined : steppedPortion(meal.data, portion, 1);
  return (
    <li
      data-slot="repeat-row"
      className="flex flex-wrap items-center gap-x-3 px-3 py-1"
    >
      <Checkbox
        className="min-w-0 flex-1 basis-40 py-1.5"
        checked={portion !== undefined}
        onCheckedChange={(checked) => onChange(checked ? 1 : undefined)}
        label={
          <span className="grid">
            <span className="text-sm font-semibold wrap-anywhere">{name}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {summary}
            </span>
          </span>
        }
      />
      {portion !== undefined && (
        <div
          data-slot="portion"
          className="ml-auto flex items-center gap-1"
          role="group"
          aria-label={`Portion of ${name}`}
        >
          <Button
            appearance="ghost"
            size="icon"
            className="size-9"
            aria-label={portionStepLabel(name, -1)}
            aria-describedby={described}
            disabled={smaller === undefined}
            onClick={() => smaller !== undefined && onChange(smaller)}
          >
            <Icon name="minus" size={16} />
          </Button>
          <output
            id={described}
            aria-live="polite"
            className="w-10 text-center font-mono text-sm tabular-nums"
          >
            <span aria-hidden="true">{portionLabel(portion)}</span>
            <span className="sr-only">{spokenPortion(portion)}</span>
          </output>
          <Button
            appearance="ghost"
            size="icon"
            className="size-9"
            aria-label={portionStepLabel(name, 1)}
            aria-describedby={described}
            disabled={larger === undefined}
            onClick={() => larger !== undefined && onChange(larger)}
          >
            <Icon name="plus" size={16} />
          </Button>
        </div>
      )}
    </li>
  );
}
