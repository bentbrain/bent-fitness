import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemText,
  CommandList,
} from "@ui-sdk/react/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  completedActivity,
  dateSearch,
  formatDate,
  formatShortDate,
  mondayOf,
  multipleSessionsContract,
  regularSessionId,
} from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import {
  dayInfo,
  isActiveSession,
  planStateOf,
  sessionKindOf,
  weekDays,
} from "@bent/fitness-contracts/week";
import { cn } from "@bent/ui/utils";
import { useAccount } from "./account-context";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { useStartWorkout } from "./start-workout";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";

type Entry = {
  value: string;
  label: string;
  /** Muted words after the label, such as the date. */
  detail?: string;
  keywords?: string[];
  icon?: IconName;
  kind?: SessionKind;
  state?: PlanState;
  added?: boolean;
  run: () => void;
};

const groupLabelClass =
  "px-3 pt-3 pb-1.5 text-[0.6875rem] font-bold tracking-wider text-muted-foreground uppercase";

const itemClass =
  "group flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[0.9375rem] data-disabled:opacity-50 data-highlighted:bg-volt data-highlighted:text-volt-foreground";

/** A row's leading mark: the session's colour, or a small icon in a square. */
function Lead({ entry }: { entry: Entry }) {
  if (entry.kind) return <SessionSwatch kind={entry.kind} />;
  return (
    <span
      aria-hidden="true"
      className="grid size-6 flex-none place-items-center rounded-sm bg-muted text-muted-foreground group-data-highlighted:bg-volt-foreground/10 group-data-highlighted:text-volt-foreground"
    >
      {entry.icon && <Icon name={entry.icon} size={14} />}
    </span>
  );
}

function Group({ label, entries }: { label: string; entries: Entry[] }) {
  if (!entries.length) return null;
  return (
    <CommandGroup>
      <CommandGroupLabel className={groupLabelClass}>{label}</CommandGroupLabel>
      {entries.map((entry) => (
        <CommandItem
          key={entry.value}
          value={entry.value}
          keywords={entry.keywords}
          aria-label={[
            entry.detail ? `${entry.label} · ${entry.detail}` : entry.label,
            entry.state &&
              planStateLabel(entry.state, entry.added).toLowerCase(),
          ]
            .filter(Boolean)
            .join(", ")}
          className={itemClass}
        >
          <Lead entry={entry} />
          <span className="min-w-0 flex-1 truncate">
            <CommandItemText className="font-medium [&_mark]:rounded-[3px] [&_mark]:bg-accent [&_mark]:text-accent-foreground group-data-highlighted:[&_mark]:bg-volt-foreground/10 group-data-highlighted:[&_mark]:text-inherit">
              {entry.label}
            </CommandItemText>
            {entry.detail && (
              <span className="text-muted-foreground group-data-highlighted:text-volt-foreground">
                {" "}
                · {entry.detail}
              </span>
            )}
          </span>
          {entry.state && (
            <StatusCircle
              state={entry.state}
              added={entry.added}
              hidden
              surface="card"
              className="group-data-highlighted:text-volt-foreground group-data-highlighted:[&_.fill-card]:fill-volt"
            />
          )}
        </CommandItem>
      ))}
    </CommandGroup>
  );
}

/** Each command, grouped: actions for today, this week's sessions, places and exercises. */
function useEntries(close: () => void) {
  const { settings, sync, today, date } = useAccount();
  const navigate = useNavigate();
  const { start, active } = useStartWorkout();
  const go = (open: () => Promise<void>) => () => {
    close();
    void open();
  };
  const activity = completedActivity(sync.records);
  const todayInfo = dayInfo(settings, activity, today, today);
  const actions: Entry[] = [];
  if (active?.data.kind === "workout")
    actions.push({
      value: "resume-workout",
      label: "Resume workout",
      detail: active.data.name,
      icon: "play",
      run: go(() =>
        navigate({ to: "/workout", search: { workoutId: active.id } }),
      ),
    });
  else
    for (const session of todayInfo.sessions) {
      const plan = session.plan;
      if (
        plan.type !== "strength" ||
        !plan.routine ||
        session.state !== "planned"
      )
        continue;
      const routine = plan.routine;
      const sessionId =
        plan.id ??
        (sync.storedContract >= multipleSessionsContract
          ? regularSessionId
          : undefined);
      actions.push({
        value: `start:${plan.id ?? "regular"}`,
        label: "Start workout",
        detail: session.name,
        keywords: [session.name],
        kind: sessionKindOf(settings, plan),
        run: () => {
          close();
          start(routine, today, sessionId);
        },
      });
    }
  actions.push(
    {
      value: "record-run",
      label: "Record a run",
      icon: "plus",
      run: go(() => navigate({ to: "/run", search: dateSearch(today, today) })),
    },
    {
      value: "add-food",
      label: "Add food",
      icon: "food",
      run: go(() => navigate({ to: "/food", search: {} })),
    },
    {
      value: "weigh-in",
      label: "Add a weigh-in",
      keywords: ["bodyweight"],
      icon: "progress",
      run: go(() => navigate({ to: "/body", search: {} })),
    },
  );
  const week: Entry[] = weekDays(mondayOf(date)).flatMap((day) =>
    dayInfo(settings, activity, day, today).sessions.map((session) => ({
      value: `day:${day}:${session.plan.id ?? "regular"}`,
      label: session.name,
      detail: formatShortDate(day),
      keywords: [formatDate(day)],
      kind: sessionKindOf(settings, session.plan),
      state: planStateOf(
        session.state,
        isActiveSession(active?.data, day, session.plan),
      ),
      added: Boolean(session.plan.id),
      run: go(() => navigate({ to: "/", search: dateSearch(day, today) })),
    })),
  );
  const places: Entry[] = (
    [
      ["Week", "/", "week"],
      ["Exercises", "/guides", "exercises"],
      ["Food", "/food", "food"],
      ["Progress", "/progress", "progress"],
      ["History", "/history", "clock"],
      ["Repeating week", "/schedule", "week"],
      ["Settings", "/settings", "settings"],
    ] as const
  ).map(([label, to, icon]) => ({
    value: `go:${to}`,
    label,
    icon,
    run: go(() => navigate({ to, search: {} })),
  }));
  const seen = new Set<string>();
  const exercises: Entry[] = settings.routines.flatMap((routine) =>
    routine.exercises.flatMap((exercise) => {
      if (seen.has(exercise.id)) return [];
      seen.add(exercise.id);
      return [
        {
          value: `exercise:${exercise.id}`,
          label: exercise.name,
          detail: "How to",
          icon: "info" as const,
          run: go(() =>
            navigate({ to: "/guides", search: { exercise: exercise.id } }),
          ),
        },
      ];
    }),
  );
  return { actions, week, places, exercises };
}

