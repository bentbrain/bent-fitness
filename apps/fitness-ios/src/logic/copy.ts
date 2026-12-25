import { assistantHealthAccess } from "@bent/fitness-contracts/onboarding";
import type { EnrollOutcome, SyncStatus } from "../../modules/fitness-health";

export const fitnessHost = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

export const copy = {
  appName: "byo.fitness",
  signIn: {
    title: "Sync Apple Health to byo.fitness",
    body: "Choose what to sync between your account and Apple Health. Weigh-ins and runs can import in the background. You can also sync nutrition and strength workouts while signed in.",
    button: "Connect Apple Health",
    unconfigured: "Sign-in is not set up in this build.",
    tryLater: (seconds: number) => `byo.fitness asked to wait ${seconds} seconds. Try connecting again after that.`,
  },
  consent: {
    title: "Confirm what syncs",
    types:
      "Weigh-ins and runs from Apple Health: each weigh-in's time and weight, and each run's start and end time, duration and distance. Runs can include a summary of the details you share in Health, such as heart rate, splits, cadence and elevation. Route locations stay on this iPhone.",
    assistants: assistantHealthAccess,
    destination: (host: string) => `byo.fitness sends your selected imports to the account below at ${host}.`,
    promise: [
      "The first sync sends your history while the app is open.",
      "Selected weigh-ins and runs sync in the background whenever iOS wakes the app. iOS decides when that happens.",
      "Each time you open the app, it catches up.",
    ],
    disconnect:
      "Disconnect in Settings stops syncing, revokes this iPhone's key and clears what the app stored about your Health data. Entries already in byo.fitness stay there.",
    history: "History to send",
    confirm: "Confirm and continue",
    changed: "The connection changed while this screen was open. Check the account above, then confirm again.",
    decline: "Cancel and revoke",
  },
  health: {
    title: "Allow Health access",
    body: "iOS asks which data byo.fitness can read. Turn on Weight, Workouts and Walking + Running Distance to sync weigh-ins and runs. The other types, such as heart rate and running power, are optional and add run details once your byo.fitness account stores them.",
    allow: "Choose Health access",
    readable: "Readable history",
    none: "None readable",
    noneHint: "byo.fitness can't read any samples. Check Settings → Health → Data Access & Devices → byo.fitness.",
    start: "Start the first sync",
    allowedFrom: "Health shares history from",
    keepOpen: "Keep byo.fitness open until the first sync finishes.",
  },
  status: {
    title: "Sync",
    lastSync: "Last sync",
    never: "Not yet",
    syncNow: "Sync now",
    backfill: (through: string | null | undefined) =>
      through ? `Sending history: done through ${through}. Keep the app open.` : "Sending history. Keep the app open.",
    withoutDistance: (count: number) =>
      `${count} ${count === 1 ? "workout was" : "workouts were"} sent without a distance. Add the distance in byo.fitness if you need it.`,
    waiting: (count: number) => `${count} ${count === 1 ? "sample is" : "samples are"} waiting until they are due.`,
    unreadable: (count: number) => `${count} ${count === 1 ? "item" : "items"} could not be read and stopped waiting.`,
    distanceAccess: (count: number) =>
      `${count} ${count === 1 ? "workout is" : "workouts are"} waiting for distance access. Health shows no distance for ${count === 1 ? "this workout" : "these workouts"}, and byo.fitness can't tell whether none was recorded or distance isn't shared for ${count === 1 ? "its date" : "their dates"}. To share it, allow Walking + Running Distance with all history in Settings → Health → Data Access & Devices → byo.fitness. If no distance was recorded, send ${count === 1 ? "it" : "them"} without one, and byo.fitness records 0 km.`,
    waitingChanged: "The waiting workouts changed, so nothing was sent. Check the count and tap again.",
    sendWithoutDistance: (count: number) => `Send ${count} ${count === 1 ? "workout" : "workouts"} without distance`,
    manualRevocations: (count: number) =>
      `${count} earlier ${count === 1 ? "key" : "keys"} could not be revoked from this iPhone. Revoke ${count === 1 ? "it" : "them"} under Manage account → API keys in byo.fitness.`,
    dismissManualRevocations: "Dismiss",
    allowRunDetails: "Allow run details",
    runDetails:
      "Your byo.fitness account now stores run details. Share heart rate, steps, effort and more from Apple Health, so each run syncs with its details for the run breakdown on the website and in the app.",
  },
  settings: {
    title: "Settings",
    history: "History",
    resync: "Resync from earliest start",
    resyncHint: "Sends everything from your earliest chosen start again. byo.fitness skips what it already has.",
    disconnect: "Disconnect",
    version: (version: string, build: string) => `Version ${version} (${build})`,
  },
  locked: {
    title: "Unlock this iPhone",
    body: "byo.fitness keeps its connection locked until this iPhone is unlocked after a restart.",
  },
  reconnect: {
    title: "Connect again",
    body: "byo.fitness no longer accepts this iPhone's key. It may have been revoked under Manage account → API keys. Connect again to keep syncing.",
  },
};

