/**
 * Draws the Food page in the page that imports this module, with no
 * account: two synthetic meals on the day, three on earlier days and one
 * saved meal, kept in memory, and the app's confirmation dialog. Browser checks load a public page, import
 * this module through the dev server and add food on the real page.
 * Today is always the synthetic date. Import with `?day=2026-01-04` to
 * open an earlier day; the page follows its `date` search like the app.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from "@tanstack/react-router";
import { appContract } from "@bent/fitness-contracts";
import { settingsId } from "@bent/fitness-contracts/domain";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import { AccountContext } from "../src/components/account-context";
import { ConfirmDialog } from "../src/components/confirm";
import { Nutrition } from "../src/components/nutrition";
import { useSync } from "../src/sync";
import type { Transport } from "../src/sync";
import { date, harnessContainer, owner, settings } from "./synthetic-workout";

const updatedAt = new Date().toISOString();
let records: RecordEntry[] = [
  { id: settingsId, revision: 1, data: settings, updatedAt },
  {
    id: "00000000-0000-4000-8000-0000000000a1",
    revision: 1,
    data: {
      kind: "meal",
      date,
      name: "Synthetic porridge",
      calories: 420,
      protein: 18,
    },
    updatedAt,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a2",
    revision: 1,
    data: {
      kind: "meal",
      date,
      name: "Synthetic wrap",
      calories: 610,
      protein: 42,
      nutrition: { source: "estimate", confidence: "medium" },
    },
    updatedAt,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a4",
    revision: 1,
    data: {
      kind: "meal",
      date: "2026-01-02",
      name: "Synthetic oats",
      calories: 380,
      protein: 14,
      carbs: 60,
      nutrition: { source: "label" },
    },
    updatedAt,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a5",
    revision: 1,
    data: {
      kind: "meal",
      date: "2026-01-04",
      name: "Synthetic oats",
      calories: 380,
      protein: 14,
      carbs: 60,
      nutrition: { source: "label" },
    },
    updatedAt,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a6",
    revision: 1,
    data: {
      kind: "meal",
      date: "2026-01-04",
      name: "Synthetic curry",
      calories: 720,
      protein: 38,
    },
    updatedAt,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a3",
    revision: 1,
    data: {
      kind: "regular",
      name: "Synthetic yoghurt",
      calories: 250,
      protein: 20,
    },
    updatedAt,
  },
];

if (new URL(import.meta.url).searchParams.has("health")) {
  const group = crypto.randomUUID();
  for (const amount of [{ protein: 13 }, { fibre: 2 }])
    records.push({
      id: crypto.randomUUID(),
      revision: 1,
      updatedAt,
      data: {
        kind: "healthFood",
        date,
        group,
        name: "Synthetic berries",
        ...amount,
      },
    });
}

/** Keeps the account's records in memory, applying each save. */
const transport: Transport = {
  load: () => Promise.resolve({ owner, records, contract: appContract }),
  save: (request) => {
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
  const shown = useSearch({ strict: false }).date ?? date;
  const [setInputPending] = useState(() => () => undefined);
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
        <Nutrition key={shown} sync={sync} date={shown} settings={settings} />
      </main>
      <ConfirmDialog />
    </AccountContext.Provider>
  );
}

const day = new URL(import.meta.url).searchParams.get("day");
const router = createRouter({
  routeTree: createRootRoute({
    validateSearch: (search: Record<string, unknown>): { date?: string } => ({
      date: typeof search.date === "string" ? search.date : undefined,
    }),
    component: Account,
  }),
  history: createMemoryHistory({
    initialEntries: [day ? `/food?date=${day}` : "/food"],
  }),
});

createRoot(harnessContainer()).render(<RouterProvider router={router} />);
