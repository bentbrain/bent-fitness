import {
  displayLoad,
  formatShortDate,
  loadTypeOf,
  loadWording,
} from "./domain";
import type { Settings, Workout } from "./domain";
import type { RunDetails, RunDetailsSummary } from "./run-details";
import { formatRunClock, runPace } from "./running";
import { formatDuration } from "./timing";

/**
 * Share cards for a logged run or workout, shared by the website and the
 * iPhone app: the templates, the details a card can show, what each card
 * says, and the words around them. `share-card.ts` draws the cards.
 *
 * Templates that draw the route need the run's GPS route, which stays on
 * the iPhone. The website offers the others.
 */

export const runShareTemplates = [
  "nightMap",
  "mapCard",
  "routeSticker",
  "bigNumbers",
  "splits",
  "volt",
] as const;
export const workoutShareTemplates = [
  "sessionCard",
  "liftSticker",
  "voltTotal",
] as const;
export type RunShareTemplate = (typeof runShareTemplates)[number];
export type WorkoutShareTemplate = (typeof workoutShareTemplates)[number];
export type ShareTemplate = RunShareTemplate | WorkoutShareTemplate;

export type ShareTemplateInfo = {
  title: string;
  /** Transparent cards export with a clear background, to place over a photo. */
  transparent: boolean;
  /**
   * How the card uses the route: `required` cards need it, `optional`
   * cards draw it when it's there, `none` cards never do.
   */
  route: "required" | "optional" | "none";
  /** The most figures the card has room for. */
  figures: number;
  /** The order the card shows its figures in, when it differs from the content's. */
  order?: readonly ShareField[];
};

export const shareTemplateInfo: Record<ShareTemplate, ShareTemplateInfo> = {
  nightMap: {
    title: "Night map",
    transparent: false,
    route: "required",
    figures: 6,
  },
  mapCard: {
    title: "Map card",
    transparent: true,
    route: "required",
    figures: 6,
  },
  routeSticker: {
    title: "Route sticker",
    transparent: true,
    route: "required",
    figures: 6,
  },
  bigNumbers: {
    title: "Big numbers",
    transparent: true,
    route: "none",
    figures: 4,
  },
  splits: { title: "Splits", transparent: true, route: "none", figures: 6 },
  volt: { title: "Volt", transparent: false, route: "optional", figures: 6 },
  sessionCard: {
    title: "Session card",
    transparent: false,
    route: "none",
    figures: 4,
    order: ["time", "volume", "sets", "reps"],
  },
  liftSticker: {
    title: "Lift sticker",
    transparent: true,
    route: "none",
    figures: 3,
    order: ["time", "volume", "sets", "reps"],
  },
  voltTotal: {
    title: "Volt total",
    transparent: false,
    route: "none",
    figures: 4,
    order: ["volume", "time", "sets", "reps"],
  },
};

/** How many exercises Lift sticker lists. */
export const liftStickerRows = 4;

/** The run templates a person can pick, with or without the route on hand. */
export function runTemplatesFor(hasRoute: boolean): RunShareTemplate[] {
  return runShareTemplates.filter(
    (template) => hasRoute || shareTemplateInfo[template].route !== "required",
  );
}

export const runShareFields = [
  "map",
  "distance",
  "pace",
  "time",
  "heartRate",
  "climb",
  "energy",
  "splits",
  "name",
  "date",
] as const;
export const workoutShareFields = [
  "time",
  "volume",
  "sets",
  "reps",
  "exercises",
  "weights",
  "name",
  "date",
] as const;
export type RunShareField = (typeof runShareFields)[number];
export type WorkoutShareField = (typeof workoutShareFields)[number];
export type ShareField = RunShareField | WorkoutShareField;
export type ShareFields = Partial<Record<ShareField, boolean>>;

export const shareFieldLabels: Record<ShareField, string> = {
  map: "Route map",
  distance: "Distance",
  pace: "Pace",
  time: "Time",
  heartRate: "Heart rate",
  climb: "Climb",
  energy: "Energy",
  splits: "Splits",
  name: "Name",
  date: "Date",
  volume: "Volume",
  sets: "Sets",
  reps: "Reps",
  exercises: "Exercises",
  weights: "Weights",
};

