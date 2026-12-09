import { describe, expect, test } from "bun:test";
import { loggedMealNames, matchKey, placesAmong } from "../src/places";

describe("places among items that read the same", () => {
  test("only items that share a key get a place, in list order", () => {
    expect(placesAmong(["a", "b", "a", "c", "a"])).toEqual([
      "1 of 3",
      undefined,
      "2 of 3",
      undefined,
      "3 of 3",
    ]);
    expect(placesAmong([])).toEqual([]);
  });

  test("logged meals whose names read the same carry their place", () => {
    expect(loggedMealNames(["Oats", "Toast", "oats!"])).toEqual([
      "Oats, 1 of 2",
      "Toast",
      "oats!, 2 of 2",
    ]);
    expect(loggedMealNames(["Oats"])).toEqual(["Oats"]);
  });

  test("normalises case, accents, punctuation and sharp s", () => {
    expect(matchKey("  Péanut,  BUTTER ")).toBe("peanut butter");
    expect(matchKey("Chicken·Rice")).toBe("chicken rice");
    expect(matchKey("Straße")).toBe("strasse");
    expect(matchKey("STRAẞE")).toBe("strasse");
    expect(loggedMealNames(["Café", "Cafe"])).toEqual([
      "Café, 1 of 2",
      "Cafe, 2 of 2",
    ]);
  });
});
