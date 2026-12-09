import { useEffect, useId, useMemo, useState } from "react";
import { Dialog } from "@ui-sdk/react/dialog";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Button, Toggle, buttonVariants } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { appContract } from "@bent/fitness-contracts";
import type { Entity, Workout } from "@bent/fitness-contracts/domain";
import type { RunDetails } from "@bent/fitness-contracts/run-details";
import {
  defaultRunShareFields,
  defaultWorkoutShareFields,
  runShareContent,
  runShareFields,
  runTemplatesFor,
  shareCopy,
  shareFieldLabels,
  shareFieldAvailable,
  shareFieldOn,
  shareFieldsFor,
  shareFileName,
  shareTemplateInfo,
  toggleShareField,
  workoutShareContent,
  workoutShareFields,
  workoutShareTemplates,
} from "@bent/fitness-contracts/share";
import type {
  ShareContent,
  ShareField,
  ShareFields,
  ShareTemplate,
} from "@bent/fitness-contracts/share";
import { shareCardSvg } from "@bent/fitness-contracts/share-card";
import { readRunDetails } from "../server/run-details-functions";
import { shareChoiceKey } from "../storage-keys";
import { useAccount } from "./account-context";
import { Icon, type IconName } from "./icons";
import {
  canCopyImage,
  canShareImage,
  download,
  pngOf,
  shareFontFamily,
  useShareFontCss,
  useSvgUrl,
} from "./share-image";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  sheetCloseClass,
} from "./ui/sheet";
import { Skeleton } from "./ui/skeleton";

type Kind = ShareContent["kind"];
type Backdrop = "photo" | "clear";
type Choice = { template: ShareTemplate; fields: ShareFields };

/**
 * Where a transparent card previews: over a stand-in photo or a
 * checkerboard. The exported PNG stays clear either way.
 */
const backdropClass: Record<Backdrop, string> = {
  photo: "bg-linear-to-b from-wall-dusk-from via-wall-dusk-via to-wall-dusk-to",
  clear:
    "bg-[repeating-conic-gradient(var(--color-border-strong)_0_25%,var(--color-card)_0_50%)] bg-size-[16px_16px]",
};

const savedChoice = z.object({
  template: z.string().optional(),
  fields: z.record(z.string(), z.boolean()).optional(),
});

function templatesFor(kind: Kind): readonly ShareTemplate[] {
  // A run's route stays on the iPhone, so the website offers the cards
  // without one.
  return kind === "run" ? runTemplatesFor(false) : workoutShareTemplates;
}

/** The card and details last chosen for this kind, or the defaults. */
function readChoice(owner: string, kind: Kind): Choice {
  const templates = templatesFor(kind);
  const fields: ShareFields =
    kind === "run"
      ? { ...defaultRunShareFields }
      : { ...defaultWorkoutShareFields };
  const names: readonly ShareField[] =
    kind === "run" ? runShareFields : workoutShareFields;
  let template = templates[0];
  try {
    const raw = localStorage.getItem(shareChoiceKey(owner, kind));
    const saved = raw ? savedChoice.safeParse(JSON.parse(raw)) : undefined;
    if (saved?.success) {
      template =
        templates.find((name) => name === saved.data.template) ?? template;
      for (const name of names) {
        const value = saved.data.fields?.[name];
        if (value !== undefined) fields[name] = value;
      }
    }
  } catch {
    // Without storage the sheet opens with the defaults.
  }
  return { template, fields };
}

function saveChoice(owner: string, kind: Kind, choice: Choice) {
  try {
    localStorage.setItem(shareChoiceKey(owner, kind), JSON.stringify(choice));
  } catch {
    // The choice lasts until the sheet closes.
  }
}

