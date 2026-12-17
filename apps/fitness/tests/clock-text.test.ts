import { describe, expect, test } from "bun:test";
import { clockText, clockWords } from "../src/components/session-colours";

// History and Progress show run and Apple Health durations with these.
describe("clockText", () => {
  test("shows minutes and seconds, with hours leading when there are any", () => {
    expect(clockText(5)).toBe("0:05");
    expect(clockText(41 * 60 + 5)).toBe("41:05");
    expect(clockText(3600 + 2 * 60 + 9)).toBe("1:02:09");
    expect(clockText(10 * 3600)).toBe("10:00:00");
  });

  test("rounds to the second before carrying into minutes and hours", () => {
    // A run's minutes are stored as a decimal, so seconds arrive fractional.
    expect(clockText(59.6)).toBe("1:00");
    expect(clockText(3599.5)).toBe("1:00:00");
    expect(clockText(24.6 * 60)).toBe("24:36");
  });

  test("shows no time below zero", () => {
    expect(clockText(-3)).toBe("0:00");
  });
});

describe("clockWords", () => {
  test("names minutes and seconds in the singular or plural", () => {
    expect(clockWords(41 * 60 + 5)).toBe("41 minutes 5 seconds");
    expect(clockWords(61)).toBe("1 minute 1 second");
    expect(clockWords(120)).toBe("2 minutes");
    expect(clockWords(45)).toBe("45 seconds");
  });

  test("rounds to the second and says zero seconds for no time", () => {
    expect(clockWords(59.6)).toBe("1 minute");
    expect(clockWords(0.2)).toBe("0 seconds");
    expect(clockWords(-3)).toBe("0 seconds");
  });
});
