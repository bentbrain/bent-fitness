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
import { dateSearch } from "@bent/fitness-contracts/domain";
import {
  matchRange,
  searchCopy,
  searchGroups,
} from "@bent/fitness-contracts/search";
import type {
  SearchGroup,
  SearchIcon,
  SearchPage,
  SearchResult,
  SearchTarget,
} from "@bent/fitness-contracts/search";
import { planRoutine } from "@bent/fitness-contracts/week";
import { cn } from "@bent/ui/utils";
import { useAccount } from "./account-context";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { useStartWorkout } from "./start-workout";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";

const leadIcons: Record<SearchIcon, IconName> = {
  play: "play",
  plus: "plus",
  food: "food",
  scale: "progress",
  chart: "progress",
  week: "week",
  exercises: "exercises",
  progress: "progress",
  history: "clock",
  schedule: "repeat",
  settings: "settings",
  info: "info",
};

const pagePaths = {
  week: "/",
  exercises: "/guides",
  food: "/food",
  progress: "/progress",
  history: "/history",
  schedule: "/schedule",
  settings: "/settings",
} as const satisfies Record<SearchPage, string>;

const groupLabelClass =
  "px-3 pt-3 pb-1.5 text-[0.6875rem] font-bold tracking-wider text-muted-foreground uppercase";

const itemClass =
  "group flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[0.9375rem] data-disabled:opacity-50 data-highlighted:bg-volt data-highlighted:text-volt-foreground";

const markClass =
  "rounded-[3px] bg-accent text-accent-foreground group-data-highlighted:bg-volt-foreground/10 group-data-highlighted:text-inherit";

/** A row's leading mark: the session's colour, or a small icon in a square. */
function Lead({ result }: { result: SearchResult }) {
  if ("kind" in result.lead) return <SessionSwatch kind={result.lead.kind} />;
  return (
    <span
      aria-hidden="true"
      className="grid size-6 flex-none place-items-center rounded-sm bg-muted text-muted-foreground group-data-highlighted:bg-volt-foreground/10 group-data-highlighted:text-volt-foreground"
    >
      <Icon name={leadIcons[result.lead.icon]} size={14} />
    </span>
  );
}

/** Text with the query marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const range = matchRange(text, query);
  if (!range) return text;
  const [start, end] = range;
  return (
    <>
      {text.slice(0, start)}
      <mark className={markClass}>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function Group({ group, query }: { group: SearchGroup; query: string }) {
  return (
    <CommandGroup>
      <CommandGroupLabel className={groupLabelClass}>
        {group.title}
      </CommandGroupLabel>
      {group.results.map((result) => (
        <CommandItem
          key={result.key}
          value={result.key}
          aria-label={result.spoken}
          className={itemClass}
        >
          <Lead result={result} />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium">
              <Marked text={result.title} query={query} />
            </span>
            {result.detail && (
              <span className="text-muted-foreground group-data-highlighted:text-volt-foreground">
                {" · "}
                <Marked text={result.detail} query={query} />
              </span>
            )}
            {result.value && (
              <span className="font-mono text-[0.8125rem] text-muted-foreground tabular-nums group-data-highlighted:text-volt-foreground">
                {"  "}
                {result.value}
              </span>
            )}
          </span>
          {result.state && (
            <StatusCircle
              state={result.state}
              added={result.added}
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

/** Opens a result: a page, a day in Week, a workout or a new Run form. */
function useOpen(close: () => void) {
  const { settings, today } = useAccount();
  const navigate = useNavigate();
  const { start } = useStartWorkout();
  return (target: SearchTarget) => {
    close();
    switch (target.to) {
      case "resume":
        void navigate({
          to: "/workout",
          search: { workoutId: target.workoutId },
        });
        return;
      case "start": {
        // The planned session's own routine, as Week starts it.
        const routine = planRoutine(
          settings,
          target.date,
          target.routineId,
          target.sessionId,
        )?.routine;
        if (routine) start(routine, target.date, target.sessionId);
        return;
      }
      case "plan":
        void navigate({
          to: "/",
          search: {
            date: target.date,
            routineId: target.routineId,
            sessionId: target.sessionId,
          },
        });
        return;
      case "runPlan":
        void navigate({
          to: "/run",
          search: { date: target.date, sessionId: target.sessionId },
        });
        return;
      case "recordRun":
        void navigate({ to: "/run", search: dateSearch(target.date, today) });
        return;
      case "weighIn":
        void navigate({ to: "/body", search: {} });
        return;
      case "day":
        void navigate({ to: "/", search: dateSearch(target.date, today) });
        return;
      case "guide":
        void navigate({
          to: "/guides",
          search: { exercise: target.exerciseId },
        });
        return;
      case "page":
        void navigate({ to: pagePaths[target.page], search: {} });
        return;
    }
  };
}

function Palette({ close }: { close: () => void }) {
  const { settings, sync, today } = useAccount();
  const [query, setQuery] = useState("");
  const open = useOpen(close);
  // The shared search rules pick and order the results, as on the iPhone.
  const groups = searchGroups({
    settings,
    records: sync.records,
    today,
    query,
    storedContract: sync.storedContract,
  });
  const results = groups.flatMap((group) => group.results);
  return (
    <Command
      className="grid max-h-[min(34rem,calc(100dvh-6rem))] grid-rows-[auto_minmax(0,1fr)_auto]"
      query={query}
      onQueryChange={setQuery}
      filter={false}
      onAction={(value) => {
        const result = results.find((item) => item.key === value);
        if (result) open(result.target);
      }}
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
        {searchCopy.empty}
      </CommandEmpty>
      <CommandList className="overflow-y-auto overscroll-contain p-2">
        {groups.map((group) => (
          <Group key={group.title} group={group} query={query} />
        ))}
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
 * The ⌘K command bar: one field that starts or resumes today's workout,
 * opens a plan, records a run, finds this week's sessions and Progress trends,
 * opens a page or an exercise's guide. It drops in with
 * the spring and leaves in 120 ms; with reduced motion it fades.
 */
export function CommandBar() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        shortcut="mod+k"
        aria-label="Search, start or go to"
        className="group inline-flex min-h-10 min-w-10 items-center justify-center gap-2.5 rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:w-[clamp(13rem,calc(50vw-20rem),19rem)] lg:justify-start lg:border lg:border-border lg:bg-card lg:px-3 lg:hover:bg-muted"
      >
        <Icon name="search" size={18} />
        <span className="hidden flex-1 truncate text-left text-sm lg:block">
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
