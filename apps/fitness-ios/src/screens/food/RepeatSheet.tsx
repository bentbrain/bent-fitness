import type { JSX } from "react";
import { useLayoutEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { StaticScreenProps } from "@react-navigation/native";
import { trackedNutrients } from "@bent/fitness-contracts/domain";
import {
  addMealsLabel,
  mealsLoggedOn,
  portionLabel,
  portionStepLabel,
  recentMeals,
  repeatAddsTo,
  repeatCopy,
  repeatFromDate,
  repeatMeals,
  repeatNoneOn,
  repeatedMessage,
  spokenPortion,
  steppedPortion,
} from "@bent/fitness-contracts/repeat-meals";
import type { LoggedMeal, RepeatPick } from "@bent/fitness-contracts/repeat-meals";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { DateField, Segmented } from "../../ui/Form";
import { ListSection } from "../../ui/List";
import { Notice, Screen } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { mealSummary } from "./meals";
import { useFoodNavigation } from "./navigation";
import { setFoodNotice } from "./notice";

/** The day the chosen meals are added to. */
export type FoodRepeatParams = { date: string };

/**
 * Chooses recent meals or meals from an earlier day, sets each portion and
 * adds them to the day. Meals already added drop out after a failed save,
 * so adding again never logs one twice.
 */
export function FoodRepeatScreen({ route }: StaticScreenProps<FoodRepeatParams>): JSX.Element {
  const { date } = route.params;
  const { sync, settings } = useConfiguredAccount();
  const navigation = useFoodNavigation();
  const tracked = trackedNutrients(settings);
  const [source, setSource] = useState<"recent" | "date">("recent");
  const [from, setFrom] = useState(() => repeatFromDate(date));
  // Chosen meals by source record, kept when the list changes.
  const [chosen, setChosen] = useState<ReadonlyMap<string, RepeatPick>>(new Map());
  const [message, setMessage] = useState("");
  const meals = source === "recent" ? recentMeals(sync.records) : mealsLoggedOn(sync.records, from);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <IconButton tone="plain" icon="xmark" label="Close" onPress={() => navigation.goBack()} testID="repeat-close" />
      ),
    });
  }, [navigation]);

  function choose(meal: LoggedMeal, portion: number | undefined) {
    const next = new Map(chosen);
    if (portion === undefined) next.delete(meal.id);
    else next.set(meal.id, { id: meal.id, meal: meal.data, portion });
    setChosen(next);
  }

  function add() {
    const { added, left } = repeatMeals([...chosen.values()], date, (meal) => sync.put(meal));
    if (!left.length) {
      setFoodNotice(repeatedMessage(added, [], date));
      haptic("success");
      navigation.goBack();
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
    haptic("error");
  }

  return (
    <Screen testID="screen-food-repeat">
      <AppText tone="muted" className="px-1">
        {repeatAddsTo(date)}
      </AppText>
      <Segmented
        label="Choose from"
        options={[
          { value: "recent", label: repeatCopy.recent },
          { value: "date", label: repeatCopy.byDate },
        ]}
        value={source}
        onChange={setSource}
        testID="repeat-source"
      />
      {source === "date" ? (
        <ListSection>
          <View className="px-4 py-2">
            <DateField
              label={repeatCopy.loggedOn}
              value={from}
              onChange={setFrom}
              maximum={repeatFromDate(date)}
              testID="repeat-date"
            />
          </View>
        </ListSection>
      ) : null}
      {meals.length ? (
        <ListSection testID="repeat-list">
          {meals.map((meal, index) => (
            <RepeatRow
              key={meal.id}
              meal={meal}
              portion={chosen.get(meal.id)?.portion}
              summary={mealSummary(meal.data, tracked)}
              onChange={(portion) => choose(meal, portion)}
              index={index}
            />
          ))}
        </ListSection>
      ) : (
        <AppText tone="muted" className="px-1" testID="repeat-empty">
          {source === "recent" ? repeatCopy.noRecent : repeatNoneOn(from)}
        </AppText>
      )}
      {message ? (
        <Notice tone="danger" testID="repeat-error">
          {message}
        </Notice>
      ) : null}
      {message && sync.error ? (
        <Notice tone="danger" testID="repeat-sync-error">
          {sync.error}
        </Notice>
      ) : null}
      <Button
        label={addMealsLabel(chosen.size)}
        icon="plus"
        disabled={chosen.size === 0}
        onPress={add}
        fullWidth
        testID="repeat-add"
      />
    </Screen>
  );
}

/** One meal to choose, and its portion once chosen. */
function RepeatRow({
  meal,
  portion,
  summary,
  onChange,
  index,
}: {
  meal: LoggedMeal;
  /** The chosen portion, or undefined when the meal isn't chosen. */
  portion: number | undefined;
  summary: string;
  onChange: (portion: number | undefined) => void;
  index: number;
}) {
  const { name } = meal.data;
  const checked = portion !== undefined;
  const smaller = checked ? steppedPortion(meal.data, portion, -1) : undefined;
  const larger = checked ? steppedPortion(meal.data, portion, 1) : undefined;
  return (
    <View className="min-h-16 flex-row items-center gap-1 pr-2">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${name}, ${summary}`}
        accessibilityState={{ checked }}
        onPress={() => {
          haptic("selection");
          onChange(checked ? undefined : 1);
        }}
        className="min-h-16 flex-1 flex-row items-center gap-3 py-3 pl-4 active:opacity-60"
        testID={`repeat-meal-${index}`}
      >
        <Symbol
          name={checked ? "checkmark.circle.fill" : "circle"}
          size={22}
          tintColorClassName={checked ? "accent-primary" : "accent-chevron"}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <AppText weight="medium">{name}</AppText>
          <AppText textRole="footnote" tone="muted" numeric>
            {summary}
          </AppText>
        </View>
      </Pressable>
      {checked ? (
        <View className="flex-row items-center gap-1">
          <IconButton
            icon="minus"
            tone="tinted"
            size="sm"
            label={portionStepLabel(name, -1)}
            disabled={smaller === undefined}
            onPress={() => smaller !== undefined && onChange(smaller)}
            testID={`repeat-smaller-${index}`}
          />
          <AppText
            numeric
            className="min-w-10 text-center font-mono"
            accessibilityLabel={spokenPortion(portion)}
            accessibilityLiveRegion="polite"
          >
            {portionLabel(portion)}
          </AppText>
          <IconButton
            icon="plus"
            tone="tinted"
            size="sm"
            label={portionStepLabel(name, 1)}
            disabled={larger === undefined}
            onPress={() => larger !== undefined && onChange(larger)}
            testID={`repeat-larger-${index}`}
          />
        </View>
      ) : null}
    </View>
  );
}
