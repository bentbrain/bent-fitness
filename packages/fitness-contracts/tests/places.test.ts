import { describe, expect, spyOn, test } from "bun:test";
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
    // A name that reads like another meal's label still gets its own.
    const labels = loggedMealNames(["Oats", "Oats", "Oats, 1 of 2"]);
    expect(new Set(labels.map(matchKey)).size).toBe(3);
    expect(matchKey("  Péanut,  BUTTER ")).toBe("peanut butter");
  });

  test("folds letters as the agent bridge does", () => {
    expect(matchKey("Ðumbbell row")).toBe("dumbbell row");
    expect(matchKey("ðumbbell row")).toBe("dumbbell row");
    expect(matchKey("Straße")).toBe("strasse");
    expect(matchKey("STRAẞE")).toBe("strasse");
    expect(matchKey("Ħammer curl")).toBe("hammer curl");
    // Meals whose names fold the same carry their place.
    expect(loggedMealNames(["Ðal", "Dal"])).toEqual([
      "Ðal, 1 of 2",
      "Dal, 2 of 2",
    ]);
  });

  test("resolves the language once per naming pass", () => {
    const device = spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    try {
      loggedMealNames(["Oats", "oats", "Oats, 1 of 2", "Toast"]);
      expect(device).toHaveBeenCalledTimes(1);
    } finally {
      device.mockRestore();
    }
  });

  test("folds for the device's language when the browser names none", () => {
    // Like React Native's, Bun's navigator names no language.
    const options = new Intl.DateTimeFormat().resolvedOptions();
    const device = spyOn(
      Intl.DateTimeFormat.prototype,
      "resolvedOptions",
    ).mockReturnValue({ ...options, locale: "tr-TR" });
    try {
      // In Turkish, "I" is the capital of "ı".
      expect(loggedMealNames(["Ispanak", "ıspanak"])).toEqual([
        "Ispanak, 1 of 2",
        "ıspanak, 2 of 2",
      ]);
    } finally {
      device.mockRestore();
    }
  });
});