/** The Share button and sheet for a run, with the run's details when it has them. */
export function ShareRunButton({
  runId,
  name,
  label,
  run,
  details,
  className,
}: {
  runId: string;
  /** The run's name as the page shows it. */
  name: string;
  /** The run as History labels it, for the button's accessible name. */
  label: string;
  run: Extract<Entity, { kind: "run" }>;
  /** The loaded details, or `undefined` to load them when the sheet opens. */
  details?: RunDetails | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const read = useServerFn(readRunDetails);
  const version = run.details?.version;
  const [loaded, setLoaded] = useState<{
    version: number;
    details: RunDetails | null;
  }>();
  const load = details === undefined && version !== undefined && open;
  useEffect(() => {
    if (!load || loaded?.version === version) return;
    const controller = new AbortController();
    read({
      data: { id: runId, contract: appContract },
      signal: controller.signal,
    }).then(
      (answer) =>
        setLoaded({
          version,
          details: "found" in answer ? (answer.found?.details ?? null) : null,
        }),
      () => {
        // Without its details the card shows what the run's record holds.
        if (!controller.signal.aborted) setLoaded({ version, details: null });
      },
    );
    return () => controller.abort();
  }, [load, loaded?.version, version, read, runId]);
  const known =
    details !== undefined
      ? details
      : version === undefined
        ? null
        : loaded?.version === version
          ? loaded.details
          : undefined;
  const content = useMemo(
    () =>
      runShareContent({ name, run, details: known ?? null, hasRoute: false }),
    [name, run, known],
  );
  return (
    <>
      <ShareTrigger
        label={label}
        className={className}
        onClick={() => setOpen(true)}
      />
      <ShareDialog
        open={open}
        onOpenChange={setOpen}
        content={content}
        date={run.date}
        pending={known === undefined}
      />
    </>
  );
}

/** The Share button and sheet for a finished workout. */
export function ShareWorkoutButton({
  workout,
  label,
  className,
}: {
  workout: Workout;
  /** The workout as History labels it, for the button's accessible name. */
  label: string;
  className?: string;
}) {
  const { settings } = useAccount();
  const [open, setOpen] = useState(false);
  const content = useMemo(
    () => workoutShareContent(workout, settings.units),
    [workout, settings.units],
  );
  return (
    <>
      <ShareTrigger
        label={label}
        className={className}
        onClick={() => setOpen(true)}
      />
      <ShareDialog
        open={open}
        onOpenChange={setOpen}
        content={content}
        date={workout.date}
        pending={false}
      />
    </>
  );
}

function ShareTrigger({
  label,
  className,
  onClick,
}: {
  label: string;
  className?: string;
  onClick: () => void;
}) {
  return (
    <Button
      appearance="outline"
      className={className}
      aria-label={`${shareCopy.share} ${label}`}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <Icon name="share" size={16} />
      {shareCopy.share}
    </Button>
  );
}

function ShareDialog({
  open,
  onOpenChange,
  ...sheet
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & SheetProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetBackdrop />
      <SheetContent
        className="sm:max-w-120"
        // The cards show health figures: feedback never captures them.
        data-feedback-private
        data-feedback-redact
      >
        {open && <ShareSheet {...sheet} onClose={() => onOpenChange(false)} />}
      </SheetContent>
    </Dialog>
  );
}

type SheetProps = {
  content: ShareContent;
  /** The session's date, `YYYY-MM-DD`, for the file name. */
  date: string;
  /** True while the run's details load. */
  pending: boolean;
};

/** A rendered card: its SVG and the PNG made from it. */
type Rendered = { svg: string; png: Promise<Blob> };

/**
 * The share sheet: a preview of the chosen card, the cards to choose from,
 * the details to show, then Share, Copy and Save.
 */
function ShareSheet({
  content,
  date,
  pending,
  onClose,
}: SheetProps & { onClose: () => void }) {
  const { owner } = useAccount();
  const kind = content.kind;
  const templates = useMemo(() => templatesFor(kind), [kind]);
  const [choice, setChoice] = useState(() => readChoice(owner, kind));
  const [backdrop, setBackdrop] = useState<Backdrop>("photo");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState<{ svg: string; blob: Blob }>();
  // The sheet mounts only in the browser, once it opens.
  const [copyable] = useState(canCopyImage);
  const [shareable] = useState(canShareImage);
  const font = useShareFontCss(attempt);

  useEffect(() => saveChoice(owner, kind, choice), [owner, kind, choice]);

  const svgs = useMemo(
    () =>
      font.state === "ready" && !pending
        ? templates.map((template) =>
            shareCardSvg({
              template,
              content,
              fields: choice.fields,
              fontFamily: shareFontFamily,
              fontCss: font.css,
            }),
          )
        : undefined,
    [font, pending, templates, content, choice.fields],
  );
  const svg = svgs?.[templates.indexOf(choice.template)];

  const rendered = useMemo<Rendered | undefined>(() => {
    if (!svg) return undefined;
    const png = pngOf(svg);
    // Failures show through the effect below.
    png.catch(() => undefined);
    return { svg, png };
    // A retry makes the PNG again from the same SVG.
  }, [svg, attempt]);

  useEffect(() => {
    if (!rendered) return;
    let current = true;
    rendered.png.then(
      (blob) => {
        if (!current) return;
        setReady({ svg: rendered.svg, blob });
        setFailed(false);
      },
      () => {
        if (!current) return;
        setFailed(true);
        setStatus(shareCopy.failed);
      },
    );
    return () => {
      current = false;
    };
  }, [rendered]);

  useEffect(() => {
    if (font.state !== "failed") return;
    setFailed(true);
    setStatus(shareCopy.failed);
  }, [font.state]);

  const info = shareTemplateInfo[choice.template];
  const previewUrl = useSvgUrl(svg);
  const fieldsHeading = useId();
  const blob = ready && ready.svg === svg ? ready.blob : undefined;
  const fileName = shareFileName(kind, date);
  const available = shareFieldsFor(content, choice.template);

  function choose(next: Choice) {
    setChoice(next);
    setStatus("");
  }

  function retry() {
    setFailed(false);
    setStatus("");
    setAttempt((count) => count + 1);
  }

  async function copy() {
    if (!blob) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setStatus(shareCopy.copied);
    } catch {
      setStatus(shareCopy.failed);
    }
  }

  function save() {
    if (!blob) return;
    try {
      download(blob, fileName);
      setStatus(shareCopy.downloaded);
    } catch {
      setStatus(shareCopy.failed);
    }
  }

  async function share() {
    if (!blob) return;
    try {
      await navigator.share({
        files: [new File([blob], fileName, { type: "image/png" })],
      });
      setStatus("");
    } catch (error) {
      // Closing the share sheet without choosing an app isn't a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus(shareCopy.failed);
    }
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>
          {kind === "run" ? shareCopy.shareRun : shareCopy.shareWorkout}
        </SheetTitle>
        <Button
          className={sheetCloseClass}
          aria-label={shareCopy.close}
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </SheetHeader>
      <SheetBody className="gap-5">
        <div data-slot="share-preview" className="relative flex justify-center">
          <CardFrame
            url={previewUrl}
            alt={shareCopy.cardLabel(info.title, kind)}
            backdrop={info.transparent ? backdrop : undefined}
            className="w-48 rounded-xl shadow-card sm:w-56"
          />
          {info.transparent && (
            <div
              role="group"
              aria-label={shareCopy.previewBackground}
              className="absolute top-0 right-0 flex flex-col gap-1"
            >
              {(["photo", "clear"] as const).map((option) => (
                <Button
                  key={option}
                  appearance="outline"
                  size="sm"
                  aria-pressed={backdrop === option}
                  className="min-h-8 px-3 text-xs aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
                  onClick={() => setBackdrop(option)}
                >
                  {option === "photo"
                    ? shareCopy.previewOnPhoto
                    : shareCopy.previewClear}
                </Button>
              ))}
            </div>
          )}
        </div>
        <div
          role="group"
          aria-label={shareCopy.templates}
          className="grid grid-cols-3 gap-3"
        >
          {templates.map((template, index) => (
            <TemplateThumb
              key={template}
              template={template}
              svg={svgs?.[index]}
              selected={template === choice.template}
              onSelect={() => choose({ ...choice, template })}
            />
          ))}
        </div>
        <section aria-labelledby={fieldsHeading} className="grid gap-2">
          <h3
            id={fieldsHeading}
            className="m-0 text-eyebrow text-muted-foreground uppercase"
          >
            {shareCopy.show}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {available.map((field) => {
              const on = shareFieldOn(
                content,
                choice.template,
                choice.fields,
                field,
              );
              return (
                <Toggle
                  key={field}
                  appearance="outline"
                  size="sm"
                  className="aria-pressed:border-foreground aria-pressed:bg-volt aria-pressed:text-volt-foreground"
                  pressed={on}
                  disabled={!shareFieldAvailable(choice.fields, field)}
                  onPressedChange={() =>
                    choose({
                      ...choice,
                      fields: toggleShareField(
                        content,
                        choice.template,
                        choice.fields,
                        field,
                      ),
                    })
                  }
                >
                  {on && <Icon name="check" size={14} />}
                  {shareFieldLabels[field]}
                </Toggle>
              );
            })}
          </div>
        </section>
        <div className="grid gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-start justify-center gap-3">
            {shareable && (
              <ShareAction
                icon="share"
                label={shareCopy.share}
                appearance="primary"
                disabled={!blob}
                onClick={() => void share()}
              />
            )}
            {copyable && (
              <ShareAction
                icon="copy"
                label={shareCopy.copy}
                ariaLabel={
                  info.transparent ? shareCopy.copySticker : shareCopy.copyImage
                }
                disabled={!blob}
                onClick={() => void copy()}
              />
            )}
            <ShareAction
              icon="download"
              label={shareCopy.save}
              ariaLabel={shareCopy.saveImage}
              appearance={shareable ? "outline" : "primary"}
              disabled={!blob}
              onClick={save}
            />
          </div>
          <p
            aria-live="polite"
            className="m-0 min-h-5 text-center text-meta text-muted-foreground"
          >
            {status}
            {failed && (
              <>
                {" "}
                <Button
                  className="font-semibold text-foreground underline underline-offset-4"
                  onClick={retry}
                >
                  {shareCopy.tryAgain}
                </Button>
              </>
            )}
          </p>
        </div>
      </SheetBody>
    </>
  );
}

