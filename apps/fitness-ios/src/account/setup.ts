import { useEffect, useState } from "react";
import { fitnessOrigin } from "./AccountProvider";
import { noSetup, setupAvailability } from "./setup-availability";

/** Fetches the setup actions the website can currently complete. */
export function useSetupAvailability() {
  const [setup, setSetup] = useState(noSetup);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${fitnessOrigin}/api/setup`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const parsed = setupAvailability(data);
        if (parsed && !controller.signal.aborted) setSetup(parsed);
      })
      .catch(() => {
        // The app's offline setup and sign-in still work without this list.
      });
    return () => controller.abort();
  }, []);
  return setup;
}
