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

// The agent bridge's letter folding, from `foldText` in @ui-sdk/core, which
// the package keeps private. Keep the two the same: the website's tests
// compare them letter by letter.
const latinLetters = [..."abcdefghijklmnopqrstuvwxyz"];
const diacritics = /\p{Diacritic}/gu;
const latin = /\p{Script=Latin}/u;
const ascii = /^\p{ASCII}*$/u;
const specialCase = /^(tr|az|lt)\b/i;

function localeOf(tag: string | undefined) {
  try {
    return Intl.getCanonicalLocales(
      tag ? tag.split(/[.@]/)[0]?.replaceAll("_", "-") : [],
    )[0];
  } catch {
    return undefined;
  }
}

/**
 * The language letters fold for: the browser's first one, as the bridge
 * uses, or the device's where `navigator` names none, as in the iPhone app.
 */
function userLocale() {
  const tag =
    typeof navigator === "undefined"
      ? undefined
      : (navigator.languages?.[0] ?? navigator.language);
  return localeOf(tag ?? Intl.DateTimeFormat().resolvedOptions().locale);
}

function folderFor(locale: string | undefined) {
  const collator = new Intl.Collator(locale, {
    sensitivity: "base",
    usage: "search",
  });
  const lower = specialCase.test(locale ?? "")
    ? (text: string) => text.toLocaleLowerCase(locale)
    : (text: string) => text.toLowerCase();
  const chars = new Map<string, string>();
  const foldChar = (char: string) => {
    const known = chars.get(char);
    if (known !== undefined) return known;
    const lowered = lower(char);
    if (char < "\x80") {
      chars.set(char, lowered);
      return lowered;
    }
    const stripped = lower(char.normalize("NFD").replace(diacritics, ""));
    let folded: string | undefined;
    if (
      stripped.length === char.length &&
      stripped !== lowered &&
      collator.compare(char, stripped) === 0
    ) {
      folded = stripped;
    } else if (latin.test(char)) {
      folded = latinLetters.find(
        (letter) => collator.compare(char, letter) === 0,
      );
    }
    folded ??= lowered.length === char.length ? lowered : char;
    chars.set(char, folded);
    return folded;
  };
  return (text: string) => {
    if (ascii.test(text)) return lower(text);
    let folded = "";
    for (const char of text) folded += foldChar(char);
    return folded;
  };
}

const folders = new Map<string | undefined, (text: string) => string>();

/**
 * A `matchKey` that folds letters for the person's language as it reads now.
 * Make one per naming pass, so the pass resolves the language once.
 */
export function labelMatcher() {
  const locale = userLocale();
  const fold = folders.get(locale) ?? folderFor(locale);
  folders.set(locale, fold);
  return (text: string) =>
    fold(text.replace(/[ßẞ]/g, "ss"))
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
}

/**
 * Text as the agent bridge compares labels: by whole words, regardless of
 * case, accents, punctuation and spacing, with letters folded as the bridge
 * folds them for the person's language.
 */
export function matchKey(text: string) {
  return labelMatcher()(text);
}

/**
 * A label for each of `names` whose `key` differs from the others'. Names
 * with the same key get their place among them through `placed`, as in
 * "Oats, 1 of 2". A name like another's label, such as one named
 * "Oats, 1 of 2", gets its place again until every label's key differs.
 */
export function distinctNames(
  names: readonly string[],
  placed: (label: string, place: string) => string,
  key: (label: string) => string,
) {
  let labels = [...names];
  // Each pass lengthens only the labels whose keys still match, so the
  // keys differ after at most one pass per name.
  for (let pass = 0; pass <= names.length; pass++) {
    const places = placesAmong(labels.map(key));
    if (places.every((place) => place === undefined)) break;
    labels = labels.map((label, index) => {
      const place = places[index];
      return place ? placed(label, place) : label;
    });
  }
  return labels;
}

/**
 * How the actions of each logged meal name it: its name, then its place
 * among the day's meals whose names read the same, as in "Oats, 1 of 2".
 */
export function loggedMealNames(names: readonly string[]) {
  return distinctNames(
    names,
    (label, place) => `${label}, ${place}`,
    labelMatcher(),
  );
}