export const defaultRunShareFields: Record<RunShareField, boolean> = {
  map: true,
  distance: true,
  pace: true,
  time: true,
  heartRate: true,
  climb: false,
  energy: false,
  splits: false,
  name: true,
  date: true,
};
export const defaultWorkoutShareFields: Record<WorkoutShareField, boolean> = {
  time: true,
  volume: true,
  sets: true,
  reps: false,
  exercises: true,
  weights: true,
  name: true,
  date: true,
};

/** One figure on a card, such as `{ label: "Pace", value: "5:01", unit: "/km" }`. */
export type ShareStat = {
  field: ShareField;
  label: string;
  value: string;
  unit: string;
};

export type RunShareContent = {
  kind: "run";
  name: string;
  date: string;
  /** Figures in the order cards show them; only those the run has. */
  stats: ShareStat[];
  /** Seconds each whole kilometre took, in order. Empty without details. */
  splits: number[];
  /** Whether the GPS route is on hand to draw. */
  hasRoute: boolean;
};

export type ShareExercise = {
  name: string;
  /** Completed sets. */
  sets: number;
  /** Sets and reps or seconds, such as `4 × 8` or `3 × 45 s`. */
  scheme: string;
  /** The heaviest completed set's weight, such as `70 kg` or `+10 kg`; empty without one. */
  load: string;
  /** Reps times weight over the completed sets, in the account's units. */
  volume: number;
};

export type WorkoutShareContent = {
  kind: "workout";
  name: string;
  date: string;
  stats: ShareStat[];
  /** Exercises with at least one completed set. */
  exercises: ShareExercise[];
};

export type ShareContent = RunShareContent | WorkoutShareContent;

/** Labels on the cards themselves, short enough for a narrow column. */
const shareStatLabels: Record<ShareField, string> = {
  map: "Route",
  distance: "Distance",
  pace: "Pace",
  time: "Time",
  heartRate: "Avg HR",
  climb: "Climb",
  energy: "Energy",
  splits: "Splits",
  name: "Name",
  date: "Date",
  volume: "Volume",
  sets: "Sets",
  reps: "Reps",
  exercises: "Exercises",
  weights: "Weights",
};

