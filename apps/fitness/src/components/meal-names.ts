import { nutrientInfo, nutrients } from "@bent/fitness-contracts/domain";
import type { Nutrient } from "@bent/fitness-contracts/domain";
import { labelMatcher, matchKey } from "@bent/fitness-contracts/places";

export { matchKey };

type Values = { name: string; calories: number; protein: number } & Partial<
  Record<Nutrient, number>
>;
const fields = ["calories", "protein", ...nutrients] as const;

function field(value: number | undefined, key: (typeof fields)[number]) {
  const label =
    key === "calories"
      ? "kcal"
      : key === "protein"
        ? "protein"
        : nutrientInfo[key].label.toLowerCase();
  if (value === undefined) return `no ${label}`;
  return key === "calories" ? `${value} kcal` : `${value}g ${label}`;
}

/**
 * What tells saved meals that share a name apart, by id: the exact stored
 * values of the fields where they differ, whether or not those nutrients are
 * tracked. Meals with a name of their own get none.
 */
export function variantNames(meals: { id: string; data: Values }[]) {
  const key = labelMatcher();
  const groups = new Map<string, typeof meals>();
  for (const meal of meals) {
    const name = key(meal.data.name);
    groups.set(name, [...(groups.get(name) ?? []), meal]);
  }
  const names = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const differing = fields.filter(
      (key) => new Set(group.map((meal) => meal.data[key])).size > 1,
    );
    for (const meal of group)
      names.set(
        meal.id,
        differing.map((key) => field(meal.data[key], key)).join(" · "),
      );
  }
  return names;
}

/**
 * The Add and Remove labels of each saved meal, by id. Each names the meal's
 * place in the list before its title, so no label matches another however a
 * title is written, and meals that share a name add what tells them apart.
 */
export function savedMealLabels(
  meals: { id: string; data: Values }[],
  day: string,
) {
  const variants = variantNames(meals);
  return new Map(
    meals.map((meal, index) => {
      const place = `saved meal ${index + 1}: ${meal.data.name}`;
      const variant = variants.get(meal.id);
      const detail = variant ? `, ${variant}` : "";
      return [
        meal.id,
        {
          add: `Add ${place} to ${day}${detail}`,
          remove: `Remove ${place}${detail}`,
        },
      ];
    }),
  );
}
