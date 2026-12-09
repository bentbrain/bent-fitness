import { expect, test } from "bun:test";
import { unavailableRetryStarts, unavailableRetryWait } from "../src/app";

test("a first load that finds account services unavailable waits longer each time", () => {
  expect(unavailableRetryWait(1, 0)).toBe(1000);
  expect(unavailableRetryWait(2, 1200)).toBe(2000);
  expect(unavailableRetryWait(3, 3400)).toBe(4000);
  expect(unavailableRetryWait(4, 7600)).toBe(8000);
});

test("a first load runs again only within 20 seconds of its first run", () => {
  expect(unavailableRetryWait(4, 12_000)).toBe(8000);
  expect(unavailableRetryWait(4, 12_001)).toBeNull();
  expect(unavailableRetryWait(5, 15_800)).toBeNull();
  expect(unavailableRetryWait(1, 19_500)).toBeNull();
  expect(unavailableRetryStarts(20_000)).toBe(true);
  expect(unavailableRetryStarts(20_001)).toBe(false);
});