/** A whole number with thousands separators, such as `6,420`. */
export function groupedNumber(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** What a run's cards say. */
export function runShareContent({
  name,
  run,
  details,
  hasRoute = false,
}: {
  name: string;
  run: {
    date: string;
    minutes: number;
    distanceKm: number;
    /** The details summary the run record carries, used while the full details aren't on hand. */
    details?: RunDetailsSummary;
  };
  details?: RunDetails | null;
  hasRoute?: boolean;
}): RunShareContent {
  const summary = run.details;
  const seconds =
    details?.movingSeconds ?? summary?.movingSeconds ?? run.minutes * 60;
  const stats: ShareStat[] = [];
  const add = (field: RunShareField, value: string, unit = "") =>
    stats.push({ field, label: shareStatLabels[field], value, unit });
  if (run.distanceKm > 0)
    add("distance", (Math.round(run.distanceKm * 100) / 100).toFixed(2), "km");
  if (run.distanceKm > 0 && seconds > 0)
    add("pace", runPace(Math.round(seconds / run.distanceKm)), "/km");
  if (seconds > 0) add("time", formatRunClock(seconds));
  const heartRate = details
    ? details.heartRate?.average
    : summary?.averageHeartRate;
  if (heartRate !== undefined) add("heartRate", String(heartRate), "bpm");
  const climb = details ? details.ascentMetres : summary?.ascentMetres;
  if (climb !== undefined) add("climb", String(Math.round(climb)), "m");
  if (details?.energyKcal !== undefined)
    add("energy", groupedNumber(details.energyKcal), "kcal");
  const splits = (details?.splits ?? [])
    .filter((split) => split.metres >= 999)
    .map((split) => Math.round(split.seconds));
  return {
    kind: "run",
    name,
    date: formatShortDate(run.date),
    stats,
    splits: splits.length >= 2 ? splits : [],
    hasRoute,
  };
}

/** What a finished workout's cards say. */
export function workoutShareContent(
  workout: Pick<
    Workout,
    "date" | "name" | "startedAt" | "finishedAt" | "exercises"
  >,
  units: Settings["units"],
): WorkoutShareContent {
  const exercises: ShareExercise[] = [];
  let sets = 0;
  let reps = 0;
  for (const { prescription, sets: entries } of workout.exercises) {
    const done = entries.filter((set) => set.done);
    if (done.length === 0) continue;
    sets += done.length;
    const timed = prescription.mode === "seconds";
    if (!timed)
      reps += done.reduce(
        (total, set) => total + set.value + (set.right ?? 0),
        0,
      );
    const span = (counts: number[]) => {
      const low = Math.min(...counts);
      const high = Math.max(...counts);
      return low === high ? `${low}` : `${low}–${high}`;
    };
    // Exercises done on each side count the left and right separately, as History shows them.
    const range = prescription.side
      ? `${span(done.map((set) => set.value))} L / ${span(done.map((set) => set.right ?? 0))} R`
      : span(done.map((set) => set.value));
    const weighed = loadWording(prescription, units).weighed;
    const heaviest = Math.max(...done.map((set) => set.loadKg));
    const added = loadTypeOf(prescription) === "bodyweight";
    const load =
      weighed && heaviest > 0
        ? `${added ? "+" : ""}${displayLoad(heaviest, units)} ${units}`
        : "";
    const volume = weighed
      ? done.reduce(
          (total, set) =>
            total +
            (set.value + (set.right ?? 0)) * displayLoad(set.loadKg, units),
          0,
        )
      : 0;
    exercises.push({
      name: prescription.name,
      sets: done.length,
      scheme: `${done.length} × ${range}${timed ? " s" : ""}`,
      load,
      volume,
    });
  }
  const stats: ShareStat[] = [];
  const add = (field: WorkoutShareField, value: string, unit = "") =>
    stats.push({ field, label: shareStatLabels[field], value, unit });
  if (workout.finishedAt) {
    const seconds =
      (Date.parse(workout.finishedAt) - Date.parse(workout.startedAt)) / 1000;
    if (seconds > 0) add("time", formatDuration(seconds));
  }
  const volume = exercises.reduce(
    (total, exercise) => total + exercise.volume,
    0,
  );
  if (volume > 0) add("volume", groupedNumber(volume), units);
  if (sets > 0) add("sets", String(sets));
  if (reps > 0) add("reps", String(reps));
  return {
    kind: "workout",
    name: workout.name,
    date: formatShortDate(workout.date),
    stats,
    exercises,
  };
}

/** The fields a person can switch for this content and template; fields with nothing to show stay out. */
export function shareFieldsFor(
  content: ShareContent,
  template: ShareTemplate,
): ShareField[] {
  const has = new Set<ShareField>(content.stats.map((stat) => stat.field));
  if (content.kind === "run") {
    return runShareFields.filter((field) => {
      if (field === "map")
        return (
          content.hasRoute && shareTemplateInfo[template].route === "optional"
        );
      if (field === "splits")
        return content.splits.length > 0 && template !== "splits";
      if (field === "name" || field === "date") return true;
      return has.has(field);
    });
  }
  return workoutShareFields.filter((field) => {
    if (field === "exercises") return content.exercises.length > 0;
    if (field === "weights") {
      if (template === "voltTotal") return false;
      // Lift sticker draws its first few exercises, so one of those needs a weight.
      const drawn =
        template === "liftSticker"
          ? content.exercises.slice(0, liftStickerRows)
          : content.exercises;
      return drawn.some((exercise) => exercise.load !== "");
    }
    if (field === "name" || field === "date") return true;
    return has.has(field);
  });
}

/** The figures a card shows, in order, from the switched-on fields. */
export function shownStats(
  content: ShareContent,
  fields: ShareFields,
  order?: readonly ShareField[],
) {
  const stats = content.stats.filter((stat) => fields[stat.field] !== false);
  if (!order) return stats;
  return order.flatMap((field) => stats.filter((stat) => stat.field === field));
}

/** The figures `template` draws, in its order, up to the number it has room for. */
export function templateStats(
  content: ShareContent,
  template: ShareTemplate,
  fields: ShareFields,
) {
  const info = shareTemplateInfo[template];
  return shownStats(content, fields, info.order).slice(0, info.figures);
}

/**
 * Whether `field` can be switched now. Weights belong to the exercise list,
 * so they can't be switched while Exercises is off; their setting stays for
 * when Exercises is back on.
 */
export function shareFieldAvailable(fields: ShareFields, field: ShareField) {
  return field !== "weights" || fields.exercises !== false;
}

/** Whether the card shows `field`: a figure counts only when the card has room for it. */
export function shareFieldOn(
  content: ShareContent,
  template: ShareTemplate,
  fields: ShareFields,
  field: ShareField,
) {
  if (!shareFieldAvailable(fields, field)) return false;
  if (!content.stats.some((stat) => stat.field === field))
    return fields[field] !== false;
  return templateStats(content, template, fields).some(
    (stat) => stat.field === field,
  );
}

/**
 * The fields after switching `field`. Switching on a figure when the card is
 * full switches off the last figure it shows, so every figure that's on
 * appears on the card. A field that can't be switched now stays as it is.
 */
export function toggleShareField(
  content: ShareContent,
  template: ShareTemplate,
  fields: ShareFields,
  field: ShareField,
): ShareFields {
  if (!shareFieldAvailable(fields, field)) return fields;
  const on = shareFieldOn(content, template, fields, field);
  if (!content.stats.some((stat) => stat.field === field))
    return { ...fields, [field]: !on };
  const shown = templateStats(content, template, fields).map(
    (stat) => stat.field,
  );
  const kept = on
    ? shown.filter((name) => name !== field)
    : [...shown.slice(0, shareTemplateInfo[template].figures - 1), field];
  const next = { ...fields };
  for (const stat of content.stats)
    next[stat.field] = kept.includes(stat.field);
  return next;
}

/** A file name for an exported card, such as `bent-fitness-run-2026-12-09.png`. */
export function shareFileName(
  kind: ShareContent["kind"],
  date: string,
  extension = "png",
) {
  return `bent-fitness-${kind}-${date}.${extension}`;
}

/** Orbit is offered for runs with at least this many metres between their lowest and highest points. */
export const orbitReliefMetres = 30;

/** Metres between the run's lowest and highest points, from its elevation series. */
export function runRelief(
  details: Pick<RunDetails, "series"> | null | undefined,
) {
  return (details?.series ?? []).reduce(
    (most, point) => Math.max(most, point.el ?? 0),
    0,
  );
}

/** Whether the run climbs enough for Orbit to show its shape. */
export function hasOrbit(
  details: Pick<RunDetails, "series"> | null | undefined,
) {
  return runRelief(details) >= orbitReliefMetres;
}

/** Words the share screens use on both apps. */
export const shareCopy = {
  share: "Share",
  shareRun: "Share run",
  shareWorkout: "Share workout",
  show: "Show",
  templates: "Cards",
  stories: "Stories",
  instagramStories: "Instagram Stories",
  copy: "Copy",
  copyImage: "Copy image",
  copySticker: "Copy sticker",
  save: "Save",
  saveImage: "Save image",
  saveVideo: "Save video",
  copied: "Copied. Paste it into your story.",
  saved: "Saved to Photos.",
  downloaded: "Image saved.",
  previewOnPhoto: "Photo",
  previewClear: "Clear",
  previewBackground: "Preview background",
  routeOnIphone: "Route cards and Flyover use the route on your iPhone.",
  failed: "The image couldn't be made. Try again.",
  tryAgain: "Try again",
  routeFailed: "The route couldn't be drawn.",
  instagramMissing: "Instagram isn't installed. Use Share or Save instead.",
  flyover: "Flyover",
  flyoverMap: "Map",
  flyoverSatellite: "Satellite",
  flyoverOrbit: "Orbit",
  flyoverView: "View",
  flyoverRecord: "Record",
  flyoverRecording: "Recording",
  flyoverSaved: "Video saved to Photos.",
  flyoverPosition: "Position",
  flyoverStop: "Stops recording",
  flyoverNoRoute: "This run has no route in Apple Health to fly over.",
  play: "Play",
  pause: "Pause",
  speed: "Speed",
  close: "Close",
  moreExercises: (count: number) =>
    `+${count} more exercise${count === 1 ? "" : "s"}`,
  cardLabel: (title: string, kind: ShareContent["kind"]) =>
    `${title} card for this ${kind}`,
};
