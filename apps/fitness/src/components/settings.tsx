import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import {
  addDays,
  displayLoad,
  formatShortDate,
  mondayOf,
  recordPlanChange,
  scheduled,
  exercises,
  isNutrient,
  nutrientInfo,
  nutrients,
  settingsId,
  settingsSchema,
  toKg,
  withNutrient,
} from "@bent/fitness-contracts/domain";
import {
  runCopy,
  runningContract,
  runTimeline,
  speaksOnWatch,
  watchSpeechContract,
} from "@bent/fitness-contracts/running";
import { RunTimelineBar } from "./run-plan";
import { planningProfile } from "@bent/fitness-contracts/proposal";
import {
  photoOtherAccountMessage,
  storedExercises,
} from "@bent/fitness-contracts";
import { libraryExercises } from "@bent/fitness-contracts/custom";
import type { Nutrient, Settings } from "@bent/fitness-contracts/domain";
import { z } from "zod";
import type { Sync } from "../sync";
import {
  Checkbox,
  selectContentClass,
  selectItemClass,
  selectTriggerClass,
} from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import {
  ChoiceField,
  download,
  Hidden,
  rowFieldClass,
  rowSentenceClass,
  rowTextClass,
  TextField,
} from "./fields";
import { deletePhoto, listPhotos, uploadPhoto } from "../server/photos";
import { fetchForAccount } from "../account-guard";
import { releaseForAccount } from "../account-release";
import { AccountPhoto } from "./account-photo";
import { useAccount } from "./account-context";
import { ConfirmButton, confirmLeave } from "./confirm";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { flushSync } from "react-dom";
import { useLoaderData } from "@tanstack/react-router";
import { useAuth } from "@clerk/tanstack-react-start";
import { appearanceCopy } from "@bent/fitness-contracts/appearance";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { setupCopy } from "@bent/fitness-contracts/onboarding";
import {
  nextRoutineKind,
  repeatingWeek,
} from "@bent/fitness-contracts/repeating-week";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { AppearanceTiles } from "./appearance-tiles";
import { Icon } from "./icons";
import { RepeatingWeek } from "./repeating-week";
import { backLinkClass, Page, PageHeader, PageTitle } from "./ui/page";
import { SessionSwatch } from "./ui/session-swatch";
import {
  settingsActionClass,
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  SettingsRow,
} from "./ui/settings-list";
import { StatusCircle } from "./ui/status-circle";
import { Skeleton } from "./ui/skeleton";

/** The photo types Fitness stores. */
const photoTypes = ["image/jpeg", "image/png", "image/webp"];
function formatDumbbells(values: number[], units: Settings["units"]) {
  return values.map((value) => displayLoad(value, units)).join(", ");
}
function parseDumbbells(text: string, units: Settings["units"]) {
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const values = parts.map((part) => toKg(Number(part), units));
  if (
    values.some((value) => !Number.isFinite(value) || value <= 0 || value > 200)
  )
    return {
      error: `Enter dumbbell sizes as positive numbers separated by commas, for example 5, 7.5, 10. Each size can be up to ${Math.floor(displayLoad(200, units))} ${units}.`,
    };
  if (values.length > 60) return { error: "Enter up to 60 dumbbell sizes." };
  return { values: [...new Set(values)].sort((a, b) => a - b) };
}
const fieldHelp: Partial<Record<string, { id: string; text: string }>> = {
  goal: { id: "goal", text: "Goal: enter up to 160 characters." },
  timezone: {
    id: "timezone",
    text: "Timezone: choose a timezone such as Australia/Brisbane.",
  },
  age: {
    id: "age",
    text: "Age: enter a whole number from 16 to 120, or leave it empty.",
  },
  heightCm: {
    id: "height",
    text: "Height: enter 80 to 250 cm, or leave it empty.",
  },
  calories: {
    id: "calories",
    text: "Daily calorie trial: enter a whole number from 800 to 10000 kcal.",
  },
  protein: {
    id: "protein",
    text: "Daily protein target: enter 20 to 400 g.",
  },
  startDate: { id: "start-date", text: "Plan start date: choose a date." },
  introductionWeeks: {
    id: "introduction",
    text: "Introduction: enter a whole number of weeks from 0 to 8.",
  },
};
const exerciseHelp: Partial<Record<string, { id: string; text: string }>> = {
  sets: { id: "sets", text: "enter 1 to 8 sets." },
  min: { id: "min", text: "enter a minimum from 1 to 600." },
  max: { id: "max", text: "enter a maximum from 1 to 600." },
  rest: { id: "rest", text: "enter 15 to 600 seconds of rest." },
};
/** Turns a settings validation issue into a sentence and the field to fix. */
function describeIssue(
  issue: z.core.$ZodIssue | undefined,
  draft: Settings,
): { text: string; id?: string } {
  const [field, index, part, exerciseIndex, exerciseField] = issue?.path ?? [];
  if (field === "routines" && typeof index === "number") {
    const routine = draft.routines[index];
    const name = routine?.name.trim() || `Routine ${index + 1}`;
    if (part === "name")
      return {
        id: `routine-${index}`,
        text: `${name}: enter a routine name of up to 160 characters.`,
      };
    if (part === "exercises" && typeof exerciseIndex === "number") {
      const exercise = routine?.exercises[exerciseIndex];
      const help =
        typeof exerciseField === "string"
          ? exerciseHelp[exerciseField]
          : undefined;
      return {
        id: `${help?.id ?? "min"}-${index}-${exerciseIndex}`,
        text: `${name}, ${exercise?.name ?? `exercise ${exerciseIndex + 1}`}: ${help?.text ?? "use a minimum above 0 that is no larger than the maximum."}`,
      };
    }
    return { text: `${name}: keep 1 to 15 exercises.` };
  }
  if (field === "routines") return { text: "Keep 1 to 8 routines." };
  if (field === "nutrients" && isNutrient(index)) {
    const { label, target } = nutrientInfo[index];
    return {
      id: `${index}-target`,
      text: `Daily ${label.toLowerCase()} target: enter ${target.min} to ${target.max} g, or leave it empty.`,
    };
  }
  if (field === "equipment" && index === undefined)
    return { text: "Keep up to 40 equipment items." };
  if (field === "equipment" && typeof index === "number")
    return {
      id: `equipment-${index}`,
      text: "Equipment: enter a name of up to 160 characters and notes of up to 500.",
    };
  const help = typeof field === "string" ? fieldHelp[field] : undefined;
  return help ?? { text: "Check the highlighted settings and try again." };
}
const dayTypes = [
  { value: "strength", label: "Strength" },
  { value: "run", label: "Run" },
  { value: "rest", label: "Rest" },
];

type Photo = Awaited<ReturnType<typeof listPhotos>>[number];

/** How long Settings waits for the photos before offering to read again. */
const photoDeadlineMs = 3000;

/**
 * Reads the equipment photos of the account Settings shows; null when they
 * can't load in time. Fitness refuses the read while another account is
 * signed in.
 */
