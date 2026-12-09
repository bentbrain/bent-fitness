/**
 * Draws the workout screen in the page that imports this module, with no
 * account: the synthetic Strength A workout in progress, saved to memory.
 * Browser checks load a public page, import this module through the dev
 * server and measure the real workout components at phone widths.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { AccountContext } from "../src/components/account-context";
import { WorkoutEditor } from "../src/components/workout";
import { useSync } from "../src/sync";
import {
  date,
  harnessContainer,
  memoryTransport,
  owner,
  settings,
  workout,
  workoutId,
} from "./synthetic-workout";

const transport = memoryTransport(workout);

function Harness() {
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

// The workout screen asks before leaving through the app's router, so the
// harness gives it one that stays on the workout.
const router = createRouter({
  routeTree: createRootRoute({ component: Harness }),
  history: createMemoryHistory({
    initialEntries: [`/workout?workoutId=${workoutId}`],
  }),
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
