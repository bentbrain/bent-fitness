import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Button, Toggle } from "@bent/ui/sdk/button";
import {
  lastExercise,
  loadTag,
  loadWording,
  setResult,
  settingsId,
} from "@bent/fitness-contracts/domain";
import type {
  CustomExercise,
  Exercise,
  Settings,
} from "@bent/fitness-contracts/domain";
import {
  catalogueFacts,
  catalogueLinkFor,
  customExerciseFor,
  demonstrationSearchUrl,
  guideExerciseId,
  exerciseNameFor,
  exerciseTileNames,
  libraryExercises,
  linkToCatalogue,
  writtenLabel,
} from "@bent/fitness-contracts/custom";
import {
  guideIllustrated,
  guideImagePath,
  guides,
  guideThumbPath,
} from "@bent/fitness-contracts/guides";
import { formatDuration } from "@bent/fitness-contracts/timing";
import { routineAddition, storedExercises } from "@bent/fitness-contracts";
import { catalogue } from "@bent/fitness-contracts/catalogue";
import { useAccount } from "./account-context";
import { Icon } from "./icons";
import { Dialog } from "@ui-sdk/react/dialog";
import { cn } from "@bent/ui/utils";
import { IllustrationReport } from "./illustration-report";
import { Card } from "./ui/card";
import { Page, PageHeader, PageTitle } from "./ui/page";
import { SessionSwatch } from "@/components/ui/session-swatch";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { useWide } from "./use-wide";
import { exerciseGridClass } from "./skeletons";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  sheetCloseClass,
} from "./ui/sheet";
import { textLinkVariants } from "./ui/text-link";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on the history entry a catalogue tile opens. */
    fitnessGuideFromTile?: boolean;
  }
}

/**
 * History entries whose guide has already opened in this page, so Back,
 * Forward or a return to Exercises leaves focus and scroll where the
 * browser restores them.
 */
const openedEntries = new Set<string>();

const guideFor = (id: string) => guides.find((guide) => guide.id === id);
const nameFor = (settings: Settings, id: string) =>
  exerciseNameFor(settings, id) ?? "Exercise";

/** "3 × 8–12 reps each side · 2:00 rest" */
export function prescriptionText(exercise: Exercise) {
  const unit =
    exercise.mode === "seconds"
      ? exercise.side
        ? "seconds each side"
        : "seconds"
      : exercise.side
        ? "reps each side"
        : "reps";
  const tag = loadTag(exercise);
  return `${exercise.sets} × ${exercise.min}–${exercise.max} ${unit}${tag ? ` · ${tag}` : ""} · ${formatDuration(exercise.rest)} rest`;
}

/** How to record the exercise, in plain words. */
function recordingNotes(exercise: Exercise) {
  if (exercise.mode === "seconds")
    return exercise.side
      ? "Hold each side for time. Log the seconds for left and right."
      : "Hold for time. Log the seconds you held with good form.";
  // The note names no unit, so either unit reads the same.
  const { note } = loadWording(exercise, "kg");
  return exercise.side
    ? `${note} Log the reps for your left and right side separately.`
    : `${note} Log the reps you completed with control.`;
}

/** The middle frames of an exercise illustration, as a small picture. */
export function ExerciseThumb({
  id,
  className,
}: {
  id: string;
  /** Overrides the 56px width or the frame, such as for a full-width tile. */
  className?: string;
}) {
  const thumb = guideThumbPath(id);
  // The illustrations are drawn on white, so their frame stays white in
  // dark mode too.
  const frame =
    "relative block aspect-5/4 w-14 flex-none overflow-hidden rounded-md border border-border";
  return thumb ? (
    <span
      data-slot="exercise-thumb"
      className={cn(frame, "bg-white", className)}
    >
      <img
        className="block size-full object-cover object-left"
        src={thumb}
        alt=""
        width={512}
        height={206}
        loading="lazy"
        decoding="async"
      />
    </span>
  ) : (
    <span
      data-slot="exercise-thumb"
      data-empty=""
      className={cn(
        frame,
        "grid place-items-center bg-muted text-muted-foreground",
        className,
      )}
      aria-hidden="true"
    >
      <Icon name="exercises" size={28} />
    </span>
  );
}