function readPhotos(owner: string): Promise<Photo[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), photoDeadlineMs);
  });
  return Promise.race([
    listPhotos({ data: { owner } }).catch(() => null),
    late,
  ]).finally(() => clearTimeout(timer));
}

const photoGridClass =
  "grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3";

/** The gallery while its photos load. */
function PhotoGallerySkeleton() {
  return (
    <div className={photoGridClass}>
      <span className="sr-only" role="status">
        Loading photos
      </span>
      <Skeleton className="aspect-square w-full" />
    </div>
  );
}

/** Says the photos couldn't load, with another try. */
function PhotoGalleryError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="m-0 text-meta" role="alert">
        Equipment photos could not load.
      </p>
      <Button appearance="outline" size="sm" onClick={onRetry}>
        Load photos again
      </Button>
    </div>
  );
}

/** The account's equipment photos, each with a way to remove it. */
function PhotoGallery({
  owner,
  photos,
  onRemove,
  onError,
}: {
  owner: string;
  photos: Photo[];
  onRemove: (id: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <div className={photoGridClass}>
      {photos.map((p) => {
        // Photos that share a name show their place among them, on the
        // card and in the question, so each one reads differently.
        const same = photos.filter((other) => other.name === p.name);
        const name =
          same.length > 1
            ? `${p.name} (${same.indexOf(p) + 1} of ${same.length})`
            : p.name;
        return (
          <figure className="m-0 grid gap-1" key={p.id}>
            <AccountPhoto owner={owner} id={p.id} name={name} />
            <figcaption className="text-xs/normal wrap-anywhere">
              {name}
            </figcaption>
            <ConfirmButton
              appearance="ghost"
              size="sm"
              className="justify-self-start"
              aria-label={`Remove photo ${name}`}
              question={{
                title: "Remove photo?",
                description: `Remove photo ${name}?`,
                confirm: "Remove",
              }}
              agentConfirm={`Removes the photo ${name}`}
              target={p.id}
              onConfirm={async (source) => {
                try {
                  await onRemove(p.id);
                } catch (err) {
                  const message =
                    err instanceof Error &&
                    err.message === photoOtherAccountMessage
                      ? photoOtherAccountMessage
                      : "Photo could not be removed. Retry when connected.";
                  onError(message);
                  if (source === "agent")
                    throw new Error(message, { cause: err });
                }
              }}
            >
              Remove photo
            </ConfirmButton>
          </figure>
        );
      })}
    </div>
  );
}

export function SettingsEditor({
  section,
  settings,
  revision,
  sync,
}: {
  /** Account settings, or the repeating week and routines. */
  section: "profile" | "plan";
  settings: Settings;
  revision: number;
  sync: Sync;
}) {
  const { owner } = useAccount();
  const [draft, setDraft] = useState(settings),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  // The account's equipment photos, read once the page opens in the
  // browser, again for each account that signs in, and after each change.
  const [photos, setPhotos] = useState<Photo[] | "loading" | "failed">(
    "loading",
  );
  // Counts photo reads, so only the latest one's answer shows.
  const photoReads = useRef(0);
  async function readAccountPhotos() {
    const read = ++photoReads.current;
    const list = await readPhotos(owner);
    if (read !== photoReads.current) return;
    setPhotos(list ?? "failed");
  }
  useEffect(() => {
    if (section !== "profile") return;
    setPhotos("loading");
    void readAccountPhotos();
    // Each account reads its own photos; the read sees the account now.
  }, [owner, section]);
  const [uploading, setUploading] = useState(false);
  const { assistantEndpoint, betaOpen } = useLoaderData({ from: "__root__" });
  const { signOut } = useAuth();
  // Photo changes and exports belong to the account this editor opened in.
  // Work still running when the editor closes, as it does when another
  // account signs in, stops there. The editor closes as React removes it,
  // before any later reply is read.
  const open = useRef(true);
  const closed = useRef(new AbortController());
  useLayoutEffect(() => {
    open.current = true;
    const closing = new AbortController();
    closed.current = closing;
    return () => {
      open.current = false;
      closing.abort();
    };
  }, []);

  /** Uploads one chosen photo to the account's private photos. */
  async function upload(file: File) {
    setUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const digest = new Uint8Array(
        await crypto.subtle.digest("SHA-256", bytes),
      );
      digest[6] = ((digest[6] ?? 0) & 15) | 64;
      digest[8] = ((digest[8] ?? 0) & 63) | 128;
      const hex = Array.from(digest.slice(0, 16), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      const type = file.type;
      if (
        type !== "image/jpeg" &&
        type !== "image/png" &&
        type !== "image/webp"
      )
        throw new Error("Choose a JPEG, PNG or WebP photo.");
      if (!open.current) return;
      await uploadPhoto({
        data: {
          owner,
          photo: { id, name: file.name, type, base64: btoa(binary) },
        },
      });
      if (!open.current) return;
      setError("");
      await readAccountPhotos();
    } catch (err) {
      if (!open.current) return;
      setError(
        err instanceof Error
          ? err.message
          : "Upload failed. Choose the photo again to retry.",
      );
    } finally {
      if (open.current) setUploading(false);
    }
  }
  const [originRevision, setOriginRevision] = useState(revision);
  const [savedDraft, setSavedDraft] = useState(settings);
  const [dumbbellText, setDumbbellText] = useState(() =>
    formatDumbbells(settings.dumbbellsKg, settings.units),
  );
  const [dumbbellError, setDumbbellError] = useState("");
  const [errorField, setErrorField] = useState<string>();
  const [openRoutines, setOpenRoutines] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const [exporting, setExporting] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  // Exercises a newer records contract added wait until Fitness stores it.
  const library = storedExercises(libraryExercises(draft), sync.storedContract);
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(savedDraft) ||
    dumbbellText !== formatDumbbells(savedDraft.dumbbellsKg, savedDraft.units);
  // Signing out already asked about unsaved changes, so leaving doesn't ask again.
  const signingOut = useRef(false);
  useBlocker({
    shouldBlockFn: ({ action }) =>
      dirty &&
      !signingOut.current &&
      !confirmLeave("Leave Settings and discard your unsaved changes?", action),
    enableBeforeUnload: () => dirty && !signingOut.current,
  });
  function showError(message: string, field?: string) {
    setError(message);
    setErrorField(field);
    requestAnimationFrame(() => summary.current?.focus());
  }
  function goToField(id: string) {
    // A routine's fields are named after it, like routine-0 or sets-0-2.
    const index = /^(?:routine|sets|min|max|rest)-(\d+)/.exec(id)?.[1];
    const routine = index === undefined ? undefined : draft.routines[+index];
    if (routine && !openRoutines.includes(routine.id))
      flushSync(() => setOpenRoutines((ids) => [...ids, routine.id]));
    document.getElementById(id)?.focus();
  }
  /** Saves the draft, or shows and returns why it can't be saved. */
  function save(): string | undefined {
    const dumbbells = parseDumbbells(dumbbellText, draft.units);
    if (!dumbbells.values) {
      setDumbbellError(dumbbells.error);
      showError(dumbbells.error, "dumbbells");
      return dumbbells.error;
    }
    setDumbbellError("");
    // Settings may hold no routines only while onboarding waits for a first
    // plan, so the editor keeps at least one.
    if (draft.routines.length === 0) {
      const text = "Keep 1 to 8 routines.";
      showError(text);
      return text;
    }
    const result = settingsSchema.safeParse({
      ...draft,
      dumbbellsKg: dumbbells.values,
    });
    if (!result.success) {
      const issue = describeIssue(result.error.issues[0], draft);
      showError(issue.text, issue.id);
      return issue.text;
    }
    if (sync.put(result.data, settingsId, originRevision)) {
      setOriginRevision(originRevision + 1);
      setDraft(result.data);
      setSavedDraft(result.data);
      setDumbbellText(
        formatDumbbells(result.data.dumbbellsKg, result.data.units),
      );
      setNotice("Settings queued for saving.");
      setError("");
      return;
    }
    const problem =
      "Settings changed on another device or need attention. Check the message at the top of the page.";
    showError(problem);
    return problem;
  }
  function update(patch: Partial<Settings>) {
    setDraft((current) => ({ ...current, ...patch }));
    setNotice("Unsaved settings");
  }
  function track(nutrient: Nutrient, target: number | null | false) {
    setDraft((current) => withNutrient(current, nutrient, target));
    setNotice("Unsaved settings");
  }
  /** Downloads this account's data and photos, once every change has synced. */
  async function exportAccount() {
    setExporting(true);
    setError("");
    // This export ends when the editor it started in closes.
    const signal = closed.current.signal;
    try {
      // The reply must be for this account, and the account must
      // still be signed in when the file downloads: see
      // account-guard.
      const reply = await fetchForAccount(
        owner,
        "/api/export",
        { signal },
        async (response) => ({
          status: response.status,
          ok: response.ok,
          text: await response.text(),
        }),
      );
      // A newer Fitness release stores the records, another
      // account is signed in, or none can be read: the reply
      // says what to do.
      if (reply.status === 409 || reply.status === 503) {
        if (open.current) showError(reply.text);
        return;
      }
      if (!reply.ok)
        throw Error(
          "Export could not be loaded. Check your connection and retry.",
        );
      const text = reply.text;
      JSON.parse(text);
      if (signal.aborted || !open.current) return;
      await releaseForAccount(owner, () => {
        if (!signal.aborted && open.current)
          download("fitness-export.json", text);
      });
    } catch {
      if (signal.aborted || !open.current) return;
      showError(
        "Export did not finish. No file was saved. Check your connection and try again.",
      );
    } finally {
      if (open.current) setExporting(false);
    }
  }
  const saveBar = (
    <div
      data-slot="save-settings"
      className="sticky bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom)+8px)] z-10 grid gap-1.5 rounded-xl border border-border bg-card/94 p-3 shadow-lift backdrop-blur-md min-[900px]:bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom)+16px)] sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-4"
    >
      <Button
        type="submit"
        appearance="primary"
        onClick={(event, details) => {
          // People submit the form, so the browser checks its fields
          // first. An agent's press saves here and fails with the reason.
          if (details.source !== "agent") return;
          event.preventDefault();
          const invalid =
            form.current?.querySelector<HTMLInputElement>("input:invalid");
          if (invalid) {
            const label = invalid.labels?.[0]?.textContent ?? "A setting";
            throw new Error(`${label}: ${invalid.validationMessage}`);
          }
          const problem = save();
          if (problem) throw new Error(problem);
        }}
      >
        Save settings
      </Button>
      <span
        className="text-meta text-muted-foreground empty:-mt-1.5 sm:empty:mt-0"
        role="status"
      >
        {notice === "Settings queued for saving."
          ? sync.error
            ? "Settings need attention. See the save error above."
            : sync.pending || sync.saving
              ? "Settings pending sync."
              : "Settings saved."
          : notice}
      </span>
      <div
        data-slot="settings-error"
        className="empty:hidden sm:col-span-full"
        ref={summary}
        tabIndex={-1}
        role={error ? "alert" : undefined}
      >
        {error && (
          <p className="mt-0 mb-1 font-semibold text-missed-soft-foreground">
            {error}
          </p>
        )}
        {error && errorField && (
          <Button appearance="ghost" onClick={() => goToField(errorField)}>
            Go to this setting
          </Button>
        )}
      </div>
    </div>
  );
  if (section === "plan")
    return (
      <Page className="gap-6" data-feedback-redact data-feedback-private>
        <PageHeader>
          <div className="grid gap-2">
            <Link to="/settings" className={backLinkClass}>
              <Icon name="back" size={18} />
              Settings
            </Link>
            <PageTitle
              description={
                <>
                  Strength days take turns through your routines in calendar
                  order, counted from the plan start date. A missed day keeps
                  its routine, so the next strength day still moves on to the
                  next routine. To catch up, open the missed day in Your week
                  and choose Do this workout today. Changing the start date can
                  change which routine falls on each future day. Recorded
                  workouts keep their results.
                </>
              }
            >
              Repeating week
            </PageTitle>
          </div>
        </PageHeader>
        <form
          ref={form}
          className="grid min-w-0 gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <SettingsGroup id="plan" title="Plan">
            <SettingsCard>
              <SettingsRow>
                <TextField
                  layout="row"
                  label="Plan start date"
                  id="start-date"
                  keepFilled
                  type="date"
                  className="w-auto"
                  value={draft.startDate}
                  onValueChange={(value) => update({ startDate: value })}
                />
              </SettingsRow>
              <SettingsRow>
                <TextField
                  layout="row"
                  label="Introduction · weeks at 2 sets"
                  id="introduction"
                  required
                  type="number"
                  min={0}
                  max={8}
                  value={draft.introductionWeeks}
                  onValueChange={(value) =>
                    update({ introductionWeeks: Number(value) })
                  }
                />
              </SettingsRow>
            </SettingsCard>
          </SettingsGroup>
          <SettingsGroup id="days" title="Days">
            {sync.storedContract >= runningContract && (
              <p className="m-0 max-w-prose text-meta text-muted-foreground">
                {runCopy.stepsHelp}
              </p>
            )}
            <SettingsCard layout="padded" as="div" className="gap-4">
              <RepeatingWeek days={repeatingWeek(draft)} />
              <div className="grid gap-1.5 min-[900px]:grid-cols-7">
                {weekdays.map((d, i) => (
                  <ChoiceField
                    key={d}
                    className="grid-cols-[56px_minmax(0,1fr)] items-center min-[900px]:grid-cols-1 [&>label]:text-[0.75rem]/[1.4] [&>label]:tracking-[0.04em] [&>label]:text-muted-foreground [&>label]:uppercase min-[900px]:[&>label]:sr-only"
                    segmentsClassName="min-[900px]:flex-col min-[900px]:rounded-xl [&_.bent-segment]:min-h-9 [&_.bent-segment]:px-1 min-[900px]:[&_.bent-segment]:rounded-lg [&_.bent-segment]:py-2 [&_.bent-segment]:text-[0.875rem] [&_.bent-segment]:whitespace-nowrap min-[900px]:[&_.bent-segment]:flex-none"
                    label={d}
                    items={dayTypes}
                    value={draft.schedule[i]}
                    onValueChange={(value) => {
                      if (
                        value === "run" ||
                        value === "rest" ||
                        value === "strength"
                      )
                        update({
                          schedule: draft.schedule.map((s, j) =>
                            i === j ? value : s,
                          ),
                        });
                    }}
                  />
                ))}
              </div>
            </SettingsCard>
          </SettingsGroup>
          <RotationPreview draft={draft} />
          <SettingsGroup id="routines" title="Routines">
            <p className="m-0 max-w-prose text-meta text-muted-foreground">
              Changes apply to new workouts. Sessions already started keep their
              exercise list and targets.
            </p>
            <div className="grid gap-3">
              {draft.routines.map((routine, ri) => {
                const where = `${routine.name.trim() || `Routine ${ri + 1}`}, routine ${ri + 1}`;
                function changeRoutine(next: typeof routine) {
                  update({
                    routines: draft.routines.map((r, i) =>
                      i === ri ? next : r,
                    ),
                  });
                }
                return (
                  // The wrapper carries the hook: UI SDK names the disclosure's own slot.
                  <div data-slot="routine-editor" key={routine.id}>
                    <Disclosure
                      className="block rounded-xl border border-border bg-card px-4 text-card-foreground shadow-card [&>.bent-disclosure-trigger]:py-3.5 [&>.bent-disclosure-trigger]:wrap-anywhere [&>.bent-disclosure-trigger[data-open]]:mb-3 [&>.bent-disclosure-trigger[data-open]]:border-b [&>.bent-disclosure-trigger[data-open]]:border-border"
                      open={openRoutines.includes(routine.id)}
                      onOpenChange={(open) =>
                        setOpenRoutines((ids) =>
                          open
                            ? [...ids, routine.id]
                            : ids.filter((id) => id !== routine.id),
                        )
                      }
                      summary={
                        <>
                          <SessionSwatch
                            kind={sessionKindOf(draft, {
                              type: "strength",
                              routine,
                            })}
                            size="md"
                          />
                          {`${routine.name} · ${routine.exercises.length} exercises`}
                        </>
                      }
                    >
                      <div className="grid gap-3 pb-4">
                        <TextField
                          label="Routine name"
                          context={`routine ${ri + 1}`}
                          id={`routine-${ri}`}
                          maxLength={160}
                          keepFilled
                          value={routine.name}
                          onValueChange={(value) =>
                            changeRoutine({ ...routine, name: value })
                          }
                        />
                        {routine.exercises.map((ex, ei) => {
                          const at = `${ei + 1}. ${ex.name}, ${where}`;
                          function change(patch: Partial<typeof ex>) {
                            changeRoutine({
                              ...routine,
                              exercises: routine.exercises.map((v, j) =>
                                j === ei ? { ...v, ...patch } : v,
                              ),
                            });
                          }
                          return (
                            <fieldset
                              className="m-0 grid gap-2.5 rounded-lg border border-border bg-background p-3.5"
                              key={`${ex.id}:${ei}`}
                            >
                              <legend className="px-1.5 font-bold">
                                <span className="font-mono text-meta text-muted-foreground tabular-nums">
                                  {ei + 1}.
                                </span>{" "}
                                {ex.name}
                              </legend>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  appearance="ghost"
                                  size="sm"
                                  disabled={ei === 0}
                                  onClick={() => {
                                    const next = [...routine.exercises];
                                    const before = next[ei - 1];
                                    if (before) {
                                      next[ei - 1] = ex;
                                      next[ei] = before;
                                      changeRoutine({
                                        ...routine,
                                        exercises: next,
                                      });
                                    }
                                  }}
                                >
                                  Move up
                                  <Hidden>{at}</Hidden>
                                </Button>
                                <Button
                                  appearance="ghost"
                                  size="sm"
                                  disabled={ei === routine.exercises.length - 1}
                                  onClick={() => {
                                    const next = [...routine.exercises];
                                    const after = next[ei + 1];
                                    if (after) {
                                      next[ei + 1] = ex;
                                      next[ei] = after;
                                      changeRoutine({
                                        ...routine,
                                        exercises: next,
                                      });
                                    }
                                  }}
                                >
                                  Move down
                                  <Hidden>{at}</Hidden>
                                </Button>
                              </div>
                              <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2">
                                <TextField
                                  label="Sets"
                                  context={at}
                                  id={`sets-${ri}-${ei}`}
                                  required
                                  type="number"
                                  min={1}
                                  max={8}
                                  value={ex.sets}
                                  onValueChange={(value) =>
                                    change({ sets: Number(value) })
                                  }
                                />
                                <TextField
                                  label="Minimum"
                                  context={at}
                                  id={`min-${ri}-${ei}`}
                                  required
                                  type="number"
                                  // Reps are whole numbers from 1; timed sets take
                                  // any positive number of seconds, as the plan
                                  // checks and the iPhone app allow.
                                  min={ex.mode === "reps" ? 1 : undefined}
                                  step={ex.mode === "reps" ? 1 : "any"}
                                  max={600}
                                  value={ex.min}
                                  onValueChange={(value) =>
                                    change({ min: Number(value) })
                                  }
                                />
                                <TextField
                                  label="Maximum"
                                  context={at}
                                  id={`max-${ri}-${ei}`}
                                  required
                                  type="number"
                                  // Reps are whole numbers from 1; timed sets take
                                  // any positive number of seconds, as the plan
                                  // checks and the iPhone app allow.
                                  min={ex.mode === "reps" ? 1 : undefined}
                                  step={ex.mode === "reps" ? 1 : "any"}
                                  max={600}
                                  value={ex.max}
                                  onValueChange={(value) =>
                                    change({ max: Number(value) })
                                  }
                                />
                                <TextField
                                  label="Rest · seconds"
                                  context={at}
                                  id={`rest-${ri}-${ei}`}
                                  required
                                  type="number"
                                  min={15}
                                  max={600}
                                  value={ex.rest}
                                  onValueChange={(value) =>
                                    change({ rest: Number(value) })
                                  }
                                />
                              </div>
                              <ChoiceField
                                label="Measure"
                                context={at}
                                items={[
                                  { value: "reps", label: "Reps" },
                                  { value: "seconds", label: "Seconds" },
                                ]}
                                value={ex.mode}
                                onValueChange={(value) =>
                                  change({
                                    mode:
                                      value === "seconds" ? "seconds" : "reps",
                                  })
                                }
                              />
                              <Checkbox
                                label={
                                  <>
                                    Log both sides<Hidden>{at}</Hidden>
                                  </>
                                }
                                checked={ex.side}
                                onCheckedChange={(side) => change({ side })}
                              />
                              <ConfirmButton
                                appearance="ghost"
                                className="justify-self-start text-missed-soft-foreground"
                                question={{
                                  title: "Remove exercise?",
                                  description: `Remove ${ex.name} from this routine?`,
                                  confirm: "Remove",
                                }}
                                // Places first, so a long or shared name can't hide them.
                                agentConfirm={`Removes exercise ${ei + 1} of routine ${ri + 1}, ${ex.name}`}
                                target={`${routine.id}:${ei}:${ex.id}`}
                                onConfirm={() =>
                                  changeRoutine({
                                    ...routine,
                                    exercises: routine.exercises.filter(
                                      (_, i) => i !== ei,
                                    ),
                                  })
                                }
                              >
                                Remove exercise<Hidden>{at}</Hidden>
                              </ConfirmButton>
                            </fieldset>
                          );
                        })}
                        <div className="flex flex-wrap items-center gap-2">
                          <Menu
                            onAction={(value) => {
                              const ex = library.find((v) => v.id === value);
                              if (
                                ex &&
                                !routine.exercises.some(
                                  (item) => item.id === ex.id,
                                )
                              )
                                changeRoutine({
                                  ...routine,
                                  exercises: [...routine.exercises, { ...ex }],
                                });
                            }}
                          >
                            <MenuTrigger
                              className={cn(selectTriggerClass, "w-auto")}
                            >
                              Add an exercise<Hidden>{where}</Hidden>
                            </MenuTrigger>
                            <MenuContent
                              className={selectContentClass}
                              data-feedback-private
                              data-feedback-redact
                            >
                              {library.map((ex) => {
                                const added = routine.exercises.some(
                                  (item) => item.id === ex.id,
                                );
                                return (
                                  <MenuItem
                                    key={ex.id}
                                    value={ex.id}
                                    disabled={added}
                                    className={selectItemClass}
                                  >
                                    {added
                                      ? `${ex.name} · already in this routine`
                                      : ex.name}
                                  </MenuItem>
                                );
                              })}
                            </MenuContent>
                          </Menu>
                          <ConfirmButton
                            appearance="ghost"
                            className="text-missed-soft-foreground"
                            question={{
                              title: "Remove routine?",
                              description: `Remove ${routine.name}? Recorded workouts keep their original exercises.`,
                              confirm: "Remove",
                            }}
                            agentConfirm={`Removes routine ${ri + 1}, ${routine.name}`}
                            target={`${routine.id}:${JSON.stringify(routine)}`}
                            onConfirm={() =>
                              update({
                                routines: draft.routines.filter(
                                  (_, i) => i !== ri,
                                ),
                              })
                            }
                          >
                            Remove routine<Hidden>{where}</Hidden>
                          </ConfirmButton>
                        </div>
                      </div>
                    </Disclosure>
                  </div>
                );
              })}
              <SettingsCard>
                <SettingsRow>
                  <Button
                    id="add-routine"
                    className={cn(settingsActionClass, "text-muted-foreground")}
                    onClick={() =>
                      update({
                        routines: [
                          ...draft.routines,
                          {
                            id: crypto.randomUUID(),
                            name: "New routine",
                            exercises: exercises
                              .slice(0, 1)
                              .map((e) => ({ ...e })),
                          },
                        ],
                      })
                    }
                  >
                    <NextSlot kind={nextRoutineKind(draft)} />
                    <span className="flex-1 font-semibold">Add routine</span>
                    <Icon name="plus" size={16} />
                  </Button>
                </SettingsRow>
              </SettingsCard>
            </div>
          </SettingsGroup>
          {saveBar}
        </form>
      </Page>
    );
  const profile = planningProfile(draft);
  const hasAudio = sync.storedContract >= watchSpeechContract;
  return (
    <Page className="gap-6" data-feedback-redact data-feedback-private>
      <PageHeader>
        <PageTitle ket="default">Settings</PageTitle>
      </PageHeader>
      <div className="grid min-w-0 gap-8 lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:items-start">
        <SettingsMenu audio={hasAudio} />
        <form
          ref={form}
          className="grid min-w-0 gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid min-w-0 gap-6 xl:grid-cols-2 xl:items-start">
            <div className="grid min-w-0 gap-6">
              <SettingsGroup id="appearance" title={appearanceCopy.title}>
                <SettingsCard layout="padded" as="div">
                  <AppearanceTiles />
                </SettingsCard>
              </SettingsGroup>
              <SettingsGroup id="days" title="Days">
                <Link
                  to="/schedule"
                  search={{}}
                  aria-label={`Repeating week and routines. ${repeatingWeek(
                    draft,
                  )
                    .map((day) => day.label)
                    .join("; ")}.`}
                  className="grid gap-3 rounded-xl border border-border bg-card p-3.5 text-card-foreground no-underline shadow-card transition-colors hover:bg-muted/40 focus-visible:-outline-offset-2"
                >
                  <RepeatingWeek days={repeatingWeek(draft)} hidden />
                  <span className="flex items-center gap-2 text-meta text-muted-foreground">
                    <span className="flex-1">
                      Strength days take turns through your routines.
                    </span>
                    <Icon name="forward" size={16} />
                  </span>
                </Link>
              </SettingsGroup>
              <SettingsGroup id="routines" title="Routines">
                <SettingsCard>
                  {draft.routines.map((routine) => (
                    <SettingsRow key={routine.id}>
                      <Link
                        to="/schedule"
                        search={{}}
                        aria-label={`${routine.name}: ${routine.exercises.length} exercises, ${restWords(routine)}`}
                        className={settingsActionClass}
                      >
                        <SessionSwatch
                          kind={sessionKindOf(draft, {
                            type: "strength",
                            routine,
                          })}
                          size="sm"
                        />
                        <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                          {routine.name}
                        </span>
                        <SettingsFacts>
                          <span className="flex items-center gap-1">
                            <Icon name="exercises" size={14} />
                            {routine.exercises.length}
                          </span>
                          <span className="flex items-center gap-1">
                            <Icon name="timer" size={14} />
                            {restText(routine)}
                          </span>
                        </SettingsFacts>
                        <Icon
                          name="forward"
                          size={16}
                          className="text-muted-foreground"
                        />
                      </Link>
                    </SettingsRow>
                  ))}
                  <SettingsRow>
                    <Link
                      to="/schedule"
                      search={{}}
                      hash="add-routine"
                      className={cn(
                        settingsActionClass,
                        "text-muted-foreground",
                      )}
                    >
                      <NextSlot kind={nextRoutineKind(draft)} />
                      <span className="flex-1 font-semibold">New routine</span>
                      <Icon name="plus" size={16} />
                    </Link>
                  </SettingsRow>
                </SettingsCard>
              </SettingsGroup>
            </div>
            <div className="grid min-w-0 gap-6">
              {hasAudio && (
                <SettingsGroup id="audio" title={runCopy.audio}>
                  <SettingsCard layout="padded" as="div" className="gap-1">
                    <Checkbox
                      label={runCopy.muteWatch}
                      checked={!speaksOnWatch(draft)}
                      onCheckedChange={(checked) =>
                        update({ watchSpeech: !checked })
                      }
                    />
                    <p className="m-0 text-meta text-muted-foreground">
                      {runCopy.muteWatchHelp}
                    </p>
                  </SettingsCard>
                </SettingsGroup>
              )}
              <SettingsGroup id="nutrients" title="Nutrients">
                <SettingsCard>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Daily calorie trial · kcal"
                      id="calories"
                      required
                      type="number"
                      min={800}
                      max={10000}
                      value={draft.calories}
                      onValueChange={(value) =>
                        update({ calories: Number(value) })
                      }
                    />
                  </SettingsRow>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Daily protein target · g"
                      id="protein"
                      required
                      type="number"
                      min={20}
                      max={400}
                      value={draft.protein}
                      onValueChange={(value) =>
                        update({ protein: Number(value) })
                      }
                    />
                  </SettingsRow>
                  {nutrients.map((nutrient) => {
                    const { label, target } = nutrientInfo[nutrient];
                    const setting = draft.nutrients?.[nutrient];
                    return (
                      <SettingsRow key={nutrient} className="grid">
                        <Checkbox
                          className="px-4"
                          label={`Track ${label.toLowerCase()}`}
                          checked={Boolean(setting)}
                          onCheckedChange={(checked) =>
                            track(
                              nutrient,
                              checked ? (setting?.target ?? null) : false,
                            )
                          }
                        />
                        {setting && (
                          <TextField
                            layout="row"
                            label={`Daily ${label.toLowerCase()} target · g, optional`}
                            id={`${nutrient}-target`}
                            type="number"
                            inputMode="decimal"
                            min={target.min}
                            max={target.max}
                            step="any"
                            value={setting.target ?? ""}
                            onValueChange={(value) =>
                              track(
                                nutrient,
                                value === "" ? null : Number(value),
                              )
                            }
                          />
                        )}
                      </SettingsRow>
                    );
                  })}
                </SettingsCard>
              </SettingsGroup>
              <SettingsGroup id="planning-profile" title="Planning profile">
                <SettingsCard>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Goal"
                      className={rowSentenceClass}
                      id="goal"
                      value={draft.goal}
                      onValueChange={(value) => update({ goal: value })}
                      maxLength={160}
                      required
                    />
                  </SettingsRow>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Timezone"
                      className={rowTextClass}
                      id="timezone"
                      accepts={(value) =>
                        settingsSchema.shape.timezone.safeParse(value).success
                      }
                      value={draft.timezone}
                      onValueChange={(value) => update({ timezone: value })}
                      required
                      list="timezones"
                    />
                    <datalist id="timezones">
                      {[
                        "Australia/Brisbane",
                        "Australia/Sydney",
                        "Europe/London",
                        "America/New_York",
                        "UTC",
                      ].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </datalist>
                  </SettingsRow>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Age · optional"
                      placeholder="–"
                      id="age"
                      type="number"
                      min={16}
                      max={120}
                      value={draft.age ?? ""}
                      onValueChange={(value) =>
                        update({
                          age: value ? Number(value) : null,
                        })
                      }
                    />
                  </SettingsRow>
                  <SettingsRow>
                    <TextField
                      layout="row"
                      label="Height · cm, optional"
                      placeholder="–"
                      id="height"
                      type="number"
                      min={80}
                      max={250}
                      value={draft.heightCm ?? ""}
                      onValueChange={(value) =>
                        update({
                          heightCm: value ? Number(value) : null,
                        })
                      }
                    />
                  </SettingsRow>
                  <SettingsRow>
                    <ChoiceField
                      className={rowFieldClass}
                      segmentsClassName="w-full min-[480px]:w-auto [&_.bent-segment]:min-h-9 [&_.bent-segment]:flex-none [&_.bent-segment]:py-1.5 [&_.bent-segment]:text-meta"
                      label="Display units"
                      items={[
                        { value: "kg", label: "Kilograms" },
                        { value: "lb", label: "Pounds" },
                      ]}
                      value={draft.units}
                      onValueChange={(value) => {
                        const units = value === "lb" ? "lb" : "kg";
                        const parsed = parseDumbbells(
                          dumbbellText,
                          draft.units,
                        );
                        if (parsed.values)
                          setDumbbellText(
                            formatDumbbells(parsed.values, units),
                          );
                        update({ units });
                      }}
                    />
                  </SettingsRow>
                  {profile.map((row) => (
                    <SettingsRow
                      key={row.label}
                      className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5"
                    >
                      <span className="text-[0.9375rem]">{row.label}</span>
                      <span className="text-end font-mono text-[0.9375rem] text-muted-foreground">
                        {row.value}
                      </span>
                    </SettingsRow>
                  ))}
                  {assistantEndpoint && (
                    <SettingsRow>
                      <Link
                        to="/setup-assistant"
                        search={{}}
                        className={settingsActionClass}
                      >
                        <span className="flex-1">{setupCopy.assistant}</span>
                        <Icon
                          name="forward"
                          size={16}
                          className="text-muted-foreground"
                        />
                      </Link>
                    </SettingsRow>
                  )}
                </SettingsCard>
                <p className="m-0 text-meta text-muted-foreground">
                  {profile.length > 0
                    ? "Your assistant keeps this up to date when it plans your training with you."
                    : "Your assistant fills this in when it plans your training with you."}
                </p>
              </SettingsGroup>
              <SettingsGroup id="equipment" title="Your equipment">
                <SettingsCard>
                  <SettingsRow className="grid gap-1.5 p-4">
                    <TextField
                      label={`Dumbbell sizes · ${draft.units}, comma separated`}
                      id="dumbbells"
                      accepts={(value) =>
                        Boolean(parseDumbbells(value, draft.units).values)
                      }
                      value={dumbbellText}
                      inputMode="decimal"
                      aria-invalid={Boolean(dumbbellError)}
                      aria-describedby={
                        dumbbellError ? "dumbbell-error" : "dumbbell-help"
                      }
                      onValueChange={(value) => {
                        setDumbbellText(value);
                        setDumbbellError("");
                        setNotice("Unsaved settings");
                      }}
                    />
                    {dumbbellError ? (
                      <p
                        className="m-0 text-meta font-[550] text-missed-soft-foreground"
                        role="alert"
                        id="dumbbell-error"
                      >
                        {dumbbellError}
                      </p>
                    ) : (
                      <p
                        id="dumbbell-help"
                        className="m-0 text-meta text-muted-foreground"
                      >
                        Add only the sizes you have checked. A dumbbell weight
                        in a workout is for one dumbbell.
                      </p>
                    )}
                  </SettingsRow>
                  {draft.equipment.map((item, i) => (
                    <SettingsRow key={item.id} className="grid gap-2 p-4">
                      <TextField
                        label="Equipment"
                        context={`equipment ${i + 1}`}
                        id={`equipment-${i}`}
                        maxLength={160}
                        keepFilled
                        value={item.name}
                        onValueChange={(value) =>
                          update({
                            equipment: draft.equipment.map((v, j) =>
                              j === i ? { ...v, name: value } : v,
                            ),
                          })
                        }
                      />
                      <TextField
                        label="Notes and confirmed sizes"
                        context={`equipment ${i + 1}`}
                        id={`equipment-notes-${i}`}
                        value={item.notes}
                        maxLength={500}
                        onValueChange={(value) =>
                          update({
                            equipment: draft.equipment.map((v, j) =>
                              j === i ? { ...v, notes: value } : v,
                            ),
                          })
                        }
                      />
                      <ConfirmButton
                        appearance="ghost"
                        size="sm"
                        className="justify-self-start text-missed-soft-foreground"
                        question={{
                          title: "Remove equipment?",
                          description: `Remove ${item.name} from your equipment?`,
                          confirm: "Remove",
                        }}
                        // Its place tells items that share a name apart.
                        agentConfirm={`Removes item ${i + 1} of your equipment list, ${item.name}`}
                        target={`${i}:${JSON.stringify(item)}`}
                        onConfirm={() =>
                          update({
                            equipment: draft.equipment.filter(
                              (_, j) => i !== j,
                            ),
                          })
                        }
                      >
                        Remove equipment<Hidden>{`equipment ${i + 1}`}</Hidden>
                      </ConfirmButton>
                    </SettingsRow>
                  ))}
                  <SettingsRow>
                    <Button
                      className={cn(
                        settingsActionClass,
                        "text-muted-foreground",
                      )}
                      onClick={() =>
                        update({
                          equipment: [
                            ...draft.equipment,
                            {
                              id: crypto.randomUUID(),
                              name: "New equipment",
                              notes: "",
                            },
                          ],
                        })
                      }
                    >
                      <span className="flex-1 font-semibold">
                        Add equipment
                      </span>
                      <Icon name="plus" size={16} />
                    </Button>
                  </SettingsRow>
                </SettingsCard>
                <SettingsCard layout="padded" as="div">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <h3 className="m-0 text-[0.9375rem] font-semibold">
                      Private equipment photos
                    </h3>
                    <FileInput
                      accept={photoTypes}
                      maxSize={2 * 1024 * 1024}
                      disabled={uploading}
                      // The input holds no files: each one uploads as soon as it's chosen.
                      value={[]}
                      onValueChange={(files) => {
                        const file = files[0];
                        if (file) void upload(file);
                      }}
                      onReject={([rejected]) => {
                        if (!rejected) return;
                        setError(
                          rejected.reasons.includes("file-too-large")
                            ? "Choose a photo under 2 MB."
                            : "Choose a JPEG, PNG or WebP photo.",
                        );
                      }}
                    >
                      <FileInputTrigger
                        className={buttonVariants({
                          appearance: "outline",
                          size: "sm",
                        })}
                      >
                        Upload equipment photo
                      </FileInputTrigger>
                    </FileInput>
                  </div>
                  <p className="m-0 text-meta text-muted-foreground">
                    JPEG, PNG or WebP, up to 2 MB each. Only your account can
                    access these photos.
                  </p>
                  {uploading && (
                    <p className="m-0 text-meta" role="status">
                      Uploading photo…
                    </p>
                  )}
                  {photos === "loading" ? (
                    <PhotoGallerySkeleton />
                  ) : photos === "failed" ? (
                    <PhotoGalleryError
                      onRetry={() => {
                        setPhotos("loading");
                        void readAccountPhotos();
                      }}
                    />
                  ) : (
                    photos.length > 0 && (
                      <PhotoGallery
                        owner={owner}
                        photos={photos}
                        onRemove={async (id) => {
                          await deletePhoto({ data: { owner, id } });
                          if (open.current) await readAccountPhotos();
                        }}
                        onError={setError}
                      />
                    )
                  )}
                </SettingsCard>
              </SettingsGroup>
              <SettingsGroup id="data" title="Data">
                <SettingsCard>
                  <SettingsRow>
                    {sync.pending > 0 ? (
                      <p
                        className="m-0 flex min-h-13 items-center gap-3 px-4 py-2.5 text-[0.9375rem] text-muted-foreground"
                        role="status"
                      >
                        <Icon name="download" size={16} />
                        Finish syncing to export your account.
                      </p>
                    ) : (
                      <Button
                        className={settingsActionClass}
                        disabled={exporting}
                        data-agent-confirm="Downloads a copy of all your byo.fitness data and photos to this device"
                        onClick={exportAccount}
                      >
                        <Icon name="download" size={16} />
                        <span className="flex-1">
                          {exporting
                            ? "Preparing complete export…"
                            : "Export account data and photos"}
                        </span>
                      </Button>
                    )}
                  </SettingsRow>
                  <SettingsRow>
                    <ConfirmButton
                      className={settingsActionClass}
                      question={{
                        title: dirty
                          ? "Sign out and discard your unsaved changes?"
                          : "Sign out of byo.fitness?",
                        confirm: "Sign out",
                      }}
                      agentConfirm={
                        dirty
                          ? "Signs you out of byo.fitness on this device and discards your unsaved Settings changes"
                          : "Signs you out of byo.fitness on this device"
                      }
                      onConfirm={(source) => {
                        signingOut.current = true;
                        return signOut({ redirectUrl: "/" }).catch(
                          (reason: unknown) => {
                            signingOut.current = false;
                            showError(
                              "byo.fitness couldn't sign you out. Check your connection and try again.",
                            );
                            // The assistant learns its press failed.
                            if (source === "agent") throw reason;
                          },
                        );
                      }}
                    >
                      <Icon name="signOut" size={16} />
                      <span className="flex-1">Sign out</span>
                    </ConfirmButton>
                  </SettingsRow>
                  <SettingsRow>
                    <Button
                      className={cn(settingsActionClass, "text-destructive")}
                      render={<Link to="/delete-account" />}
                    >
                      <Icon name="close" size={16} />
                      <span className="flex-1">Delete account</span>
                    </Button>
                  </SettingsRow>
                </SettingsCard>
                <p className="m-0 text-meta text-muted-foreground">
                  Store your export privately.
                </p>
              </SettingsGroup>
              <SettingsGroup id="about" title="About">
                <SettingsCard>
                  <SettingsRow>
                    <Link to="/about" className={settingsActionClass}>
                      <Icon name="info" size={16} />
                      <span className="flex-1">Status circles and motion</span>
                      <Icon
                        name="forward"
                        size={16}
                        className="text-muted-foreground"
                      />
                    </Link>
                  </SettingsRow>
                  {betaOpen && (
                    <SettingsRow>
                      <Link to="/beta" className={settingsActionClass}>
                        <Icon name="play" size={16} />
                        <span className="flex-1">Join the iPhone beta</span>
                        <Icon
                          name="forward"
                          size={16}
                          className="text-muted-foreground"
                        />
                      </Link>
                    </SettingsRow>
                  )}
                  <SettingsRow>
                    <Link to="/docs" className={settingsActionClass}>
                      <Icon name="layers" size={16} />
                      <span className="flex-1">byo.fitness guides</span>
                      <Icon
                        name="forward"
                        size={16}
                        className="text-muted-foreground"
                      />
                    </Link>
                  </SettingsRow>
                  <SettingsRow>
                    <Link to="/privacy" className={settingsActionClass}>
                      <Icon name="lock" size={16} />
                      <span className="flex-1">Privacy policy</span>
                      <Icon
                        name="forward"
                        size={16}
                        className="text-muted-foreground"
                      />
                    </Link>
                  </SettingsRow>
                  <SettingsRow>
                    <Link to="/support" className={settingsActionClass}>
                      <Icon name="help" size={16} />
                      <span className="flex-1">Support</span>
                      <Icon
                        name="forward"
                        size={16}
                        className="text-muted-foreground"
                      />
                    </Link>
                  </SettingsRow>
                </SettingsCard>
              </SettingsGroup>
            </div>
          </div>
          {saveBar}
        </form>
      </div>
    </Page>
  );
}

/** An empty dashed square in the colour the next routine will take. */
function NextSlot({ kind }: { kind: SessionKind }) {
  return (
    <span
      aria-hidden="true"
      data-slot="next-slot"
      className={cn(
        "size-2.5 flex-none rounded-[3px] border-[1.5px] border-dashed",
        slotBorder[kind],
      )}
    />
  );
}
const slotBorder: Record<SessionKind, string> = {
  a: "border-session-a",
  b: "border-session-b",
  c: "border-session-c",
  run: "border-session-run",
  other: "border-session-other",
};

/** Seconds as m:ss, as the rest timer shows them. */
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
/** Seconds in words: "2 minutes", "90 seconds". */
function spoken(seconds: number) {
  if (seconds % 60) return `${seconds} seconds`;
  const minutes = seconds / 60;
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}
/** A routine's rest between sets, or its range when exercises differ. */
function restRange(routine: Settings["routines"][number]) {
  const rests = routine.exercises.map((exercise) => exercise.rest);
  return { min: Math.min(...rests), max: Math.max(...rests) };
}
function restText(routine: Settings["routines"][number]) {
  if (!routine.exercises.length) return "–";
  const { min, max } = restRange(routine);
  return min === max ? clock(min) : `${clock(min)}–${clock(max)}`;
}
function restWords(routine: Settings["routines"][number]) {
  if (!routine.exercises.length) return "no rest set";
  const { min, max } = restRange(routine);
  return min === max
    ? `${spoken(min)} rest`
    : `${spoken(min)} to ${spoken(max)} rest`;
}

/** The groups on Settings, in order, for the section menu. */
const settingsSections = [
  { id: "appearance", title: appearanceCopy.title },
  { id: "days", title: "Days" },
  { id: "routines", title: "Routines" },
  { id: "audio", title: runCopy.audio },
  { id: "nutrients", title: "Nutrients" },
  { id: "planning-profile", title: "Planning profile" },
  { id: "equipment", title: "Your equipment" },
  { id: "data", title: "Data" },
  { id: "about", title: "About" },
];

/**
 * The section menu beside Settings from 1024px: a link to each group.
 * Audio appears once Fitness stores its setting.
 */
function SettingsMenu({ audio }: { audio: boolean }) {
  const sections = settingsSections.filter(({ id }) => id !== "audio" || audio);
  return (
    <nav
      aria-label="Settings sections"
      className="sticky top-[calc(var(--header)+1.5rem)] hidden lg:block"
    >
      <ul className="m-0 grid list-none gap-0.5 p-0">
        {sections.map(({ id, title }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              onClick={(event) => {
                // Scroll here, so the unsaved-changes check doesn't take the
                // jump for leaving Settings.
                const group = document.getElementById(id);
                if (!group) return;
                event.preventDefault();
                group.scrollIntoView();
                group.tabIndex = -1;
                group.focus({ preventScroll: true });
              }}
              className="block rounded-lg px-3 py-2 text-[0.9375rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-foreground focus-visible:text-foreground"
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** The next two weeks as the edited repeating week would schedule them. */
function RotationPreview({ draft: edited }: { draft: Settings }) {
  const { today, settings, sync } = useAccount();
  // Days already past this week keep the week that applied then.
  const draft = recordPlanChange(settings, edited, sync.storedContract, today);
  if (
    !z.iso.date().safeParse(draft.startDate).success ||
    !draft.routines.length
  )
    return null;
  const monday = mondayOf(today);
  return (
    <section className="grid gap-3" aria-label="Next two weeks">
      {[0, 7].map((offset) => (
        <div key={offset} className="grid gap-1.5">
          <p className="m-0 text-eyebrow text-muted-foreground uppercase">
            Week of {formatShortDate(addDays(monday, offset))}
          </p>
          {/* Phones list the days one under another, as on iPhone, so
              session names wrap between words. */}
          <ol className="m-0 grid list-none gap-1 p-0 sm:grid-cols-7">
            {weekdays.map((name, index) => {
              const day = addDays(monday, offset + index);
              const plan = scheduled(draft, day);
              return (
                <li
                  key={day}
                  className="grid min-w-0 grid-cols-[2.5rem_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground sm:grid-cols-1 sm:content-start sm:items-stretch sm:px-1 sm:text-center sm:text-[0.6875rem]"
                >
                  <span className="font-semibold sm:font-normal">{name}</span>
                  <span className="grid h-3 place-items-center">
                    {plan.type === "rest" ? (
                      <StatusCircle state="rest" size={14} hidden />
                    ) : (
                      <SessionSwatch
                        kind={sessionKindOf(draft, plan)}
                        size="md"
                      />
                    )}
                  </span>
                  <span className="grid min-w-0 gap-1.5 sm:gap-1">
                    <b
                      className={cn(
                        "text-sm font-semibold wrap-break-word text-foreground sm:text-[0.75rem]",
                        plan.type === "rest" &&
                          "font-normal text-muted-foreground sm:font-semibold",
                      )}
                    >
                      {plan.type === "strength"
                        ? (plan.routine?.name ?? "Strength")
                        : plan.type === "run"
                          ? (plan.run?.name ?? "Run")
                          : "Rest"}
                    </b>
                    {plan.type === "run" && plan.run && (
                      <RunTimelineBar
                        timeline={runTimeline(plan.run)}
                        size="micro"
                        interactive={false}
                      />
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      <p className="m-0 text-meta text-muted-foreground">
        Preview of the unsaved plan. Save to apply it to your week.
      </p>
    </section>
  );
}
