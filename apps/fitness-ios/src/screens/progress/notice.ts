/**
 * The in-memory status line after completing a workout or changing its results.
 * Each message set is a new notice, so repeating one shows and announces it again.
 */
export function createNotice() {
  let notice: { message: string; workoutId?: string } | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => notice,
    set(message: string, workoutId?: string) {
      if (!message && !notice) return;
      notice = message ? { message, workoutId } : null;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const historyNotice = createNotice();