/** A guide's subheadings, such as Set up and Move. */
const guideHeading =
  "m-0 text-[0.6875rem] font-bold tracking-wider text-muted-foreground uppercase";
const guideText = "m-0 text-sm/relaxed";
const noteClass = "m-0 text-xs text-muted-foreground";
/**
 * The guide's text column: 4px from each heading to its text, 16px before
 * the next heading.
 */
const copyClass = "grid min-w-0 content-start gap-4 [&>div]:grid [&>div]:gap-1";

/** The picture above the text, then the text. */
const detailClass = "grid min-w-0 gap-5";

/** A tutorial or demonstration link: underlined, with an external mark. */
const videoLinkClass =
  "grid w-fit max-w-full gap-0.5 text-sm font-semibold text-foreground no-underline";

function VideoLinkLabel({ title, credit }: { title: string; credit: string }) {
  return (
    <>
      <span className="inline-flex items-center gap-1.5 underline underline-offset-4">
        {title}
        <Icon name="external" size={16} />
        <span className="sr-only"> (opens YouTube)</span>
      </span>
      <span className="text-xs font-normal wrap-anywhere text-muted-foreground">
        {credit}
      </span>
    </>
  );
}

/** How to record an exercise, each routine's prescription and the last result. */
function RecordingFacts({
  id,
  fallback,
  prescription,
  headingLevel,
}: {
  id: string;
  fallback: Exercise | undefined;
  /** The prescription being planned or logged, when the guide opened from one. */
  prescription?: Exercise;
  headingLevel: 2 | 3;
}) {
  const { settings, sync } = useAccount();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const inPlan = settings.routines.flatMap((routine) =>
    routine.exercises
      .filter((exercise) => exercise.id === id)
      .map((exercise) => ({ routine, exercise })),
  );
  const measured = prescription ?? inPlan[0]?.exercise ?? fallback;
  const previous = lastExercise(
    sync.records,
    prescription?.id ?? id,
    settings.exerciseLinks,
    measured,
  );
  if (!measured) return null;
  return (
    <div data-slot="fact-list">
      <Heading className={guideHeading}>How to record it</Heading>
      <p className={guideText}>{recordingNotes(measured)}</p>
      {inPlan.length ? (
        <ul className="m-0 mt-1 grid list-none gap-1 p-0 text-sm">
          {inPlan.map(({ routine, exercise }) => (
            <li key={routine.id} className="flex items-baseline gap-2">
              <SessionSwatch
                kind={sessionKindOf(settings, { type: "strength", routine })}
                size="xs"
                className="translate-y-[-1px]"
              />
              <span>
                <strong className="font-semibold">{routine.name}</strong> ·{" "}
                {prescriptionText(exercise)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={noteClass}>
          Not in your routines.{" "}
          {routineAddition(measured.id, sync.storedContract).text}
        </p>
      )}
      <p className="m-0 mt-1 text-sm text-muted-foreground">
        Last time:{" "}
        <span className="font-mono text-xs text-foreground">
          {previous
            ? previous.sets
                .map((set) =>
                  setResult(set, previous.prescription, settings.units),
                )
                .join(" · ")
            : "Not recorded yet"}
        </span>
      </p>
    </div>
  );
}

/** Set up, Move and Watch for, from a guide or a written exercise. */
function GuideText({
  setup,
  steps,
  avoid,
  headingLevel,
}: {
  setup: string;
  steps: string[];
  avoid: string;
  headingLevel: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <>
      <div>
        <Heading className={guideHeading}>Set up</Heading>
        <p className={guideText}>{setup}</p>
      </div>
      <div>
        <Heading className={guideHeading}>Move</Heading>
        <ol className="m-0 grid list-decimal gap-1 pl-5 text-sm/relaxed marker:font-bold marker:text-muted-foreground">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <div>
        <Heading className={guideHeading}>Watch for</Heading>
        <p className={guideText}>{avoid}</p>
      </div>
    </>
  );
}

/**
 * Offers to switch a written exercise to the catalogue entry that now
 * covers it, then opens that entry's guide.
 */
function CatalogueLinkOffer({ id }: { id: string }) {
  const { settings, sync } = useAccount();
  const navigate = useNavigate();
  // Switch only to entries Fitness can store, so the save isn't refused.
  const entries = storedExercises(catalogue, sync.storedContract);
  const link = catalogueLinkFor(settings, id, entries);
  if (!link) return null;
  const pictured = guideIllustrated(link.entry.id);
  function relink() {
    const latest = sync.latest(settingsId);
    if (latest.data?.kind !== "settings") return;
    const current = catalogueLinkFor(latest.data, id, entries);
    if (!current) return;
    if (
      sync.put(
        linkToCatalogue(latest.data, id, current.entry),
        settingsId,
        latest.revision,
      )
    )
      void navigate({ to: "/guides", search: { exercise: current.entry.id } });
  }
  return (
    <Card
      tone="accent"
      data-slot="catalogue-link"
      className="max-w-prose items-start gap-2"
    >
      <h2 className="m-0 text-card-title">
        {pictured
          ? "A guide with pictures is available"
          : "A catalogue guide is available"}
      </h2>
      <p className="m-0">
        {link.entry.name} has {pictured ? "an illustrated" : "a written"} guide
        and a tutorial video. Use it in your routines and planned sessions in
        place of this one. Workouts you recorded keep their results.
      </p>
      <Button
        appearance="primary"
        data-agent-confirm={`Replaces ${link.custom.name} with ${link.entry.name} in your routines and planned sessions`}
        onClick={relink}
      >
        {pictured ? "Use the illustrated guide" : "Use the catalogue guide"}
      </Button>
    </Card>
  );
}

/** A written exercise's guide: demonstration search, records and steps. */
function WrittenDetail({
  custom,
  prescription,
  headingLevel,
}: {
  custom: CustomExercise;
  prescription?: Exercise;
  headingLevel: 2 | 3;
}) {
  const { settings } = useAccount();
  return (
    <div
      data-slot="exercise-detail"
      data-text=""
      className={detailClass}
      data-feedback-id="guide-written"
      data-feedback-private
      data-feedback-redact
    >
      <div data-slot="exercise-copy" className={copyClass}>
        <p className="m-0 flex items-center gap-1.5 text-meta font-semibold text-emphasis">
          <Icon name="info" size={16} />
          {writtenLabel}
        </p>
        <GuideText {...custom} headingLevel={headingLevel} />
        <RecordingFacts
          id={custom.id}
          fallback={libraryExercises(settings).find((e) => e.id === custom.id)}
          prescription={prescription}
          headingLevel={headingLevel}
        />
        <Button
          className={videoLinkClass}
          render={
            <a
              href={demonstrationSearchUrl(custom.name)}
              target="_blank"
              rel="noreferrer"
            />
          }
        >
          <VideoLinkLabel
            title="Find a demonstration"
            credit="YouTube search"
          />
        </Button>
        <p className={noteClass}>
          Search results open on YouTube. Start light and stop if a movement
          hurts.
        </p>
      </div>
    </div>
  );
}

/**
 * Setup, steps, video and plan details for one exercise, with its picture
 * when it has one.
 */
function ExerciseDetail({
  id,
  prescription,
  headingLevel = 2,
}: {
  id: string;
  /** The prescription being planned or logged, for exercises without a guide. */
  prescription?: Exercise;
  headingLevel?: 2 | 3;
}) {
  const { settings } = useAccount();
  const guide = guideFor(id);
  const custom = guide ? undefined : customExerciseFor(settings, id);
  if (custom)
    return (
      <WrittenDetail
        custom={custom}
        prescription={prescription}
        headingLevel={headingLevel}
      />
    );
  if (!guide)
    return (
      <>
        {prescription && (
          <>
            <p className="m-0 font-semibold">
              {prescriptionText(prescription)}
            </p>
            <p className={guideText}>{recordingNotes(prescription)}</p>
          </>
        )}
        <p className={guideText}>
          Use a familiar movement and a light practice set. Ask a qualified
          trainer for setup and form guidance.
        </p>
      </>
    );
  const image = guideImagePath(guide.id);
  return (
    <div
      data-slot="exercise-detail"
      data-text={image ? undefined : ""}
      className={detailClass}
      data-feedback-id={`guide-${id}`}
      data-feedback-private
      data-feedback-redact
    >
      {image && (
        <figure
          data-slot="exercise-illustration"
          className="m-0 grid min-w-0 content-start justify-items-start gap-2"
        >
          <Button
            className="group grid w-full gap-2 rounded-xl text-xs font-semibold text-foreground no-underline"
            render={<a href={image} target="_blank" rel="noreferrer" />}
          >
            <img
              className="h-auto w-full rounded-xl border border-border bg-white transition-shadow group-hover:shadow-lift"
              src={image}
              alt={guide.illustrationAlt}
              width={1024}
              height={1536}
              loading="lazy"
              decoding="async"
            />
            <span className="group-hover:underline">
              Open illustration at full size ↗
            </span>
          </Button>
          <figcaption className="text-xs text-muted-foreground">
            AI-generated reference. Compare both views with the written cues and
            video demonstration.
          </figcaption>
          <IllustrationReport
            exercise={guide.id}
            revision={guide.revision}
            name={nameFor(settings, id)}
          />
        </figure>
      )}
      <div data-slot="exercise-copy" className={copyClass}>
        <GuideText {...guide} headingLevel={headingLevel} />
        <RecordingFacts
          id={id}
          fallback={libraryExercises(settings).find((e) => e.id === id)}
          prescription={prescription}
          headingLevel={headingLevel}
        />
        <Button
          className={videoLinkClass}
          render={
            <a
              href={`https://www.youtube.com/watch?v=${guide.video}`}
              target="_blank"
              rel="noreferrer"
            />
          }
        >
          <VideoLinkLabel title="Watch tutorial" credit={guide.credit} />
        </Button>
        <p className={noteClass}>
          Tutorial opens on YouTube. Start light and stop if a movement hurts.
        </p>
      </div>
    </div>
  );
}

/**
 * A "How to" button that opens the exercise guide over the current screen.
 * Closing it returns focus to the button and leaves the page state unchanged.
 */
export function ExerciseHelp({
  id: requested,
  prescription,
}: {
  id: string;
  /** The prescription being planned or logged, for exercises without a guide. */
  prescription?: Exercise;
}) {
  const { settings } = useAccount();
  // A custom exercise switched to the catalogue opens the catalogue guide.
  const id = guideExerciseId(settings, requested);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const listed = Boolean(guideFor(id) ?? customExerciseFor(settings, id));
  const name = listed
    ? nameFor(settings, id)
    : (prescription?.name ?? nameFor(settings, id));
  return (
    <>
      <Button
        ref={opener}
        className="inline-flex min-h-9 flex-none items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-meta font-semibold whitespace-nowrap text-accent-foreground transition-colors hover:bg-accent-border"
        aria-label={`How to do ${name}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name="info" size={16} />
        How to
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <SheetBackdrop />
        <SheetContent
          // The sheet renders outside the screen, so a guide to your own
          // exercise carries its own privacy marks.
          {...(guideFor(id)
            ? {}
            : { "data-feedback-private": true, "data-feedback-redact": true })}
          finalFocus={() => opener.current}
        >
          <SheetHeader>
            <SheetTitle>{name}</SheetTitle>
            <Button
              className={sheetCloseClass}
              aria-label="Close guide"
              onClick={() => setOpen(false)}
            >
              <Icon name="close" />
            </Button>
          </SheetHeader>
          <SheetBody>
            <ExerciseDetail
              id={id}
              prescription={prescription}
              headingLevel={3}
            />
            {/* Catalogue and written exercises have a page in Exercises. */}
            {listed && (
              <Button
                className={textLinkVariants({ kind: "standalone" })}
                render={
                  <Link
                    to="/guides"
                    search={{ exercise: id }}
                    onClick={() => setOpen(false)}
                  />
                }
              >
                Open in Exercises
              </Button>
            )}
          </SheetBody>
        </SheetContent>
      </Dialog>
    </>
  );
}

/** Which exercises the catalogue shows: all, one routine's or none of them. */
type Filter = "all" | "none" | { routine: string };

/**
 * One exercise's How to: the routine it's in, its name, the picture and
 * the written guide. A side panel from 1024px, a sheet on phones.
 */
function HowToPanel({
  id,
  custom,
  routineId,
}: {
  id: string;
  custom: boolean;
  /** The routine the catalogue is filtered to, whose prescription shows. */
  routineId?: string;
}) {
  const { settings } = useAccount();
  const routines = settings.routines.filter((item) =>
    item.exercises.some((exercise) => exercise.id === id),
  );
  const filtered = routines.find((item) => item.id === routineId);
  const routine = filtered ?? routines[0];
  const measured =
    routine?.exercises.find((exercise) => exercise.id === id) ??
    libraryExercises(settings).find((exercise) => exercise.id === id);
  const heading = useId();
  return (
    <div className="grid gap-5" aria-labelledby={heading} role="group">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {measured && (
            <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground">
              {routine && (
                <SessionSwatch
                  kind={sessionKindOf(settings, { type: "strength", routine })}
                  size="xs"
                />
              )}
              {[
                routines.map((item) => item.name).join(", "),
                catalogueFacts(measured, Boolean(routine)),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <h2
            id={heading}
            data-slot="guide-title"
            tabIndex={-1}
            className="mt-1 mb-0 rounded-sm text-2xl leading-tight font-bold tracking-tight"
          >
            {nameFor(settings, id)}
          </h2>
        </div>
        <Button
          className={sheetCloseClass}
          aria-label="Close guide"
          render={<Link to="/guides" search={{}} resetScroll={false} />}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>
      {custom && <CatalogueLinkOffer id={id} />}
      <ExerciseDetail
        id={id}
        // Under a routine's filter, recording and Last time follow that
        // routine's prescription.
        prescription={filtered?.exercises.find(
          (exercise) => exercise.id === id,
        )}
        headingLevel={3}
      />
    </div>
  );
}

/** The exercise library, with one exercise's How to open when `exercise` is set. */
export function ExercisesScreen({
  exercise: requested,
}: {
  exercise?: string;
}) {
  const { settings } = useAccount();
  const wide = useWide();
  const tileIds = useId();
  const [filter, setFilter] = useState<Filter>("all");
  // A custom exercise switched to the catalogue opens the catalogue guide,
  // even on a page opened before the switch synced.
  const exercise = requested && guideExerciseId(settings, requested);
  const selected = exercise ? guideFor(exercise) : undefined;
  const custom =
    exercise && !selected ? customExerciseFor(settings, exercise) : undefined;
  const openId = selected?.id ?? custom?.id;
  const library = libraryExercises(settings);
  const order = [
    ...new Set([
      ...settings.routines.flatMap((routine) =>
        routine.exercises.map((item) => item.id),
      ),
      ...library.map((item) => item.id),
    ]),
  ];
  const shown = order.filter((id) => {
    if (filter === "all") return true;
    const inRoutines = settings.routines.some((routine) =>
      routine.exercises.some((e) => e.id === id),
    );
    if (filter === "none") return !inRoutines;
    return settings.routines.some(
      (routine) =>
        routine.id === filter.routine &&
        routine.exercises.some((e) => e.id === id),
    );
  });
  const tiles = shown.flatMap((id) => {
    const base = library.find((item) => item.id === id);
    if (!base) return [];
    const written = !guideFor(id) && Boolean(customExerciseFor(settings, id));
    const routines = settings.routines.filter((routine) =>
      routine.exercises.some((e) => e.id === id),
    );
    // Under a routine's filter, the tile shows that routine's prescription.
    const filtered =
      typeof filter === "object"
        ? routines.find((routine) => routine.id === filter.routine)
        : undefined;
    const planned =
      (filtered ?? routines[0])?.exercises.find((e) => e.id === id) ?? base;
    const facts = catalogueFacts(planned, routines.length > 0);
    return [{ id, base, written, routines, facts }];
  });
  // Each tile's name holds no other tile's whole name, so an agent can open
  // any tile by its name.
  const tileNames = exerciseTileNames(
    tiles.map(({ base, facts, written }) => ({
      name: base.name,
      facts,
      written,
    })),
  );
  const filterClass =
    "flex min-h-9 max-w-full items-center gap-1.5 rounded-lg px-2.5 text-left text-xs font-semibold text-foreground ring-1 ring-border-strong transition-colors hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:ring-primary";
  const panel = openId && (
    <HowToPanel
      key={openId}
      id={openId}
      custom={Boolean(custom)}
      routineId={typeof filter === "object" ? filter.routine : undefined}
    />
  );
  // Closing a guide returns focus to its tile, when the closed panel or
  // sheet took focus with it.
  const shownGuide = useRef(openId);
  useEffect(() => {
    const closed = shownGuide.current;
    shownGuide.current = openId;
    if (!closed || openId) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body)
        return;
      document.getElementById(`${tileIds}-tile-${closed}`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [openId, tileIds]);
  // A tile opening a guide moves focus to its title below 1024px, where the
  // guide takes the catalogue's place. From 1024px the catalogue narrows
  // beside the guide, so the opened tile scrolls back into view. Each
  // history entry does this once: Back and Forward keep the restored
  // position, and a click that opens no guide in this tab changes nothing.
  // The router changes its location before the page renders the new entry,
  // so this follows the location the page shows.
  const entry = useRouterState({
    select: (state) => state.resolvedLocation?.state.__TSR_key,
  });
  const fromTile = useRouterState({
    select: (state) =>
      state.resolvedLocation?.state.fitnessGuideFromTile === true,
  });
  // The entry the page loads or returns to opens nothing.
  const arrived = useRef(false);
  useEffect(() => {
    if (!entry) return;
    const first = !arrived.current;
    arrived.current = true;
    if (openedEntries.has(entry)) return;
    openedEntries.add(entry);
    if (first || !fromTile || !openId) return;
    if (wide)
      document
        .getElementById(`${tileIds}-tile-${openId}`)
        ?.scrollIntoView({ block: "nearest" });
    else
      document
        .querySelector<HTMLElement>("[data-slot=guide-title]")
        ?.focus({ preventScroll: true });
  }, [entry, fromTile, openId, wide, tileIds]);
  // A written exercise's name and id belong to the account, so feedback
  // captures leave its guide out.
  const own = custom
    ? { "data-feedback-private": true, "data-feedback-redact": true }
    : {};
  return (
    <Page
      className={cn(
        "gap-6",
        wide &&
          openId &&
          "lg:grid-cols-[minmax(0,1fr)_minmax(0,27.5rem)] lg:items-start",
      )}
      data-feedback-private
      data-feedback-redact
    >
      <div className="grid min-w-0 content-start gap-6">
        <PageHeader>
          <PageTitle ket="default">Exercises</PageTitle>
        </PageHeader>
        <div
          hidden={Boolean(panel && !wide)}
          role="group"
          aria-label="Show exercises"
          className="flex flex-wrap gap-1.5"
        >
          <Toggle
            className={filterClass}
            pressed={filter === "all"}
            onPressedChange={(pressed) => pressed && setFilter("all")}
          >
            All
          </Toggle>
          {settings.routines.map((routine) => (
            <Toggle
              key={routine.id}
              className={filterClass}
              // Routine names are free text. Ending each name with "routine"
              // keeps it apart from All and Not in your routines.
              aria-label={`${routine.name} routine`}
              pressed={
                typeof filter === "object" && filter.routine === routine.id
              }
              onPressedChange={(pressed) =>
                setFilter(pressed ? { routine: routine.id } : "all")
              }
            >
              <SessionSwatch
                kind={sessionKindOf(settings, { type: "strength", routine })}
                size="xs"
              />
              {routine.name}
            </Toggle>
          ))}
          <Toggle
            className={filterClass}
            pressed={filter === "none"}
            onPressedChange={(pressed) => setFilter(pressed ? "none" : "all")}
          >
            Not in your routines
          </Toggle>
        </div>
        <ul
          hidden={Boolean(panel && !wide)}
          data-slot="exercise-grid"
          className={cn(
            exerciseGridClass,
            !(wide && openId) && "xl:grid-cols-3",
          )}
        >
          {tiles.map(({ id, base, written, routines, facts }, index) => {
            const isOpen = id === openId;
            return (
              <li key={id} data-slot="exercise-tile" className="flex min-w-0">
                <Button
                  className={cn(
                    "flex w-full min-w-0 scroll-mt-[calc(var(--header)+1rem)] scroll-mb-4 items-center gap-3 rounded-xl border bg-card p-3 text-left text-card-foreground no-underline shadow-card transition-colors hover:border-border-strong",
                    isOpen
                      ? "border-emphasis ring-1 ring-emphasis"
                      : "border-border",
                  )}
                  render={
                    <Link
                      to="/guides"
                      search={{ exercise: id }}
                      state={{ fitnessGuideFromTile: true }}
                      // Beside the catalogue, opening a guide keeps it where
                      // it was. In its place, the guide opens at the top.
                      resetScroll={!wide}
                      id={`${tileIds}-tile-${id}`}
                      aria-current={isOpen ? "true" : undefined}
                      aria-label={tileNames[index]}
                      aria-describedby={
                        routines.length ? `${tileIds}-${id}` : undefined
                      }
                    />
                  }
                >
                  <ExerciseThumb
                    id={id}
                    className="aspect-square w-14 rounded-lg"
                  />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <strong className="line-clamp-2 text-sm font-semibold wrap-break-word">
                      {base.name}
                    </strong>
                    <span className="text-xs text-muted-foreground">
                      {facts}
                    </span>
                    {written && (
                      <span className="text-xs font-semibold text-emphasis">
                        {writtenLabel}
                      </span>
                    )}
                    {routines.length > 0 && (
                      // The routines describe the tile rather than name it, so
                      // its name never holds a routine filter's name.
                      <span
                        id={`${tileIds}-${id}`}
                        className="mt-1 flex gap-1"
                        title={`In ${routines.map((r) => r.name).join(" and ")}`}
                      >
                        <span className="sr-only">
                          {`In ${routines.map((r) => r.name).join(" and ")}`}
                        </span>
                        {routines.map((routine) => (
                          <SessionSwatch
                            key={routine.id}
                            kind={sessionKindOf(settings, {
                              type: "strength",
                              routine,
                            })}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
        {/* Below 1024px a guide takes the catalogue's place, so a report
            on it is the only dialog. It follows the hidden tiles, so Tab
            from the tile that opened it reaches the guide next. */}
        {panel && !wide && (
          <section
            aria-label="How to"
            className="rounded-xl border border-border bg-popover p-4 shadow-card motion-safe:animate-open motion-reduce:animate-fade-in sm:p-6"
            {...own}
          >
            {panel}
          </section>
        )}
      </div>
      {panel && wide && (
        <aside
          aria-label="How to"
          className="sticky top-[calc(var(--header)+1rem)] max-h-[calc(100dvh-var(--header)-2rem)] overflow-y-auto rounded-xl border border-border bg-popover p-6 shadow-lift motion-safe:animate-open motion-reduce:animate-fade-in [&_[data-slot=exercise-illustration]_img]:max-h-[min(26rem,45dvh)] [&_[data-slot=exercise-illustration]_img]:object-contain"
          {...own}
        >
          {panel}
        </aside>
      )}
    </Page>
  );
}
