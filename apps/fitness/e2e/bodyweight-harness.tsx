/**
 * Draws the Bodyweight page in the page that imports this module, with no
 * account: synthetic weigh-ins for the two weeks up to the synthetic day,
 * with none on 3 January, kept in memory. `window.bodyweightHarness`
 * changes them as another device would, and the page loads the change.
 * Browser checks load a public page, import this module through the dev
 * server and use the real page.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { appContract } from "@bent/fitness-contracts";
import { addDays, settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import { AccountContext } from "../src/components/account-context";
import { Bodyweight } from "../src/components/bodyweight";
import { ConfirmDialog } from "../src/components/confirm";
import { useSync } from "../src/sync";
import type { Transport } from "../src/sync";
import { date, harnessContainer, owner, settings } from "./synthetic-workout";

declare global {
  interface Window {
    /** Saves or removes a weigh-in as another device would. */
    bodyweightHarness?: {
      saveElsewhere: (day: string, kg: number) => Promise<boolean>;
      removeElsewhere: (day: string) => Promise<boolean>;
      useCloud?: () => Promise<void>;
    };
  }
}

const updatedAt = new Date().toISOString();
const weighInId = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
let records: RecordEntry[] = [
  { id: settingsId, revision: 1, data: settings, updatedAt },
  ...[
    79.5, 79.4, 79.5, 79.6, 79.4, 79.5, 79.2, 79.1, 79.2, 78.9, 78.8, 0, 78.6,
    78.4,
  ].flatMap((kg, index, all) =>
    kg
      ? [
          {
            id: weighInId(index + 1),
            revision: 1,
            data: {
              kind: "weight" as const,
              date: addDays(date, index - all.length + 1),
              kg,
            },
            updatedAt,
          },
        ]
      : [],
  ),
];

/** Keeps the account's records in memory, applying each save. */
const transport: Transport = {
  load: () => Promise.resolve({ owner, records, contract: appContract }),
  save: (request) => {
    const current = records.find(({ id }) => id === request.id);
    if ((current?.revision ?? 0) !== request.revision)
      return Promise.resolve({ status: "conflict", current: current ?? null });
    const record = request.data
      ? {
          id: request.id,
          revision: request.revision + 1,
          data: request.data,
          updatedAt: new Date().toISOString(),
        }
      : null;
    records = [
      ...records.filter(({ id }) => id !== request.id),
      ...(record ? [record] : []),
    ];
    return Promise.resolve({ status: "saved", first: true, record });
  },
};

function Account() {
  const sync = useSync(owner, transport);
  // Reload the in-memory account through the same sync API the page uses.
  useEffect(() => {
    window.bodyweightHarness = {
      useCloud: sync.conflict ? sync.useCloud : undefined,
      saveElsewhere(day, kg) {
        const current = records.find(
          (record) => record.data.kind === "weight" && record.data.date === day,
        );
        const record = {
          id: current?.id ?? crypto.randomUUID(),
          revision: (current?.revision ?? 0) + 1,
          data: { kind: "weight" as const, date: day, kg },
          updatedAt: new Date().toISOString(),
        };
        records = [...records.filter(({ id }) => id !== record.id), record];
        return sync.retry();
      },
      removeElsewhere(day) {
        records = records.filter(
          (record) =>
            !(record.data.kind === "weight" && record.data.date === day),
        );
        return sync.retry();
      },
    };
    return () => {
      delete window.bodyweightHarness;
    };
  }, [sync]);
  const [setInputPending] = useState(() => () => undefined);
  // The day the page shows, from its address as on the real page.
  const shown = useRouterState({
    select: (state) => {
      const { date: day } = state.location.search;
      return typeof day === "string" ? day : date;
    },
  });
  if (!sync.ready) return null;
  return (
    <AccountContext.Provider
      value={{
        sync,
        settings,
        date: shown,
        today: date,
        owner,
        setInputPending,
      }}
    >
      {/* The app's content column on a page with navigation. */}
      <main
        data-slot="content"
        className="mx-auto w-full max-w-page min-w-0 pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8 lg:pb-16"
      >
        <Bodyweight key={shown} sync={sync} date={shown} settings={settings} />
      </main>
      {/* Where Remove asks first. */}
      <ConfirmDialog />
    </AccountContext.Provider>
  );
}

const router = createRouter({
  routeTree: createRootRoute({ component: Account }),
  history: createMemoryHistory({ initialEntries: ["/body"] }),
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
