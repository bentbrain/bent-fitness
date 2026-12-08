import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Link, useBlocker, useLocation } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { TextField } from "./fields";
import {
  correctionReplacement,
  formatDate,
  formatShortDate,
  recordedTime,
  regularSessionId,
  setResult,
  trainingRecords,
} from "@bent/fitness-contracts/domain";
import { resultKindOf } from "@bent/fitness-contracts/progress";
import { runSessions } from "@bent/fitness-contracts/week";
import type { RunSession } from "@bent/fitness-contracts/week";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { useAccount } from "./account-context";
import { useAgentCheck } from "./agent-hooks";
import { ConfirmButton, confirmLeave } from "./confirm";
import { ExerciseList, InputNotices, NotesField } from "./workout";
import { useWorkoutInputs } from "./workout-inputs";
import {
  correctionStatus,
  EditConflict,
  editStatus,
  removeSeen,
  seenTarget,
} from "./record-edit";
import type { OpenedCorrection } from "./record-edit";
import { cn } from "@bent/ui/utils";

import { workoutCompletedTitle } from "@bent/fitness-contracts/ket";
import { Icon } from "./icons";
import { PageRegion } from "./page-region";
import {
  clockText,
  clockWords,
  sessionEdge,
  sessionFill,
  sessionSoftText,
} from "./session-colours";
import { cardVariants } from "./ui/card";
import { Page, PageHeader, PageTitle } from "./ui/page";
import { SessionSwatch } from "@/components/ui/session-swatch";
import { StatusCircle } from "@/components/ui/status-circle";
import { textLinkVariants } from "./ui/text-link";
import { useWide } from "./use-wide";
import { historyColumnsClass, historyDetailColumnClass } from "./skeletons";

declare module "@tanstack/react-router" {
  interface HistoryState {
    fitnessCompletedWorkout?: string;
  }
}

type WorkoutEntry = RecordEntry & { data: Workout };
const correctionSaveLabel = "Save correction";

/** The buttons under a session, and under the correction form. */
const actionsClass = "flex flex-wrap items-center gap-2 pt-1 pb-3.5";
const actionClass = "min-h-[38px] px-3.5 py-1.5 text-[0.875rem] leading-tight";

function correctionConflictMessage(status: "changed" | "removed") {
  return status === "changed"
    ? "This correction changed. Review the saved version before continuing."
    : "This correction was removed. Save your changes as a new correction to keep them.";
}

type CorrectionEntry = RecordEntry & {
  data: Extract<RecordEntry["data"], { kind: "workoutCorrection" }>;
};

function correctionsByWorkout(records: RecordEntry[]) {
  const corrections = new Map<string, CorrectionEntry>();
  for (const record of records)
    if (record.data.kind === "workoutCorrection")
      corrections.set(record.data.workoutId, { ...record, data: record.data });
  return corrections;
}

type Session = RecordEntry & {
  data: Extract<RecordEntry["data"], { kind: "workout" | "run" }>;
};

/** Whether a session was added to the week rather than planned. */
function addedSession(data: Session["data"]) {
  if (data.kind === "run")
    return Boolean(
      data.unplanned ||
      (data.planSessionId && data.planSessionId !== regularSessionId),
    );
  return Boolean(data.planSessionId && data.planSessionId !== regularSessionId);
}

/** The sets a workout handled: done, out of every set. */
function setCounts(workout: Workout) {
  const sets = workout.exercises.flatMap((exercise) => exercise.sets);
  return { done: sets.filter((set) => set.done).length, total: sets.length };
}

/** The controls Tab reaches inside an element, in document order. */
function tabStops(root: Element) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      "a[href], button, input, select, textarea, [tabindex]",
    ),
  ].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      element.getClientRects().length > 0,
  );
}

/**
 * From 1024px the selected session's detail sits beside the list but
 * follows it in the page. Tab moves from the selected row into its detail
 * and on to the next row, the order phones show them in.
 */
function columnsOrder(columns: Element) {
  const list = columns.querySelector("[data-slot=history-list]");
  const detail = columns.querySelector("[data-slot=history-detail]");
  if (!list || !detail) return [];
  const rows = tabStops(list);
  const selected = rows.findIndex(
    (element) => element.getAttribute("aria-expanded") === "true",
  );
  if (selected < 0) return [];
  return [
    ...rows.slice(0, selected + 1),
    ...tabStops(detail),
    ...rows.slice(selected + 1),
  ];
}

function followSelectedRow(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey)
    return;
  if (!(event.target instanceof HTMLElement)) return;
  const order = columnsOrder(event.currentTarget);
  const at = order.indexOf(event.target);
  if (at < 0) return;
  const next = order[at + (event.shiftKey ? -1 : 1)];
  if (next) {
    event.preventDefault();
    next.focus();
    return;
  }
  // Past the last stop, Tab leaves from the columns' end, so it skips the
  // detail it has already passed.
  if (!event.shiftKey)
    event.currentTarget
      .querySelector<HTMLElement>("[data-slot=history-tab-end]")
      ?.focus({ preventScroll: true });
}

