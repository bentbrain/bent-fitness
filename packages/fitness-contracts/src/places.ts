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

// Letters that Unicode normalization leaves whole.
const folded: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ı: "i",
  þ: "th",
};

/**
 * Text as the agent bridge compares labels: by whole words, regardless of
 * case, accents, punctuation and spacing.
 */
export function matchKey(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßæœøłđıþ]/g, (letter) => folded[letter] ?? letter)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * How the actions of each logged meal name it: its name, then its place
 * among the day's meals whose names read the same, as in "Oats, 1 of 2".
 * A meal whose own name reads like another's label, such as one named
 * "Oats, 1 of 2", adds its place again until every label reads differently.
 */
export function loggedMealNames(names: readonly string[]) {
  let labels = [...names];
  // Each pass lengthens only the labels that still read the same, so the
  // labels differ after at most one pass per meal.
  for (let pass = 0; pass <= names.length; pass++) {
    const places = placesAmong(labels.map(matchKey));
    if (places.every((place) => place === undefined)) break;
    labels = labels.map((label, index) => {
      const place = places[index];
      return place ? `${label}, ${place}` : label;
    });
  }
  return labels;
}
