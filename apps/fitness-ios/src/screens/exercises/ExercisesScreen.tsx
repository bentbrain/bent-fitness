import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { Exercise, Settings } from "@bent/fitness-contracts/domain";
import { matchesExerciseName, customExerciseFor, exerciseTileNames } from "@bent/fitness-contracts/custom";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { useAccount } from "../../account/AccountProvider";
import { haptic } from "../../ui/haptics";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { TabScreen } from "../../ui/TabScreen";
import { AppText, AppTextInput } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { ExerciseThumb, guideFor, writtenLabel } from "../shared/exercise";
import {
  filterCatalogue,
  libraryOrder,
  measuredExercise,
  routineFacts,
  routineKind,
  routinesText,
  routinesWith,
  rowFacts,
  spokenFacts,
} from "./library";
import type { CatalogueFilter } from "./library";

/** The exercise catalogue: exercises in the user's routines first, then the rest, with a filter per routine. */
export function ExercisesScreen() {
  const { settings } = useAccount();
  const routines = settings?.routines ?? [];
  const library = libraryOrder(settings);
  const [query, setQuery] = useState("");
  const [chosen, setFilter] = useState<CatalogueFilter>({ kind: "all" });
  const unplanned = library.some((exercise) => !routinesWith(routines, exercise.id).length);
  const filters: { key: string; label: string; name?: string; filter: CatalogueFilter; kind?: SessionKind }[] = [
    { key: "all", label: "All", filter: { kind: "all" } },
    ...routines.map((routine) => ({
      key: routine.id,
      label: routine.name,
      // Routine names are free text, so each chip's name ends in "routine" and none
      // shares a fixed filter's name, as on the website.
      name: `${routine.name} routine`,
      filter: { kind: "routine", id: routine.id } as const,
      kind: settings ? routineKind(settings, routine) : undefined,
    })),
    ...(unplanned && routines.length
      ? [{ key: "unplanned", label: "Not in your routines", filter: { kind: "unplanned" } as const }]
      : []),
  ];
  // A filter whose routine or exercises are gone falls back to All, for the chips and the list alike.
  const active = filters.find((item) => sameFilter(item.filter, chosen)) ?? filters[0];
  const filter: CatalogueFilter = active?.filter ?? { kind: "all" };
  const shown = filterCatalogue(library, routines, filter).filter((ex) => matchesExerciseName(ex.name, query));
  const routineId = filter.kind === "routine" ? filter.id : undefined;
  const rows = shown.map((exercise) => rowOf(settings, exercise, routineId));
  // Each row's name holds no other row's whole name, as on the website.
  const names = exerciseTileNames(
    rows.map(({ exercise, facts, written }) => ({ name: exercise.name, facts, written })),
  );
  const showsUnplanned = shown.some((exercise) => !routinesWith(routines, exercise.id).length);
  return (
    <TabScreen
      title="Exercises"
      testID="exercises-screen"
      subtitle={
        filters.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-4 mt-3"
            contentContainerClassName="gap-2 px-4"
            testID="exercises-filters"
          >
            {filters.map((item) => {
              const selected = item.key === active?.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityLabel={item.name ?? item.label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    haptic("selection");
                    setFilter(item.filter);
                  }}
                  className={cn(
                    "min-h-9 flex-row items-center gap-1.5 rounded-full border px-3.5 border-continuous active:opacity-70",
                    selected ? "border-volt bg-volt" : "border-border-strong bg-card",
                  )}
                  testID={`exercises-filter-${item.key}`}
                >
                  {item.kind ? <SessionSwatch kind={item.kind} size="xs" /> : null}
                  <AppText textRole="footnote" weight="semibold" tone={selected ? "onVolt" : "default"}>
                    {item.label}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : undefined
      }
    >
      <View className="gap-3">
        <AppTextInput
          accessibilityLabel="Search exercises"
          placeholder="Search exercises"
          autoCorrect={false}
          clearButtonMode="while-editing"
          value={query}
          onChangeText={setQuery}
        />
        {!rows.length ? (
          <AppText textRole="footnote" tone="secondary">
            No exercises match this search and filter.
          </AppText>
        ) : null}
        <View className="gap-2" testID="exercises-list">
          {rows.map((row, index) => (
            <ExerciseRow key={row.exercise.id} row={row} name={names[index] ?? row.exercise.name} />
          ))}
        </View>
        {showsUnplanned ? (
          <AppText textRole="footnote" tone="muted" className="px-1">
            Add an exercise to a routine from Repeating week in Settings.
          </AppText>
        ) : null}
      </View>
    </TabScreen>
  );
}

function sameFilter(a: CatalogueFilter, b: CatalogueFilter) {
  if (a.kind === "routine" && b.kind === "routine") return a.id === b.id;
  return a.kind === b.kind;
}

/**
 * What one exercise's row shows: its facts, whether it was written for the
 * account and the routines that use it. With a routine's filter on, the facts
 * are that routine's.
 */
function rowOf(settings: Settings | undefined, exercise: Exercise, routineId?: string) {
  const entries = routineFacts(settings, exercise.id);
  const chosen = entries.filter((entry) => entry.routineId === routineId);
  const shown = chosen.length ? chosen : entries;
  const written = !guideFor(exercise.id) && Boolean(customExerciseFor(settings, exercise.id));
  const facts = rowFacts(shown, measuredExercise(settings, exercise.id) ?? exercise);
  // Routines with different prescriptions are each read with their own.
  const spoken = new Set(shown.map((entry) => entry.facts)).size > 1 ? spokenFacts(shown) : null;
  const where = spoken ?? routinesText(entries.map(({ name }) => name));
  return { exercise, entries, written, facts, where };
}

/** One exercise: its picture, name, prescription and a swatch for each routine that uses it. */
function ExerciseRow({ row, name }: { row: ReturnType<typeof rowOf>; name: string }) {
  const navigation = useNavigation();
  const large = useLargeText();
  const { exercise, entries, written, facts, where } = row;
  return (
    <Pressable
      testID={`exercise-row-${exercise.id}`}
      accessibilityRole="button"
      // VoiceOver reads the routines after the shared name, as the website
      // reads them as the tile's description.
      accessibilityLabel={`${name}. ${where}`}
      accessibilityHint="Opens How to"
      onPress={() => {
        haptic("selection");
        navigation.navigate("Tabs", {
          screen: "ExercisesTab",
          params: { screen: "Exercise", params: { id: exercise.id } },
        });
      }}
      className={cn(
        "gap-3 rounded-card border border-border bg-card p-3 border-continuous active:bg-card-alt",
        large ? "flex-col" : "flex-row items-center",
      )}
    >
      <ExerciseThumb id={exercise.id} width={large ? 104 : 88} />
      <View className="min-w-0 flex-1 gap-1">
        <AppText weight="semibold">{exercise.name}</AppText>
        <AppText textRole="footnote" tone="secondary" numeric>
          {facts}
        </AppText>
        {written ? (
          <AppText textRole="caption" weight="semibold" tone="primary">
            {writtenLabel}
          </AppText>
        ) : null}
        {entries.length ? (
          <View className="mt-0.5 flex-row gap-1">
            {entries.map(({ routineId, kind }) => (
              <SessionSwatch key={routineId} kind={kind} size="sm" />
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