/** A workout's length from start to finish, in seconds. */
function workoutSeconds(workout: Workout) {
  if (!workout.finishedAt) return undefined;
  const seconds =
    (Date.parse(workout.finishedAt) - Date.parse(workout.startedAt)) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "December", with the year when it isn't this year's. */
function monthTitle(date: string, today: string) {
  const name = months[Number(date.slice(5, 7)) - 1] ?? "";
  return date.slice(0, 4) === today.slice(0, 4)
    ? name
    : `${name} ${date.slice(0, 4)}`;
}

/** The facts a row and the detail header show, as numbers and as words. */
function sessionFactsOf(data: Session["data"]) {
  if (data.kind === "run") {
    const km = Math.round(data.distanceKm * 100) / 100;
    return {
      sets: undefined,
      text: `${km} km`,
      words: `${km} km in ${clockWords(data.minutes * 60)}`,
      seconds: data.minutes * 60,
    };
  }
  const sets = setCounts(data);
  return {
    sets,
    text: `${sets.done}/${sets.total}`,
    words: `${sets.done} of ${sets.total} sets done`,
    seconds: workoutSeconds(data),
  };
}

/** A session's name: a run takes the planned run it completed. */
function recordName(record: Session, runs: Map<string, RunSession>) {
  return record.data.kind === "run"
    ? (runs.get(record.id)?.name ?? "Run")
    : record.data.name;
}

/** Finished workouts and runs, newest first, as History lists them. */
function historySessions(records: RecordEntry[]): Session[] {
  return trainingRecords(records)
    .flatMap((record) =>
      (record.data.kind === "workout" && record.data.finishedAt) ||
      record.data.kind === "run"
        ? [{ ...record, data: record.data }]
        : [],
    )
    .sort(
      (a, b) =>
        b.data.date.localeCompare(a.data.date) ||
        recordedTime(b).localeCompare(recordedTime(a)),
    );
}

/**
 * How History names a run in its labels and in an approval for removing
 * it, so the run's own page reads the same.
 */
export function runNames(
  records: RecordEntry[],
  runs: Map<string, RunSession>,
  id: string,
) {
  const sessions = historySessions(records);
  const names = sessions.map((record) => recordName(record, runs));
  const index = sessions.findIndex((record) => record.id === id);
  const labels = withPlaces(
    sessions.map(
      (record, at) => `${names[at]} on ${formatDate(record.data.date)}`,
    ),
  );
  return {
    label: labels[index] ?? "run",
    approval: runWords(sessions, names, index),
  };
}

export function History() {
  const { sync, settings, date, today } = useAccount();
  const wide = useWide();
  const completedWorkout = useLocation({
    select: (location) => location.state.fitnessCompletedWorkout,
  });
  const target = useLocation({ select: (location) => location.hash });
  const [correcting, setCorrecting] = useState<string>();
  const [notice, setNotice] = useState("");
  // The session the person chose, for the date the page opened on. An
  // empty id closes the detail on phones.
  const [chosen, setChosen] = useState<{ date: string; id: string }>();
  // Following a link to another session shows that session.
  const [linked, setLinked] = useState(target);
  if (linked !== target) {
    setLinked(target);
    setChosen(undefined);
  }
  const corrections = correctionsByWorkout(sync.records);
  const originals = new Map<string, WorkoutEntry>();
  for (const record of sync.records)
    if (record.data.kind === "workout" && record.data.finishedAt)
      originals.set(record.id, { ...record, data: record.data });
  const sessions = historySessions(sync.records);
  const runs = runSessions(settings, sync.records);
  const names = sessions.map((record) => recordName(record, runs));
  const focusedResult = sessions.find(
    ({ id }) => `result-${id}` === target,
  )?.id;
  const completed = sessions.find(
    (session) =>
      session.data.kind === "workout" && session.id === completedWorkout,
  )?.id;
  // A linked session opens first, then a workout just finished, then the
  // first session on the date the page shows. Wide screens always show one.
  const preferred =
    focusedResult ??
    completed ??
    sessions.find((session) => session.data.date === date)?.id ??
    (wide ? sessions[0]?.id : undefined);
  const selectedId =
    chosen?.date === date && sessions.some(({ id }) => id === chosen.id)
      ? chosen.id
      : chosen?.date === date && chosen.id === "" && !wide
        ? ""
        : preferred;
  useEffect(() => {
    if (!focusedResult || correcting) return;
    const element = document.getElementById(`result-${focusedResult}`);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "center" });
  }, [focusedResult, correcting]);
  const removed = [...corrections.values()].flatMap((correction) => {
    const original = originals.get(correction.data.workoutId);
    return correction.data.replacement === null && original
      ? [{ correction, original }]
      : [];
  });
  const removedLabels = withPlaces(
    removed.map(
      ({ original }) =>
        `${original.data.name} on ${formatDate(original.data.date)}`,
    ),
  );
  const removedApprovals = approvalNames(
    removed.map(({ original }) => ({
      date: original.data.date,
      name: original.data.name,
    })),
  );
  const original = correcting ? originals.get(correcting) : undefined;
  if (original)
    return (
      <CorrectionEditor
        original={original}
        correction={corrections.get(original.id)}
        onClose={(message) => {
          setCorrecting(undefined);
          setNotice(message);
        }}
      />
    );
  /** A failed save fails an agent's press with the reason; a person sees it above. */
  function failed(source: string | undefined) {
    if (source === "agent")
      throw new Error(
        "The change didn't save. The save status at the top of the page shows why.",
      );
  }
  const removeQuestion = (label: string) => ({
    title: "Remove workout?",
    description: `Remove ${label} from History and weight suggestions? You can restore it from Removed workouts.`,
    confirm: "Remove",
  });
  // Sessions that read the same show their place among them, in every
  // label and question, so each one names a single session.
  const sessionLabels = withPlaces(
    sessions.map(
      (record, index) => `${names[index]} on ${formatDate(record.data.date)}`,
    ),
  );
  const sessionApprovals = approvalNames(
    sessions.map((record, index) => ({
      date: record.data.date,
      name: names[index] ?? "",
    })),
  );
  const restoreQuestion = (name: string) => ({
    title: "Restore original results?",
    description: `Restore the original recorded results for ${name}? Your correction will be removed.`,
    confirm: "Restore",
  });
  function remove(workout: WorkoutEntry, source: string | undefined) {
    const correction = corrections.get(workout.id);
    // The correction the person saw must still be the current one.
    if (
      correction &&
      editStatus(correction, sync.latest(correction.id)) !== "current"
    ) {
      failed(source);
      return;
    }
    if (
      sync.put(
        {
          kind: "workoutCorrection",
          workoutId: workout.id,
          replacement: null,
          reason: "Removed from history",
        },
        correction?.id,
        correction?.revision ?? 0,
      )
    )
      setNotice(
        `Removed ${workout.data.name} on ${formatDate(workout.data.date)}.`,
      );
    else failed(source);
  }
  function restore(
    correction: CorrectionEntry,
    name: string,
    source: string | undefined,
  ) {
    if (removeSeen(sync, correction))
      setNotice(`Restored the original results for ${name}.`);
    else failed(source);
  }
  const selectedIndex = sessions.findIndex(({ id }) => id === selectedId);
  const selected = sessions[selectedIndex];
  const detail = selected && (
    <SessionDetail
      key={selected.id}
      record={selected}
      name={names[selectedIndex] ?? ""}
      label={sessionLabels[selectedIndex] ?? ""}
      approval={sessionApprovals[selectedIndex] ?? ""}
      runApproval={runWords(sessions, names, selectedIndex)}
      correction={corrections.get(selected.id)}
      original={originals.get(selected.id)}
      onCorrect={() => {
        setNotice("");
        setCorrecting(selected.id);
      }}
      onRemoveRun={(source) => {
        const label = sessionLabels[selectedIndex] ?? "";
        if (removeSeen(sync, selected)) setNotice(`Removed the ${label}.`);
        else failed(source);
      }}
      onRemove={(entry, source) => remove(entry, source)}
      onRestore={(correction, source) =>
        restore(correction, sessionLabels[selectedIndex] ?? "", source)
      }
      restoreQuestion={restoreQuestion}
      removeQuestion={removeQuestion}
    />
  );
  const removedRow = (
    { correction }: (typeof removed)[number],
    index: number,
  ) => {
    const label = removedLabels[index] ?? "";
    const approval = removedApprovals[index] ?? label;
    return (
      <li
        data-slot="removed-row"
        className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm text-muted-foreground"
        key={correction.id}
      >
        <span className="min-w-0 flex-1 pl-7 wrap-anywhere">{label}</span>
        <ConfirmButton
          className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold text-foreground hover:bg-muted"
          aria-label={`Restore ${label}`}
          question={restoreQuestion(label)}
          agentConfirm={`Restores the original results for ${approval}`}
          target={seenTarget(correction)}
          onConfirm={(source) => restore(correction, label, source)}
        >
          <Icon name="history" size={14} />
          Restore
        </ConfirmButton>
      </li>
    );
  };
  // Rows grouped by month, newest first.
  const groups: { month: string; rows: number[] }[] = [];
  sessions.forEach((session, index) => {
    const month = monthTitle(session.data.date, today);
    const last = groups.at(-1);
    if (last?.month === month) last.rows.push(index);
    else groups.push({ month, rows: [index] });
  });
  const celebrating = !notice && completed !== undefined;
  return (
    <Page className="gap-6" data-feedback-private data-feedback-redact>
      <PageHeader>
        <PageTitle
          ket={celebrating ? "celebrate" : "default"}
          description={
            // A span keeps the description's paragraph valid; the region
            // still reads as navigation.
            <PageRegion
              aria-label="Breadcrumb"
              className="flex items-center gap-1 text-meta"
              render={<span />}
            >
              <Button
                className={cn(textLinkVariants(), "text-muted-foreground")}
                render={<Link to="/progress" search={{}} />}
              >
                Progress
              </Button>
              <Icon
                name="forward"
                size={12}
                className="text-muted-foreground"
              />
              <span aria-current="page" className="text-muted-foreground">
                History
              </span>
            </PageRegion>
          }
        >
          History
        </PageTitle>
      </PageHeader>
      <p
        role="status"
        className="m-0 text-sm font-semibold text-done-soft-foreground empty:hidden"
      >
        {celebrating ? workoutCompletedTitle : notice}
      </p>
      {/* The detail column is placed against this grid from 1024px. */}
      <div className={cn(historyColumnsClass, "lg:relative")}>
        <div
          data-slot="history-list"
          // Clipping without a scroll container keeps the detail sticky.
          className="overflow-clip rounded-xl border border-border bg-card shadow-card"
        >
          {!sessions.length && (
            <p className="m-0 p-4.5 text-muted-foreground">
              Your completed workouts and runs will appear here.
            </p>
          )}
          {groups.map((group) => (
            <section key={group.month} aria-label={group.month}>
              <h2 className="m-0 border-b border-border bg-muted/60 px-4 py-1.5 text-eyebrow text-muted-foreground uppercase">
                {group.month}
              </h2>
              <ul className="m-0 list-none divide-y divide-border p-0">
                {group.rows.map((index) => {
                  const record = sessions[index];
                  if (!record) return null;
                  const isSelected = record.id === selectedId;
                  return (
                    <li
                      key={record.id}
                      data-slot="history-entry"
                      className="border-b border-border last:border-b-0"
                    >
                      <HistoryRow
                        record={record}
                        name={names[index] ?? ""}
                        place={
                          sessionLabels[index]?.match(
                            / \(\d+ of \d+\)$/,
                          )?.[0] ?? ""
                        }
                        corrected={corrections.has(record.id)}
                        selected={isSelected}
                        phone={!wide}
                        onSelect={() =>
                          setChosen({
                            date,
                            id: isSelected && !wide ? "" : record.id,
                          })
                        }
                      />
                      {/* The detail follows its row at every width, so Tab
                          moves from the row into it and Shift+Tab back. */}
                      {isSelected && (
                        <div
                          data-slot="history-detail-column"
                          className={historyDetailColumnClass}
                        >
                          {detail}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {removed.length > 0 && (
            <ul
              data-slot="removed-workouts"
              aria-label="Removed workouts"
              className="m-0 list-none border-t border-border p-0"
            >
              <li className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm text-muted-foreground">
                <Icon name="close" size={16} />
                Removed workouts
                <span className="font-mono text-xs">{removed.length}</span>
              </li>
              {removed.map((item, index) => removedRow(item, index))}
            </ul>
          )}
        </div>
      </div>
    </Page>
  );
}

/** One History row: the date, session, facts and status circle. */
function HistoryRow({
  record,
  name,
  place,
  corrected,
  selected,
  phone,
  onSelect,
}: {
  record: Session;
  name: string;
  /** " (2 of 3)" for sessions that read the same. */
  place: string;
  corrected: boolean;
  selected: boolean;
  /** Phones draw the circle at 20px, wide screens at 16px. */
  phone: boolean;
  onSelect: () => void;
}) {
  const { settings } = useAccount();
  const { data } = record;
  const kind = resultKindOf(settings, data);
  const added = addedSession(data);
  const facts = sessionFactsOf(data);
  const [weekday, day] = formatShortDate(data.date).split(" ");
  const label = [
    `${formatDate(data.date)}, ${name}${place}`,
    `${added ? "added, " : ""}done`,
    facts.words,
    corrected ? "corrected" : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Button
      id={`result-${record.id}`}
      aria-label={label}
      aria-expanded={selected}
      className={cn(
        "flex min-h-13 w-full items-center gap-2 px-4 py-2.5 text-left text-sm transition-colors sm:gap-3",
        selected
          ? "bg-primary text-primary-foreground"
          : "text-foreground hover:bg-muted",
      )}
      onClick={onSelect}
    >
      <span className="flex w-14 flex-none items-baseline gap-1.5">
        <span
          className={cn(
            "w-7 text-[0.6875rem] font-semibold uppercase",
            selected ? "opacity-70" : "text-muted-foreground",
          )}
        >
          {weekday}
        </span>
        <span className="font-mono font-semibold tabular-nums">{day}</span>
      </span>
      <SessionSwatch kind={kind} />
      <span className="min-w-0 flex-1 truncate font-semibold">
        {name}
        {place}
      </span>
      {corrected && (
        <Icon
          name="pencil"
          size={16}
          className={selected ? "opacity-70" : "text-muted-foreground"}
        />
      )}
      <span className="flex w-20 flex-none items-center gap-1.5 sm:w-24">
        {facts.sets && (
          <span className="h-1.5 w-8 flex-none overflow-hidden rounded-full bg-muted sm:w-10">
            <span
              className={cn("block h-full", sessionFill[kind])}
              // eslint-disable-next-line fitness/no-inline-style -- The bar's length is the share of sets done, known only at runtime.
              style={{
                width: `${facts.sets.total ? (facts.sets.done / facts.sets.total) * 100 : 0}%`,
              }}
            />
          </span>
        )}
        <span
          className={cn(
            "font-mono text-[0.6875rem] tabular-nums",
            selected ? "opacity-70" : "text-muted-foreground",
          )}
        >
          {facts.text}
        </span>
      </span>
      <span
        className={cn(
          "hidden w-12 flex-none font-mono text-[0.6875rem] tabular-nums sm:block",
          selected ? "opacity-70" : "text-muted-foreground",
        )}
      >
        {facts.seconds === undefined ? "" : clockText(facts.seconds)}
      </span>
      <StatusCircle
        state="done"
        added={added}
        size={phone ? 20 : 16}
        surface={selected ? "volt" : "card"}
        hidden
      />
    </Button>
  );
}

/** The selected session: its header, actions and every set as a circle. */
function SessionDetail({
  record,
  name,
  label,
  approval,
  runApproval,
  correction,
  original,
  onCorrect,
  onRemove,
  onRemoveRun,
  onRestore,
  restoreQuestion,
  removeQuestion,
}: {
  record: Session;
  name: string;
  label: string;
  approval: string;
  runApproval: string;
  correction: CorrectionEntry | undefined;
  original: WorkoutEntry | undefined;
  onCorrect: () => void;
  onRemove: (entry: WorkoutEntry, source: string | undefined) => void;
  onRemoveRun: (source: string | undefined) => void;
  onRestore: (correction: CorrectionEntry, source: string | undefined) => void;
  restoreQuestion: (name: string) => {
    title: string;
    description: string;
    confirm: string;
  };
  removeQuestion: (name: string) => {
    title: string;
    description: string;
    confirm: string;
  };
}) {
  const { settings } = useAccount();
  const { data } = record;
  const kind = resultKindOf(settings, data);
  const added = addedSession(data);
  const facts = sessionFactsOf(data);
  const heading = useId();
  const actionClass = "min-h-10 rounded-lg px-4 text-sm";
  return (
    <section
      data-slot="history-detail"
      aria-labelledby={heading}
      className="min-w-0 overflow-hidden border-border bg-background motion-safe:animate-open motion-reduce:animate-fade-in max-lg:border-t lg:sticky lg:top-[calc(var(--header)+1rem)] lg:max-h-[calc(100dvh-var(--header)-2rem)] lg:overflow-y-auto lg:rounded-xl lg:border lg:shadow-card"
    >
      <header
        className={cn(
          "border-b-4 px-4 pt-5 pb-5 lg:px-8 lg:pt-6",
          sessionEdge[kind],
        )}
      >
        <p className="m-0 text-meta text-muted-foreground">
          {formatShortDate(data.date)}
          {added ? " · added" : ""}
        </p>
        <div className="mt-2 flex items-center gap-3 lg:gap-4">
          <h2
            id={heading}
            className="m-0 text-[1.875rem] leading-none font-bold tracking-tight wrap-anywhere lg:text-[2.75rem]"
          >
            {name}
          </h2>
          <StatusCircle state="done" added={added} size={24} surface="page" />
        </div>
        <dl className="mt-4 mb-0 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {facts.seconds !== undefined && (
            <div className="flex items-center gap-1.5">
              <dt>
                <Icon
                  name="timer"
                  size={16}
                  className="text-muted-foreground"
                />
                <span className="sr-only">Duration</span>
              </dt>
              <dd className="m-0 font-mono tabular-nums">
                <span aria-hidden="true">{clockText(facts.seconds)}</span>
                <span className="sr-only">{clockWords(facts.seconds)}</span>
              </dd>
            </div>
          )}
          {data.kind === "run" ? (
            <div className="flex items-center gap-1.5">
              <dt>
                <Icon name="run" size={16} className="text-muted-foreground" />
                <span className="sr-only">Distance</span>
              </dt>
              <dd className="m-0 font-mono tabular-nums">{facts.text}</dd>
            </div>
          ) : (
            facts.sets && (
              <div className="flex items-center gap-1.5">
                <dt>
                  <Icon
                    name="layers"
                    size={16}
                    className="text-muted-foreground"
                  />
                  <span className="sr-only">Sets</span>
                </dt>
                <dd className="m-0 font-mono tabular-nums">
                  <span aria-hidden="true">{facts.text}</span>
                  <span className="sr-only">{facts.words}</span>
                </dd>
              </div>
            )
          )}
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          {data.kind === "run" ? (
            <>
              {data.details ? (
                <Button
                  appearance="outline"
                  className={actionClass}
                  render={
                    <Link
                      to="/run-results/$id"
                      params={{ id: record.id }}
                      aria-label={`View results for the ${label}`}
                    />
                  }
                >
                  {runResultsCopy.viewResults}
                </Button>
              ) : null}
              <Button
                appearance="outline"
                className={actionClass}
                render={
                  <Link
                    to="/run"
                    search={{ runId: record.id, from: "history" }}
                    aria-label={`Edit ${label}`}
                  />
                }
              >
                <Icon name="pencil" size={16} />
                Edit run
              </Button>
              <ConfirmButton
                appearance="outline"
                className={cn(actionClass, "text-destructive")}
                aria-label={`Remove ${label}`}
                question={{
                  title: "Remove run?",
                  description: `Remove the ${label}?`,
                  confirm: "Remove",
                }}
                // Its time and distance tell runs on the same day apart.
                agentConfirm={`Removes the ${runApproval}`}
                target={seenTarget(record)}
                onConfirm={onRemoveRun}
              >
                Remove
              </ConfirmButton>
            </>
          ) : (
            original && (
              <>
                <Button
                  appearance="outline"
                  className={actionClass}
                  aria-label={`Correct ${label}`}
                  onClick={onCorrect}
                >
                  <Icon name="pencil" size={16} />
                  Correct workout
                </Button>
                {correction && (
                  <ConfirmButton
                    appearance="outline"
                    className={actionClass}
                    aria-label={`Restore original results for ${label}`}
                    question={restoreQuestion(label)}
                    agentConfirm={`Restores the original results for ${approval} and removes your correction`}
                    target={seenTarget(correction)}
                    onConfirm={(source) => onRestore(correction, source)}
                  >
                    <Icon name="history" size={16} />
                    Restore original
                  </ConfirmButton>
                )}
                <ConfirmButton
                  appearance="outline"
                  className={cn(actionClass, "text-destructive")}
                  aria-label={`Remove ${label}`}
                  question={removeQuestion(label)}
                  agentConfirm={`Removes ${approval} from History and weight suggestions`}
                  target={`${original.id}:${correction ? seenTarget(correction) : ""}`}
                  onConfirm={(source) => onRemove(original, source)}
                >
                  Remove
                </ConfirmButton>
              </>
            )
          )}
        </div>
      </header>
      <div className="px-4 py-4 lg:px-8 lg:py-5">
        {data.kind === "workout" && (
          <ol className="m-0 list-none p-0">
            {data.exercises.map((exercise, i) => (
              <li
                key={i}
                data-slot="history-exercise"
                className="grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 border-b border-border py-3"
              >
                <span
                  className={cn(
                    "font-mono text-xs font-semibold tabular-nums",
                    sessionSoftText[kind],
                  )}
                  aria-hidden="true"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <strong className="text-[0.9375rem] font-semibold wrap-break-word">
                  {exercise.prescription.name}
                </strong>
                <ul className="col-start-2 m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0">
                  {exercise.sets.map((set, j) => (
                    <li key={j} className="flex items-center gap-2">
                      <StatusCircle
                        state={set.done ? "done" : "skipped"}
                        surface="page"
                        label={`Set ${j + 1}, ${set.done ? "done" : "skipped"}`}
                      />
                      <span
                        className={cn(
                          "font-mono text-xs tabular-nums",
                          !set.done && "text-muted-foreground",
                        )}
                      >
                        {set.done
                          ? setResult(
                              set,
                              exercise.prescription,
                              settings.units,
                            )
                          : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
        {data.notes && (
          <p className="mt-4 mb-0 max-w-prose wrap-anywhere">{data.notes}</p>
        )}
        {correction && (
          <p className="mt-3 mb-0 text-sm text-muted-foreground">
            Correction note: {correction.data.reason}
          </p>
        )}
      </div>
    </section>
  );
}

/** The correction values an editor opens with. */
function openCorrection(
  original: WorkoutEntry,
  correction?: { id: string; revision: number; data: CorrectionEntry["data"] },
) {
  const workout: Workout = {
    ...(correction?.data.replacement ?? original.data),
    finishedAt: null,
    restUntil: null,
  };
  return {
    version: {
      id: correction?.id ?? crypto.randomUUID(),
      revision: correction?.revision ?? 0,
      data: correction?.data ?? null,
    } satisfies OpenedCorrection,
    workout,
    reason: correction?.data.reason ?? "",
  };
}

function CorrectionEditor({
  original,
  correction,
  onClose,
}: {
  original: WorkoutEntry;
  correction: CorrectionEntry | undefined;
  onClose: (message: string) => void;
}) {
  const { sync, settings, today } = useAccount();
  // Saving checks the correction still matches the version this editor opened.
  const [opened, setOpened] = useState(() =>
    openCorrection(original, correction),
  );
  const [draft, setDraft] = useState<Workout>(opened.workout);
  const latest = useRef(draft);
  const [reason, setReason] = useState(opened.reason);
  const reasonLabel = "Reason for correction";
  const reasonRequired = "Enter a short reason for the correction.";
  useAgentCheck(reasonLabel, (action, args) => {
    if (
      action === "clear" ||
      (action === "setValue" &&
        (typeof args[0] !== "string" || !args[0].trim()))
    )
      return reasonRequired;
  });
  const [date, setDate] = useState(opened.workout.date);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<"changed" | "removed">();
  const [closing, setClosing] = useState(false);
  const inputs = useWorkoutInputs({
    workout: draft,
    units: settings.units,
    storageKey: null,
    save: (next) => {
      latest.current = next;
      setDraft(next);
      return true;
    },
  });
  /** A saved correction for this workout under another ID. */
  function otherCorrection(id: string) {
    const other = sync.records.find(
      (record) =>
        record.data.kind === "workoutCorrection" &&
        record.data.workoutId === original.id &&
        record.id !== id,
    );
    return other?.data.kind === "workoutCorrection"
      ? { ...other, data: other.data }
      : undefined;
  }
  const live = sync.records.find((record) => record.id === opened.version.id);
  const liveOther = otherCorrection(opened.version.id);
  const derived = correctionStatus(
    opened.version,
    { revision: live?.revision ?? 0, data: live?.data ?? null },
    liveOther,
  );
  const status = derived === "current" ? checked : derived;
  useAgentCheck(correctionSaveLabel, (action) =>
    action === "press" && status
      ? correctionConflictMessage(status)
      : undefined,
  );
  const saved =
    liveOther?.data ??
    (live?.data.kind === "workoutCorrection" ? live.data : undefined);
  const dirty =
    !closing &&
    (inputs.pending ||
      reason !== opened.reason ||
      date !== opened.workout.date ||
      JSON.stringify(draft) !== JSON.stringify(opened.workout));
  useBlocker({
    shouldBlockFn: ({ action }) =>
      dirty && !confirmLeave("Leave without saving this correction?", action),
    enableBeforeUnload: dirty,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const label = `${original.data.name} on ${formatDate(original.data.date)}`;
  /** The newest saved correction for this workout, including other tabs. */
  function savedVersion(): OpenedCorrection | undefined {
    const other = otherCorrection(opened.version.id);
    if (other)
      return { id: other.id, revision: other.revision, data: other.data };
    const current = sync.latest(opened.version.id);
    return current.data?.kind === "workoutCorrection"
      ? {
          id: opened.version.id,
          revision: current.revision,
          data: current.data,
        }
      : undefined;
  }
  /** Shows and returns why this correction could not be queued. */
  function save(target: OpenedCorrection) {
    function fail(message: string) {
      setError(message);
      return message;
    }
    if (!reason.trim()) return fail(reasonRequired);
    if (!date || date > today) return fail("Choose today or an earlier date.");
    if (!inputs.commit({ change: (workout) => ({ ...workout, date }) }))
      return inputs.failure();
    const result = correctionReplacement(original.data, latest.current, date);
    if ("problem" in result) return fail(result.problem);
    const state = correctionStatus(
      target,
      sync.latest(target.id),
      otherCorrection(target.id),
    );
    if (state !== "current") {
      setChecked(state);
      setError("");
      return correctionConflictMessage(state);
    }
    if (
      sync.put(
        {
          kind: "workoutCorrection",
          workoutId: original.id,
          replacement: result.replacement,
          reason: reason.trim(),
        },
        target.id,
        target.revision,
      )
    ) {
      setClosing(true);
      onClose(`Saved corrected results for ${label}.`);
    } else
      return fail(
        "This correction could not be saved. Check the message above, then cancel and reopen the workout.",
      );
  }
  /** Replaces the typed values with the saved correction. */
  function loadSaved() {
    const next = savedVersion();
    if (!next?.data) return;
    if (!next.data.replacement) {
      setClosing(true);
      inputs.clear();
      onClose(
        `${label} was removed from History on another device. Restore it from Removed workouts to correct it.`,
      );
      return;
    }
    const version = openCorrection(original, { ...next, data: next.data });
    setOpened(version);
    inputs.clear();
    latest.current = version.workout;
    setDraft(version.workout);
    setReason(version.reason);
    setDate(version.workout.date);
    setChecked(undefined);
    setError("");
  }
  return (
    <Page className="block" data-feedback-private data-feedback-redact>
      <p className="mt-0 mb-1 text-[0.8125rem] font-semibold text-muted-foreground">
        Correct results · {formatDate(original.data.date)}
      </p>
      <h1 className="mt-0 mb-1.5" ref={heading} tabIndex={-1}>
        Correct {original.data.name}
      </h1>
      <p className="m-0 max-w-[62ch] wrap-anywhere text-muted-foreground">
        Your corrected results replace the originals in History, your schedule
        and future weight suggestions. Your account export keeps the original
        results, and you can restore them at any time.
      </p>
      <div
        className={cn(
          cardVariants(),
          "mb-4 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3.5 p-[18px] sm:p-[18px]",
        )}
      >
        <TextField
          label="Workout date"
          type="date"
          value={date}
          max={today}
          required
          onValueChange={setDate}
        />
        <TextField
          label={reasonLabel}
          value={reason}
          maxLength={160}
          required
          placeholder="e.g. Entered the wrong weight"
          onValueChange={setReason}
        />
      </div>
      <InputNotices inputs={inputs} />
      <ExerciseList workout={draft} settings={settings} inputs={inputs} />
      <NotesField inputs={inputs} />
      {inputs.message?.place === "finish" && (
        <p className="mt-0 mb-4 text-missed-soft-foreground" role="alert">
          {inputs.message.text}
        </p>
      )}
      {status && (
        <EditConflict
          status={status}
          noun="correction"
          current={
            saved
              ? saved.replacement
                ? `${formatDate(saved.replacement.date)} · ${saved.reason}`
                : "removed from History"
              : undefined
          }
          onKeepMine={() => {
            const next = savedVersion();
            if (!next) return;
            setOpened((value) => ({ ...value, version: next }));
            setChecked(undefined);
            save(next);
          }}
          onUseCurrent={loadSaved}
          onSaveAsNew={() =>
            save({ id: crypto.randomUUID(), revision: 0, data: null })
          }
        />
      )}
      {error && (
        <p className="mt-0 mb-4 text-missed-soft-foreground" role="alert">
          {error}
        </p>
      )}
      <div className={actionsClass}>
        <Button
          appearance="primary"
          className={actionClass}
          disabled={Boolean(status)}
          onClick={(_, details) => {
            const problem = save(opened.version);
            if (details.source === "agent" && problem) throw new Error(problem);
          }}
        >
          {correctionSaveLabel}
        </Button>
        <ConfirmButton
          appearance="ghost"
          className={actionClass}
          when={dirty}
          question={{
            title: "Discard the changes to this correction?",
            confirm: "Discard",
            cancel: "Keep editing",
          }}
          agentConfirm="Discards the changes to this correction"
          onConfirm={() => {
            setClosing(true);
            inputs.clear();
            onClose("");
          }}
        >
          Cancel
        </ConfirmButton>
      </div>
    </Page>
  );
}

/**
 * How an approval names a run, so the person can tell which one the
 * assistant means within the 200 characters UI SDK compares: its date,
 * time, distance and place among the runs that share them come first,
 * then its name, shortened. Places ignore the name, so names that look
 * alike, or a long name, can't hide which run it is.
 */
function runWords(records: RecordEntry[], names: string[], index: number) {
  const shown = records.map(({ data }, at) => {
    const name = names[at] ?? "Run";
    return {
      lead:
        data.kind === "run"
          ? `run on ${formatDate(data.date)}, ${data.minutes} min, ${data.distanceKm} km`
          : "",
      short: name.length > 60 ? `${name.slice(0, 59)}…` : name,
    };
  });
  const own = shown[index];
  if (!own) return "run";
  const same = shown.flatMap(({ lead }, at) => (lead === own.lead ? [at] : []));
  const place =
    same.length > 1
      ? ` (${same.indexOf(index) + 1} of ${same.length} with these details)`
      : "";
  return `${own.lead}${place}: ${own.short}`;
}

/** Adds " (N of M)" to labels that more than one item shares, in order. */
export function withPlaces(labels: string[]) {
  return labels.map((label, index) => {
    const same = labels.flatMap((other, at) => (other === label ? [at] : []));
    return same.length > 1
      ? `${label} (${same.indexOf(index) + 1} of ${same.length})`
      : label;
  });
}

/**
 * How approvals name sessions, within the 200 characters UI SDK shows: the
 * date and, for sessions that read the same, their place come first, then
 * the name, shortened, so a long name can't hide which session it is.
 */
export function approvalNames(sessions: { date: string; name: string }[]) {
  // Sessions are told apart by the words the person reads.
  const shown = sessions.map(({ date, name }) => ({
    day: formatDate(date),
    short: name.length > 60 ? `${name.slice(0, 59)}…` : name,
  }));
  const keys = shown.map(({ day, short }) => `${day}:${short}`);
  return shown.map(({ day, short }, index) => {
    const same = keys.flatMap((key, at) => (key === keys[index] ? [at] : []));
    const place =
      same.length > 1
        ? `, session ${same.indexOf(index) + 1} of ${same.length}`
        : "";
    return `${day}${place}: ${short}`;
  });
}
