import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActionSheetIOS, Alert, Pressable, View } from "react-native";
import { healthFoods, formatDate, formatShortDate, trackedNutrients } from "@bent/fitness-contracts/domain";
import { loggedMealNames } from "@bent/fitness-contracts/places";
import {
  removedMealCopy,
  removedMealMessage,
  restoreMeal,
  restoredMealMessage,
} from "@bent/fitness-contracts/removed-meal";
import type { RemovedMeal } from "@bent/fitness-contracts/removed-meal";
import { repeatCopy } from "@bent/fitness-contracts/repeat-meals";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { Notice } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { TabScreen } from "../../ui/TabScreen";
import { AppText, AppTextInput, Eyebrow } from "../../ui/Text";
import { SelectableChart, useColor, useSelectionColors } from "../../ui/charts";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { DateNav } from "../shared/DateNav";
import { FoodRings } from "./FoodRings";
import {
  blendColor,
  dayLabels,
  daySummary,
  keepMeal,
  keptMealMessage,
  lastSevenDays,
  mealDetails,
  mealFromRegular,
  mealSummary,
  mealsOn,
  regulars,
  weekDescription,
} from "./meals";
import type { Meal } from "./meals";
import { useFoodNavigation } from "./navigation";
import { carriedFoodNotice, setFoodNotice, showRemoval, useFoodNotice } from "./notice";

