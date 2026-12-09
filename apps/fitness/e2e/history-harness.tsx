/**
 * Draws the History page in the page that imports this module, with no
 * account: the synthetic Strength A workout, finished and saved to memory.
 * Browser checks load a public page, import this module through the dev
 * server, open the workout's correction and measure the real set editor at
 * phone widths.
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
import { History } from "../src/components/history";
import { useSync } from "../src/sync";
import {
  date,
  harnessContainer,
  memoryTransport,
  owner,
  settings,
  workout,
} from "./synthetic-workout";

// Every set done, as a finished workout's sets are.
const transport = memoryTransport({
  ...workout,
  finishedAt: `${date}T08:00:00.000Z`,
  exercises: workout.exercises.map((exercise) => ({
    ...exercise,
    sets: exercise.sets.map((set) => ({
      ...set,
      value: set.value || 8,
      right: exercise.prescription.side ? set.right || 8 : null,
      done: true,
      skipped: false,
    })),
  })),
});

function Account() {
  const sync = useSync(owner, transport);
  const [setInputPending] = useState(() => () => undefined);
  if (!sync.ready) return null;
  return (
    <AccountContext.Provider
      value={{ sync, settings, date, today: date, owner, setInputPending }}
    >
      {/* The app's content column on a page with navigation. */}
      <main
        data-slot="content"
        className="mx-auto w-full max-w-page min-w-0 pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8 lg:pb-16"
      >
        <History />
      </main>
    </AccountContext.Provider>
  );
}

const router = createRouter({
  routeTree: createRootRoute({ component: Account }),
  history: createMemoryHistory({ initialEntries: ["/history"] }),
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
