import { requireNativeModule, requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import type { EventSubscription } from "expo";

type KeyState = "signedOut" | "consentPending" | "active" | "invalid" | "locked";

/** What the native sync service reports. Dates are milliseconds since 1970. */
export type HealthDirection = `${"read" | "write"}${"Weight" | "Run" | "Food" | "Strength"}` | "readWalk";
export type SyncStatus = {
  owner?: string;
  directions?: HealthDirection[];
  state: KeyState;
  healthAvailable: boolean;
  origin: string;
  pendingRevocations: number;
  retryPending: boolean;
  email?: string;
  accountTimezone?: string;
  cutoff?: number;
  earliestCutoff?: number;
  lastSyncAt?: number | null;
  lastError?: string | null;
  /** Totals over recent runs, keyed `weight.new`, `run.matched_existing` and so on. */
  counts?: Record<string, number>;
  /** The latest sync run, finished or stopped early: when it ended and its counts, keyed like `counts`. */
  lastRun?: { at: number; counts: Record<string, number> };
  runsWithoutDistance?: number;
  deferred?: number;
  unreadableRetired?: number;
  paused?: Partial<Record<"weight" | "run" | "walk", string>>;
  backfilling?: boolean;
  /** Whether the first sync has recorded its starting point. */
  backfillStarted?: boolean;
  backfillThrough?: string | null;
  /** The current enrollment. Consent, decline and the status screen's choices name the one they showed. */
  enrollmentId?: string;
  /** Consent is confirmed and the Health step has not started the first sync. */
  awaitingHealthStep?: boolean;
  /** Runs waiting because the app cannot tell whether it may read distance. */
  runsAwaitingDistanceAccess?: number;
  /**
   * The app hasn't asked for the Health types run details read, so the
   * status screen offers to allow them.
   */
  runDetailAccessNeeded?: boolean;
  /** The runs the status screen offers to send without a distance, by sample UUID. */
  distanceWaitingRuns?: string[];
  /** After `sendRunsWithoutDistance`: whether the runs shown were approved, or had changed. */
  approval?: "approved" | "changed";
  /**
   * Keys Fitness would not revoke from the iPhone and the notice has not been
   * dismissed for; revoke them in Fitness. Reported in every state but `locked`.
   */
  manualRevocations?: number;
  /** The notice's revision: dismissing it with this revision keeps keys recorded later. */
  manualRevocationsRevision?: number;
};

export type EnrollOutcome =
  | { kind: "consentPending"; email: string; accountTimezone: string }
  | { kind: "pendingRevocations"; count: number }
  | { kind: "superseded" }
  | { kind: "failed"; action: "retrySameToken"; code: string; retryAfter: number | null }
  | { kind: "failed"; action: "reauthorize"; code: string }
  | { kind: "failed"; action: "bug" | "deviceLimit"; message: string }
  | { kind: "failed"; action: "refused"; code: string; message: string };

export type ReadableHistory = {
  cutoff?: number;
  weight?: number | null;
  run?: number | null;
  /** The earliest date Health lets the app read, where the user shared limited history. */
  weightAllowedFrom?: number;
  runAllowedFrom?: number;
  error?: string;
};

type FitnessHealthNative = {
  healthDataAvailable(): boolean;
  getStatus(): Promise<SyncStatus>;
  /** Starts a sign-in's enrollment attempt; each of its requests passes it to `enroll`. */
  beginEnrollment(): Promise<number>;
  enroll(token: string, revokeLater: boolean, attempt: number): Promise<EnrollOutcome>;
  confirmConsent(cutoffMs: number, enrollmentId: string, choices: HealthDirection[]): Promise<void>;
  configureHealth(enrollmentId: string, choices: HealthDirection[]): Promise<void>;
  verifyExchange(enrollmentId: string): Promise<boolean>;
  healthChanges(input: string): Promise<string>;
  saveToHealth(input: string): Promise<string[]>;
  declineConsent(enrollmentId: string): Promise<number>;
  startFirstSync(): Promise<SyncStatus>;
  /** Sends exactly the runs the status screen showed, for the enrollment it showed. */
  sendRunsWithoutDistance(runs: string[], enrollmentId: string): Promise<SyncStatus>;
  requestHealthAccess(): Promise<void>;
  readableHistory(): Promise<ReadableHistory>;
  syncNow(): Promise<SyncStatus>;
  disconnect(): Promise<number>;
  retryRevocations(): Promise<number>;
  /** Dismisses the manual-revoke notice that showed `revision`; keys recorded later stay on it. */
  dismissManualRevocations(revision: number): Promise<void>;
  setCutoff(cutoffMs: number): Promise<void>;
  resyncFromEarliest(): Promise<void>;
  /** Excludes a directory of the app's own data from iCloud and computer backups. */
  excludeFromBackup(path: string): void;
  addListener(event: "onStatus", listener: (status: SyncStatus) => void): EventSubscription;
};

export const FitnessHealth = requireNativeModule<FitnessHealthNative>("FitnessHealth");

export type RunRouteMapProps = ViewProps & {
  /**
   * When the Apple Health workout started, in milliseconds since 1970. Not
   * `start`: React Native reads a prop with that name as a layout inset.
   */
  startedAt: number;
  /**
   * The run's moving seconds and metres, to tell apart workouts that
   * started together. `routeMetres` in `@bent/fitness-contracts/run-details`
   * picks the metres.
   */
  seconds?: number;
  metres?: number;
  dark: boolean;
  /**
   * `#rrggbb` colours: the pace ramp from slow to fast, the casing under the
   * route, the start and finish markers with the flag's colour, and the
   * scrubbed point with its ring.
   */
  routeColors: {
    slow: string;
    mid: string;
    fast: string;
    casing: string;
    marker: string;
    markerInk: string;
    scrub: string;
    scrubRing: string;
  };
  /** The paces at the ramp's ends, in seconds a kilometre, as the legend shows them. */
  paceRange: { fast: number; slow: number };
  /** Space to keep the route clear of on each side, in points, for the controls and the sheet over the map. */
  routeInsets?: { top: number; left: number; bottom: number; right: number };
  /**
   * How far along the run the charts' scrubber is, from 0 to 1, or -1 for
   * none. The view puts the point on the route itself.
   */
  scrubFraction?: number;
  /** Whether a route is drawn: false when no single workout matches or Health gives no route. */
  onRoute?: (event: NativeSyntheticEvent<{ shown: boolean }>) => void;
};

/**
 * A run's route, read from Apple Health and drawn on this iPhone, coloured
 * by pace. The view reads the route itself, so its coordinates never reach
 * JavaScript.
 */
export const RunRouteMap: ComponentType<RunRouteMapProps> = requireNativeView("FitnessHealthRunRoute");

/** A run's Apple Health workout, to read its route on this iPhone. */
export type ShareRouteQuery = {
  /** When the workout started, in milliseconds since 1970. */
  startedAt: number;
  seconds?: number;
  metres?: number;
};

/**
 * Where and how to draw a route for a share card, from `routeSlot` in
 * `@bent/fitness-contracts/share-card`, in card points, with `#rrggbb`
 * colours and the pace range for the pace ramp.
 */
export type ShareRouteSlot = {
  art: "nightMap" | "paceMap" | "sticker" | "inkLine";
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  scale: number;
  volt: string;
  ink: string;
  slow: string;
  mid: string;
  fast: string;
  paceFast: number;
  paceSlow: number;
};

type FitnessShareNative = {
  /** Whether Apple Health has a route for the run on this iPhone. */
  hasRoute(query: ShareRouteQuery): Promise<boolean>;
  /** The route drawn for a card, as a PNG file URL, or null without a route. Coordinates stay native. */
  renderRoute(query: ShareRouteQuery, slot: ShareRouteSlot): Promise<string | null>;
  /** Opens Instagram's story composer. Files are file URLs. */
  shareToInstagramStories(story: {
    background?: string;
    sticker?: string;
    video?: string;
    topColor?: string;
    bottomColor?: string;
  }): Promise<"opened" | "notInstalled" | "notConfigured">;
  /** Saves a file URL to Photos, asking for add-only access the first time. */
  saveToPhotos(file: string, video: boolean): Promise<void>;
};

export const FitnessShare = requireNativeModule<FitnessShareNative>("FitnessHealthShare");

export type RunFlyoverProps = ViewProps & {
  /** When the Apple Health workout started, in milliseconds since 1970. */
  startedAt: number;
  seconds?: number;
  metres?: number;
  /** Apple Maps' satellite imagery with labels, instead of the dark map. */
  satellite: boolean;
  /**
   * The route in 3D over a grid, turning slowly, with the height exaggerated, in place of
   * the map. Offer it for runs that pass `hasOrbit`.
   */
  orbit?: boolean;
  playing: boolean;
  /** 1 plays the run in about four seconds a kilometre. */
  speed: number;
  /** Colours for the line and markers; only `volt` and `ink` are read. */
  colors?: Pick<ShareRouteSlot, "volt" | "ink">;
  onRoute?: (event: NativeSyntheticEvent<{ shown: boolean }>) => void;
  /** How far along the run the camera is, from 0 to 1, about 15 times a second. */
  onProgress?: (event: NativeSyntheticEvent<{ fraction: number }>) => void;
  /** Playback reached the finish. */
  onEnd?: () => void;
};

/** The flyover's functions, called through its ref. */
export type RunFlyoverHandle = {
  seek(fraction: number): Promise<void>;
  /** Records the whole run as a 1080 by 1920 video with `overlay`, a PNG file URL, over each frame. */
  record(overlay: string | null, seconds: number): Promise<string>;
  cancelRecording(): Promise<void>;
};

/**
 * A run's route in 3D, read from Apple Health and drawn on this iPhone. The
 * camera follows the run over Apple Maps' realistic elevation and 3D
 * buildings where Apple has them. The coordinates never reach JavaScript.
 */
export const RunFlyover: ComponentType<RunFlyoverProps & { ref?: Ref<RunFlyoverHandle> }> =
  requireNativeView("FitnessHealthShare");