/** The day's intake against its targets, the day's meals, saved meals and the last seven days. */
export function FoodScreen(): JSX.Element {
  const { sync, settings, date, today } = useConfiguredAccount();
  const navigation = useFoodNavigation();
  const { message: notice, unsaved, removal } = useFoodNotice();
  const removed = removal?.removed;
  const large = useLargeText();
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [name, setName] = useState("");

  // A new day starts without the previous day's messages, apart from the
  // message for meals just copied to it.
  const shownDate = useRef(date);
  useEffect(() => {
    if (shownDate.current === date) return;
    shownDate.current = date;
    setFoodNotice(carriedFoodNotice(date));
    setFailed(false);
  }, [date]);
  useEffect(() => {
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);
  useEffect(() => {
    if (removal) AccessibilityInfo.announceForAccessibility(removal.message);
  }, [removal]);
  // Signing out closes the screen; the next account starts without a message.
  useEffect(() => () => setFoodNotice(""), []);

  const summary = daySummary(sync.records, date, settings);
  const tracked = trackedNutrients(settings);
  const imported = healthFoods(sync.records, date);
  const meals = mealsOn(sync.records, date);
  const saved = regulars(sync.records);
  const logged = sync.records.some((record) => record.data.kind === "meal");
  const week = lastSevenDays(sync.records, date, settings.calories);

  const mealNames = loggedMealNames(meals.map((meal) => meal.data.name));

  function attempt(changed: boolean) {
    setFailed(!changed);
    if (!changed) haptic("error");
    return changed;
  }

  /** Adds logged food to Saved meals again, without logging it twice. */
  function keepUnsaved(meal: Meal) {
    const kept = keepMeal(sync.records, meal, (saved) => sync.put(saved));
    setFoodNotice(keptMealMessage(meal, kept), {
      removal: removed ? removal : undefined,
      unsaved: kept === "notSaved" ? meal : undefined,
    });
    haptic(kept === "notSaved" ? "error" : "success");
  }

  /** Adds the food just removed back to its day. */
  function undoRemoval(meal: RemovedMeal) {
    const restored = restoreMeal(sync, meal);
    const failedAgain = restored === "notRestored";
    showRemoval({
      message: restoredMealMessage(meal.data, restored),
      removed: failedAgain ? meal : undefined,
      warning: failedAgain,
    });
    if (attempt(!failedAgain)) haptic("success");
  }

  function addFood() {
    const typed = name.trim();
    navigation.navigate("FoodMeal", typed ? { date, name: typed } : { date });
    setName("");
  }

  function edit(meal: (typeof meals)[number]) {
    navigation.navigate("FoodMeal", { date, mealId: meal.id });
  }

  function remove(meal: (typeof meals)[number]) {
    Alert.alert(`Remove ${meal.data.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          if (!attempt(sync.put(null, meal.id, meal.revision))) return;
          showRemoval({
            message: removedMealMessage(meal.data),
            removed: { id: meal.id, restoreId: crypto.randomUUID(), data: meal.data },
          });
          haptic("success");
        },
      },
    ]);
  }

  function actions(meal: (typeof meals)[number]) {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: meal.data.name,
        options: ["Edit", "Remove", "Cancel"],
        destructiveButtonIndex: 1,
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) edit(meal);
        if (index === 1) remove(meal);
      },
    );
  }

  return (
    <TabScreen
      title="Food"
      testID="screen-food"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void sync.refresh().finally(() => setRefreshing(false));
      }}
      subtitle={<DateNav screen="food" className="mt-2" />}
    >
      <View className="gap-5">
        <FoodRings summary={summary} />

        <View className={cn("gap-2", large ? "flex-col" : "flex-row items-center")}>
          <View className={cn("justify-center", !large && "flex-1")}>
            <AppTextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. “2 eggs on toast”"
              accessibilityLabel="Food name"
              accessibilityHint="Add opens the form with this name."
              returnKeyType="next"
              onSubmitEditing={addFood}
              autoCapitalize="sentences"
              className="pl-10"
              // The food form's name limit, so the name it opens with can be saved.
              maxLength={160}
              testID="food-name"
            />
            <View
              className="absolute left-3.5"
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Symbol name="fork.knife" size={15} tintColorClassName="accent-icon" />
            </View>
          </View>
          <Button
            label="Add"
            icon="plus"
            accessibilityLabel="Add food"
            fullWidth={large}
            onPress={addFood}
            testID="food-add"
          />
        </View>
      </View>

      {notice ? (
        <Notice
          tone={unsaved ? "warning" : "success"}
          testID="food-notice"
          action={
            unsaved ? (
              <Button
                label="Add to Saved meals"
                icon="plus"
                tone="secondary"
                size="compact"
                onPress={() => keepUnsaved(unsaved)}
                testID="food-notice-save-meal"
              />
            ) : null
          }
        >
          {notice}
        </Notice>
      ) : null}
      {removal ? (
        <Notice
          tone={removal.warning ? "warning" : "success"}
          testID="food-removal-notice"
          action={
            removed ? (
              <Button
                label={removedMealCopy.undo}
                icon="arrow.uturn.backward"
                tone="secondary"
                size="compact"
                onPress={() => undoRemoval(removed)}
                testID="food-notice-undo"
              />
            ) : null
          }
        >
          {removal.message}
        </Notice>
      ) : null}
      {(failed || unsaved) && sync.error ? (
        <Notice tone="danger" testID="food-sync-error">
          {sync.error}
        </Notice>
      ) : null}

      <View className="gap-2" testID="food-meals">
        <View className="min-h-5 flex-row items-end justify-between gap-3 px-1">
          <Eyebrow accessibilityRole="header">{date === today ? "Today" : formatShortDate(date)}</Eyebrow>
          {logged ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={repeatCopy.open}
              hitSlop={10}
              onPress={() => navigation.navigate("FoodRepeat", { date })}
              className="flex-row items-center gap-1 active:opacity-60"
              testID="food-repeat"
            >
              <Symbol name="doc.on.doc" size={12} weight="semibold" tintColorClassName="accent-foreground" />
              <AppText textRole="footnote" weight="semibold" className="underline">
                {repeatCopy.open}
              </AppText>
            </Pressable>
          ) : null}
        </View>
        <View className="overflow-hidden rounded-group border border-border bg-grouped-card border-continuous">
          {imported.map((food) => (
            <View key={food.id} className="flex-row items-center gap-3 border-b border-separator px-4 py-3">
              <View className="flex-1">
                <AppText weight="semibold">{food.name}</AppText>
                <AppText textRole="footnote" tone="muted">
                  {food.name === "Apple Health" ? "" : "Apple Health · "}
                  {food.summary}
                </AppText>
              </View>
              <IconButton
                icon="xmark"
                label={`Remove ${food.name}`}
                size="sm"
                tone="secondary"
                onPress={() =>
                  Alert.alert(
                    "Remove imported nutrition?",
                    "This removes the entry from byo.fitness. It stays in Apple Health.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Remove",
                        style: "destructive",
                        onPress: () => {
                          for (const record of food.records) sync.put(null, record.id, record.revision);
                        },
                      },
                    ],
                  )
                }
              />
            </View>
          ))}
          {meals.length ? (
            meals.map((meal, index) => (
              <View key={meal.id}>
                {index > 0 ? <View className="ml-4 h-px bg-separator" /> : null}
                <MealRow
                  name={meal.data.name}
                  spokenName={mealNames[index] ?? meal.data.name}
                  calories={Math.round(meal.data.calories)}
                  protein={Math.round(meal.data.protein)}
                  summary={mealSummary(meal.data, tracked)}
                  extra={mealDetails(meal.data, tracked)}
                  onPress={() => edit(meal)}
                  onActions={() => actions(meal)}
                  onRemove={() => remove(meal)}
                  index={index}
                />
              </View>
            ))
          ) : imported.length ? null : (
            <View className="gap-0.5 px-4 py-3.5" accessible>
              <AppText weight="medium">No food recorded for this date</AppText>
              <AppText textRole="footnote" tone="muted">
                Add a meal or choose a saved meal.
              </AppText>
            </View>
          )}
        </View>
      </View>

      <View className="gap-2" testID="food-saved-meals">
        <View className="min-h-5 flex-row items-end justify-between gap-3 px-1">
          <Eyebrow accessibilityRole="header">Saved meals</Eyebrow>
          {saved.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Manage saved meals"
              hitSlop={10}
              onPress={() => navigation.navigate("FoodSavedMeals")}
              className="active:opacity-60"
              testID="saved-meals-manage"
            >
              <AppText textRole="footnote" weight="semibold" className="underline">
                Manage
              </AppText>
            </Pressable>
          ) : null}
        </View>
        {saved.length ? (
          <View className="flex-row flex-wrap gap-2">
            {saved.map((item, index) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.data.name}, ${mealSummary(item.data, tracked)}`}
                accessibilityHint={`Adds it to ${formatDate(date)}`}
                onPress={() => {
                  if (attempt(sync.put(mealFromRegular(item.data, date)))) {
                    setFoodNotice(`Added ${item.data.name} for ${formatDate(date)}.`);
                    haptic("success");
                  }
                }}
                className="min-h-9 max-w-full flex-row items-center gap-1.5 rounded-full border border-border-strong bg-card px-3.5 py-1.5 border-continuous active:opacity-70"
                testID={`saved-meal-add-${index}`}
              >
                <Symbol name="plus" size={12} weight="semibold" tintColorClassName="accent-foreground" />
                <AppText textRole="footnote" weight="medium" className="shrink">
                  {item.data.name}
                </AppText>
              </Pressable>
            ))}
          </View>
        ) : (
          <View className="gap-0.5 px-1" accessible>
            <AppText weight="medium">No saved meals yet</AppText>
            <AppText textRole="footnote" tone="muted">
              Turn on Add to Saved meals when you add food to reuse it here with one tap.
            </AppText>
          </View>
        )}
      </View>

      <WeekChart week={week} target={settings.calories} today={today} />

      <Button
        label="Change targets"
        icon="target"
        tone="plain"
        size="compact"
        onPress={() => navigation.navigate("Profile")}
        testID="food-change-targets"
      />
    </TabScreen>
  );
}

