import { useEffect, useState } from "react";
import { fitnessOrigin } from "./AccountProvider";
import { setupAvailability, unansweredSetup } from "./setup-availability";
import type { CheckedSetup } from "./setup-availability";

/**
 * Fetches the setup actions the website can currently complete. `answered`
 * turns true once the website's answer has been read.
 */
export function useSetupAvailability() {
  const [setup, setSetup] = useState<CheckedSetup>(unansweredSetup);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${fitnessOrigin}/api/setup`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const parsed = setupAvailability(data);
        if (parsed && !controller.signal.aborted) setSetup({ ...parsed, answered: true });
      })
      .catch(() => {
        // The app's offline setup and sign-in still work without this list.
      });
    return () => controller.abort();
  }, []);
  return setup;
}
