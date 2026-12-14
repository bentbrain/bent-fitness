import { describe, expect, test } from "bun:test";
import { appFeatures, landingCopy, landingHeadline } from "../src/landing";

describe("landing copy", () => {
  test("leads with bringing your own AI only where an assistant can connect", () => {
    expect(landingHeadline(true).join(" ")).toBe(
      "Your fitness. Bring your own AI.",
    );
    expect(landingHeadline(false).join(" ")).toBe(
      "Your fitness, in one place.",
    );
  });

  test("says an assistant is optional", () => {
    expect(landingCopy.aiOptional).toBe(
      "Log directly in byo.fitness or connect an AI assistant to help.",
    );
  });

  test("describes the four parts of the app in order", () => {
    expect(appFeatures.map(({ name }) => name)).toEqual([
      "Week",
      "Workouts",
      "Food",
      "Progress",
    ]);
  });
});