function Palette({ close }: { close: () => void }) {
  const { actions, week, places, exercises } = useEntries(close);
  const all = [...actions, ...week, ...places, ...exercises];
  return (
    <Command
      className="grid max-h-[min(34rem,calc(100dvh-6rem))] grid-rows-[auto_minmax(0,1fr)_auto]"
      onAction={(value) => all.find((entry) => entry.value === value)?.run()}
    >
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Icon name="search" size={18} className="text-muted-foreground" />
        <CommandInput
          aria-label="Search, start or go to"
          placeholder="Search or start…"
          className="min-h-14 min-w-0 flex-1 border-0 bg-transparent text-[1.0625rem] text-foreground outline-none placeholder:text-muted-foreground focus-visible:shadow-none focus-visible:outline-none"
        />
      </div>
      <CommandEmpty className="px-4 py-6 text-meta text-muted-foreground data-empty:block">
        Nothing matches. Try a session, an exercise or a page.
      </CommandEmpty>
      <CommandList className="overflow-y-auto overscroll-contain p-2">
        <Group label="Actions" entries={actions} />
        <Group label="This week" entries={week} />
        <Group label="Go to" entries={places} />
        <Group label="Exercises" entries={exercises} />
      </CommandList>
      <div
        aria-hidden="true"
        className="flex items-center gap-3 border-t border-border bg-muted px-4 py-2 text-xs text-muted-foreground"
      >
        <Keys>↑</Keys>
        <Keys>↓</Keys>
        <span className="-ml-1">Move</span>
        <Keys>↵</Keys>
        <span className="-ml-1">Open</span>
        <Keys className="ml-auto">Esc</Keys>
      </div>
    </Command>
  );
}

function Keys({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <kbd
      className={cn(
        "inline-grid h-5 min-w-5 place-items-center rounded-[5px] border border-border-strong bg-card px-1 font-mono text-[0.6875rem] font-semibold text-secondary-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/**
 * The ⌘K command bar: one field that finds this week's sessions, starts
 * today's workout, opens a page or an exercise's guide. It drops in with
 * the spring and leaves in 120 ms; with reduced motion it fades.
 */
export function CommandBar() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        shortcut="mod+k"
        aria-label="Search, start or go to"
        className="group inline-flex min-h-10 min-w-10 items-center justify-center gap-2.5 rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:w-[min(22rem,30vw)] lg:justify-start lg:border lg:border-border lg:bg-background lg:px-3 lg:hover:bg-muted"
      >
        <Icon name="search" size={18} />
        <span className="hidden flex-1 text-left text-sm lg:block">
          Search or start…
        </span>
        <DialogShortcut className="hidden h-5 min-w-5 place-items-center rounded-[5px] border border-border-strong bg-card px-1 font-mono text-[0.6875rem] font-semibold text-secondary-foreground lg:inline-grid" />
      </DialogTrigger>
      <DialogBackdrop className="fixed inset-0 z-50 bg-backdrop data-ending-style:animate-fade-out motion-safe:animate-fade-in motion-reduce:animate-fade-in" />
      <DialogContent
        // Results name the account's own routines and exercises.
        data-feedback-private
        data-feedback-redact
        className="fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 m-0 mx-auto w-[calc(100%-1.5rem)] max-w-[40rem] overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-lift motion-safe:animate-palette motion-safe:data-ending-style:animate-palette-out motion-reduce:animate-fade-in motion-reduce:data-ending-style:animate-fade-out sm:top-[12vh]"
      >
        <DialogTitle className="sr-only">Command bar</DialogTitle>
        <Palette close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
