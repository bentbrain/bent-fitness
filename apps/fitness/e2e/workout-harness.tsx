/**
 * Draws the workout screen in the page that imports this module, with no
 * account: a synthetic Strength A workout, saved to memory. Browser checks
 * load a public page, import this module through the dev server and measure
 * the real workout components at phone widths.
 *
 * Supported one-arm row, the third exercise, has a field per side, so its
 * sets show four fields: weight, left reps, right reps and reps left. Its
 * first set weighs 12.25 kg and its second 112.5 kg.
 */
import { useState } from "react";
import { appContract } from "@bent/fitness-contracts";
import { createRoot } from "react-dom/client";
import {
  createWorkout,
  defaultSettings,
  settingsId,
} from "@bent/fitness-contracts/domain";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { AccountContext } from "../src/components/account-context";
import { WorkoutEditor } from "../src/components/workout";
import { useSync } from "../src/sync";
import type { Transport } from "../src/sync";

const owner = "user_synthetic_workout";
const date = "2026-01-05";
const workoutId = "00000000-0000-4000-8000-0000000000f1";
const settings = defaultSettings(date, "UTC");
const [routine] = settings.routines;
if (!routine) throw new Error("The starting settings have no routine.");
const started = createWorkout(settings, routine, date, false, []);
const loads = [12.25, 112.5];
const workout: Workout = {
  ...started,
  exercises: started.exercises.map((exercise) =>
    exercise.prescription.side
      ? {
          ...exercise,
          sets: exercise.sets.map((set, index) => ({
            ...set,
            loadKg: loads[index] ?? set.loadKg,
          })),
        }
      : exercise,
  ),
};
const updatedAt = new Date().toISOString();
// The account's records, as Fitness stores them, with each save applied.
let records: RecordEntry[] = [
  { id: settingsId, revision: 1, data: settings, updatedAt },
  { id: workoutId, revision: 1, data: workout, updatedAt },
];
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

// The public page stays in the document, out of sight, so its own React
// root keeps the nodes it drew.
for (const child of document.body.children)
  if (child instanceof HTMLElement) child.hidden = true;
const container = document.createElement("div");
container.dataset.slot = "workout-harness";
document.body.append(container);
createRoot(container).render(<Harness />);