/** One meal: its name, kcal and protein. Tap to edit; the more button edits or removes it. */
function MealRow({
  name,
  calories,
  protein,
  summary,
  extra,
  onPress,
  onActions,
  onRemove,
  index,
  spokenName,
}: {
  name: string;
  /** The name its actions use, with its place among meals whose names read the same, as in "Oats, 1 of 2". */
  spokenName: string;
  calories: number;
  protein: number;
  summary: string;
  /** What the meal records beyond kcal and protein, such as "40g carbs · 250 g serving". */
  extra: string;
  onPress: () => void;
  onActions: () => void;
  onRemove: () => void;
  index: number;
}) {
  const large = useLargeText();
  return (
    <View className="flex-row items-center gap-1 pr-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${spokenName}, ${summary}`}
        accessibilityHint="Edits this food"
        accessibilityActions={[{ name: "remove", label: "Remove" }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "remove") onRemove();
        }}
        onPress={() => {
          haptic("selection");
          onPress();
        }}
        className={cn(
          "min-h-13 flex-1 gap-x-3 gap-y-1 py-3 pl-4 active:opacity-60",
          large ? "flex-col" : "flex-row items-center",
        )}
        testID={`meal-edit-${index}`}
      >
        <View className={cn("min-w-0 gap-0.5", !large && "flex-1")}>
          <AppText weight="medium">{name}</AppText>
          {extra ? (
            <AppText textRole="caption" tone="muted" numeric>
              {extra}
            </AppText>
          ) : null}
        </View>
        <View className="flex-row items-baseline gap-3">
          <AppText weight="medium" numeric className="font-mono">
            {calories}
          </AppText>
          <AppText textRole="footnote" tone="muted" numeric className="min-w-10 text-right font-mono">
            {`${protein} g`}
          </AppText>
        </View>
      </Pressable>
      <IconButton
        icon="ellipsis"
        tone="plain"
        size="sm"
        label={`More for ${spokenName}`}
        onPress={onActions}
        testID={`meal-more-${index}`}
      />
    </View>
  );
}

/** Calories for the last seven days against the target, drawn as a dashed line. Today's bar is faint until the day ends. */
function WeekChart({ week, target, today }: { week: ReturnType<typeof lastSevenDays>; target: number; today: string }) {
  const bar = useColor("--color-primary");
  const screen = useColor("--color-screen");
  const line = useColor("--color-done");
  const selection = useSelectionColors();
  const faint = bar && screen ? blendColor(bar, screen, 0.35) : bar;
  return (
    <View className="gap-2" testID="food-week">
      <Eyebrow accessibilityRole="header" className="px-1">
        Last 7 days
      </Eyebrow>
      <SelectableChart
        height={168}
        label={weekDescription(week.days, target)}
        testID="food-week-chart"
        chart={{
          kind: "bar",
          bars: week.days.map((day) => ({ x: day.label, y: day.calories, color: day.day === today ? faint : bar })),
          target,
          showAxes: true,
          cornerRadius: 4,
          animate: true,
          labels: dayLabels(week.days, target),
          colors: { ...selection, target: line },
        }}
      />
    </View>
  );
}
