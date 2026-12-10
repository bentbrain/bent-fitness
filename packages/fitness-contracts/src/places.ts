const combiningMarks = /\p{Mn}/gu;

/**
 * Each item's place among the items that share its key, such as "1 of 2", in
 * list order. Items with a key of their own get none.
 */
export function placesAmong(keys: readonly string[]) {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const seen = new Map<string, number>();
  return keys.map((key) => {
    const count = counts.get(key) ?? 0;
    if (count < 2) return undefined;
    const place = (seen.get(key) ?? 0) + 1;
    seen.set(key, place);
    return `${place} of ${count}`;
  });
}

/**
 * Normalises a label for duplicate checks: whole words, lowercase, without
 * accents, punctuation or extra spacing.
 */
export function matchKey(text: string) {
  return text
    .replace(/[ßẞ]/g, "ss")
    .normalize("NFD")
    .replace(combiningMarks, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * A label for each of `names`, appending its place via `placed` when multiple
 * items share the same `key` (such as "Oats, 1 of 2").
 */
export function distinctNames(
  names: readonly string[],
  placed: (label: string, place: string) => string,
  key: (label: string) => string,
) {
  const places = placesAmong(names.map(key));
  return names.map((name, index) => {
    const place = places[index];
    return place ? placed(name, place) : name;
  });
}

/**
 * How the actions of each logged meal name it: its name, then its place
 * among the day's meals whose names read the same, as in "Oats, 1 of 2".
 */
export function loggedMealNames(names: readonly string[]) {
  return distinctNames(names, (label, place) => `${label}, ${place}`, matchKey);
}
