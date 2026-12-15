import { expect, test } from "bun:test";
import { createMotionSetting } from "../src/logic/reduce-motion";

/** A synthetic Reduce Motion source whose first reading resolves on demand. */
function source() {
  let answer: (reduced: boolean) => void = () => {};
  let changed: (reduced: boolean) => void = () => {};
  let reads = 0;
  return {
    reads: () => reads,
    answer: (reduced: boolean) => answer(reduced),
    change: (reduced: boolean) => changed(reduced),
    read: () => {
      reads++;
      return new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    },
    watch: (listener: (reduced: boolean) => void) => {
      changed = listener;
    },
  };
}

test("motion waits for the first reading, then later screens know it at once", async () => {
  const system = source();
  const setting = createMotionSetting(system);
  let updates = 0;
  const stop = setting.subscribe(() => updates++);
  expect(setting.allowed()).toBe(false);
  system.answer(false);
  await Promise.resolve();
  expect(setting.allowed()).toBe(true);
  expect(updates).toBe(1);

  // A title that mounts later, such as the compact bar title, starts moving.
  const later = setting.subscribe(() => {});
  expect(setting.allowed()).toBe(true);
  expect(system.reads()).toBe(1);
  stop();
  later();
});

test("a Reduce Motion change wins over a slower first reading", async () => {
  const system = source();
  const setting = createMotionSetting(system);
  const stop = setting.subscribe(() => {});
  system.change(true);
  system.answer(false);
  await Promise.resolve();
  expect(setting.allowed()).toBe(false);
  system.change(false);
  expect(setting.allowed()).toBe(true);
  stop();
});
