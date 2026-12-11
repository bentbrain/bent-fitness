/**
 * The workout screen with a synthetic account and no sign-in, for the
 * browser harnesses: the synthetic Strength A workout in progress, saved
 * to `transport`.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AccountContext } from "../src/components/account-context";
import { WorkoutEditor } from "../src/components/workout";
import { useSync } from "../src/sync";
import type { Transport } from "../src/sync";
import {
  date,
  harnessContainer,
  owner,
  settings,
  workoutId,
} from "./synthetic-workout";

function Harness({ transport }: { transport: Transport }) {
  const sync = useSync(owner, transport);
  const [setInputPending] = useState(() => () => undefined);
  const entry = sync.records.find((record) => record.id === workoutId);
  if (!sync.ready || entry?.data.kind !== "workout") return null;
  return (
    <AccountContext.Provider
      value={{ sync, settings, date, today: date, owner, setInputPending }}
    >
      {/* The app's content column while a workout takes over the header. */}
      <main
        data-slot="content"
        className="mx-auto w-full max-w-[80rem] min-w-0 pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pb-[calc(var(--rest-dock,8rem)+max(0.75rem,env(safe-area-inset-bottom))+1rem)] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8"
      >
        <WorkoutEditor
          entry={{ ...entry, data: entry.data }}
          settings={settings}
          sync={sync}
          onFinish={() => undefined}
          onDiscard={() => undefined}
        />
      </main>
    </AccountContext.Provider>
  );
}

/** Draws the workout screen in its own root, saving to `transport`. */
export function renderWorkoutHarness(transport: Transport) {
  createRoot(harnessContainer()).render(<Harness transport={transport} />);
}
