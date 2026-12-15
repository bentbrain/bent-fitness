/** Where the Reduce Motion setting comes from: a first reading and later changes. */
export type ReduceMotionSource = {
  read(): Promise<boolean>;
  watch(listener: (reduced: boolean) => void): void;
};

/**
 * The Reduce Motion setting, read once for the whole app. Components that
 * mount later know the answer straight away, so Bounce on a newly shown
 * title starts moving from its first drawing. Motion waits until iOS says
 * Reduce Motion is off, and a change event wins over the first reading.
 */
export function createMotionSetting(source: ReduceMotionSource) {
  let reduced: boolean | undefined;
  let started = false;
  const listeners = new Set<() => void>();

  function set(value: boolean) {
    if (reduced === value) return;
    reduced = value;
    for (const listener of [...listeners]) listener();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!started) {
        started = true;
        let changed = false;
        source.watch((value) => {
          changed = true;
          set(value);
        });
        void source.read().then(
          (value) => {
            if (!changed) set(value);
          },
          () => {},
        );
      }
      return () => {
        listeners.delete(listener);
      };
    },
    allowed: () => reduced === false,
  };
}