const codeGuidance: Record<string, string> = {
  transport: "byo.fitness could not be reached. The app tries again on the next sync.",
  auth_unavailable: "Account services were unavailable. The app tries again on the next sync.",
  import_conflict: "An entry changed while saving. The app tries again on the next sync.",
  malformed_reply: "byo.fitness sent a reply the app could not read. The app tries again on the next sync.",
  unauthorized: "byo.fitness could not check this iPhone's key. The app tries again on the next sync.",
  health_query_failed: "Health could not be read. The app tries again on the next sync.",
  distance_unknown: "A run's distance could not be read yet. The app tries again on the next sync.",
  locked: "Health data is locked until you unlock this iPhone.",
  key_invalid: "byo.fitness no longer accepts this iPhone's key. Connect again.",
  not_invited: "Check your primary email and account access in byo.fitness.",
  reconnect: "This iPhone's key lacks access. Connect again.",
  timezone_changed: "The account timezone changed. The app regroups the history and tries again.",
  needs_correction: "byo.fitness could not read some samples. Choose Sync now to try again.",
  state_write_failed: "The app could not save its progress. It tries again on the next sync.",
};

/** Guidance for a last-error code. */
export function guidance(code: string | null | undefined): string | null {
  if (!code) return null;
  if (codeGuidance[code]) return codeGuidance[code];
  if (/^http_5\d\d$/.test(code)) return "byo.fitness had a problem. The app tries again on the next sync.";
  return `The last sync stopped (${code}). The app tries again on the next sync.`;
}

/** What to tell the user after an enrollment attempt that did not succeed. */
export function enrollMessage(outcome: EnrollOutcome): string {
  if (outcome.kind === "pendingRevocations")
    return `${outcome.count} earlier ${outcome.count === 1 ? "key" : "keys"} from this iPhone could not be revoked yet. Try again when online, or continue and revoke later under Manage account → API keys.`;
  if (outcome.kind === "superseded") return "That connection was replaced by a newer one. Connect again.";
  if (outcome.kind !== "failed") return "";
  switch (outcome.action) {
    case "deviceLimit":
      return "Up to 3 iPhones can sync. Revoke one under Manage account → API keys in byo.fitness, then connect again.";
    case "bug":
      return `The app sent a request byo.fitness could not read: ${outcome.message}`;
    case "reauthorize":
      return "The connection did not finish. Connect again.";
    case "retrySameToken":
      return "byo.fitness is busy. Try again in a moment.";
    case "refused":
      switch (outcome.code) {
        case "insufficient_scope":
          return "Sign out, then sign in again and approve iPhone sync access.";
        case "client_not_allowed":
          return "This build of the app is not allowed to connect. Install the current version.";
        case "not_invited":
          return "Verify your primary email in byo.fitness. If access is by invitation, check with the app owner.";
        case "enrollment_unavailable":
          return "byo.fitness is not accepting new iPhones right now. Try again later.";
        default:
          return outcome.message;
      }
  }
}

export type CountLine = { label: string; value: number };

const codeLabels: Record<string, string> = {
  new: "added",
  already_imported: "already synced",
  matched_existing: "matched an entry in byo.fitness",
  removed_in_fitness: "removed in byo.fitness",
  date_has_weighin: "date already had a weigh-in",
  duplicate_in_request: "duplicate in Health",
  future: "dated after today",
  out_of_range: "outside byo.fitness's limits",
};

/** Count lines for one type, from the codes in recent runs. */
export function countLines(counts: SyncStatus["counts"], type: "weight" | "run" | "walk"): CountLine[] {
  return Object.entries(codeLabels)
    .map(([code, label]) => ({ label, value: counts?.[`${type}.${code}`] ?? 0 }))
    .filter((line) => line.value > 0);
}