/** A card at story proportions, over its preview backdrop when it's transparent. */
function CardFrame({
  url,
  alt,
  backdrop,
  className,
}: {
  url: string | undefined;
  alt: string;
  backdrop: Backdrop | undefined;
  className?: string;
}) {
  return (
    <div
      data-slot="share-card"
      className={cn(
        "aspect-9/16 flex-none overflow-hidden bg-ink",
        backdrop && backdropClass[backdrop],
        className,
      )}
    >
      {url ? (
        <img src={url} alt={alt} className="block size-full" />
      ) : (
        <Skeleton className="size-full rounded-none" />
      )}
    </div>
  );
}

function TemplateThumb({
  template,
  svg,
  selected,
  onSelect,
}: {
  template: ShareTemplate;
  svg: string | undefined;
  selected: boolean;
  onSelect: () => void;
}) {
  const info = shareTemplateInfo[template];
  const url = useSvgUrl(svg);
  return (
    <Button
      aria-pressed={selected}
      className="group flex flex-col items-center gap-2 text-meta font-semibold text-muted-foreground aria-pressed:text-foreground"
      onClick={onSelect}
    >
      <CardFrame
        url={url}
        alt=""
        backdrop={info.transparent ? "photo" : undefined}
        className="w-16 rounded-md outline-2 outline-offset-2 outline-transparent group-aria-pressed:outline-foreground dark:group-aria-pressed:outline-volt"
      />
      {info.title}
    </Button>
  );
}

/** A round icon action with a short label underneath, matching the iPhone share sheet. */
function ShareAction({
  icon,
  label,
  ariaLabel,
  appearance = "outline",
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  ariaLabel?: string;
  appearance?: "primary" | "outline";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      aria-label={ariaLabel}
      disabled={disabled}
      className="group flex w-22 flex-col items-center gap-2 rounded-2xl py-1 text-center text-meta disabled:cursor-default disabled:opacity-45"
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className={cn(
          buttonVariants({ appearance, size: "icon" }),
          "size-14",
          appearance === "primary"
            ? "group-hover:bg-primary-hover"
            : "group-hover:bg-muted",
        )}
      >
        <Icon name={icon} size={22} />
      </span>
      <span
        className={
          appearance === "primary"
            ? "font-semibold text-foreground"
            : "font-medium text-secondary-foreground"
        }
      >
        {label}
      </span>
    </Button>
  );
}
