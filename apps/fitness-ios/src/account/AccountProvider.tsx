import Constants from "expo-constants";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { AppState } from "react-native";
import { localDate } from "@bent/fitness-contracts/domain";
import type { Entity, Settings } from "@bent/fitness-contracts/domain";
import { FitnessHealth } from "../../modules/fitness-health";
import type { SyncStatus } from "../../modules/fitness-health";
import { clerkOAuth, keychainStore, oauthSettings } from "../auth";
import { ApiError, createApi } from "../data/api";
import type { Api } from "../data/api";
import { drafts, signOutRecord, sqliteStorage } from "../data/storage";
import { RejectedChange, SyncEngine } from "../data/sync-engine";
import { connectFinish } from "../data/finish";
import { clearWatch, connectWatch, setWatchVoiceScope } from "../data/watch-connection";
import { widget } from "../data/widget";
import { connectHealthAccount } from "../data/health-exchange";
import { HealthSyncWatch } from "../logic/health-sync";
import { pruneRestOverrides, unsavedDrafts } from "../screens/week/workout/inputs";
import type { SyncState } from "../data/sync-engine";
import { clearExports } from "../screens/settings/share";
import { Session } from "./session";
import type { OAuthClient } from "./session";
import { onSignInEnd, sameSignInOf } from "./sign-in-end";

export const fitnessOrigin = String(Constants.expoConfig?.extra?.fitnessOrigin ?? "https://fitness.bent.build").replace(
  /\/$/,
  "",
);
const settings = oauthSettings();
const unconfigured: OAuthClient = {
  authorize: () => Promise.reject(new Error("Sign-in is not set up in this build.")),
  refresh: () => Promise.reject(new Error("Sign-in is not set up in this build.")),
  // Nothing reached Clerk, so a token kept to revoke stays for a build that can.
  revoke: () => Promise.reject(new Error("Sign-in is not set up in this build.")),
};

/** The one session for this app process. */
export const session = new Session(
  settings ? clerkOAuth(settings) : unconfigured,
  keychainStore,
  Date.now,
  signOutRecord,
);
export const api = createApi(fitnessOrigin, session);
// Export files are deleted as soon as a sign-in ends, including when
// Fitness ends it, even while a share sheet still shows one.
onSignInEnd(session, clearExports);

/** Whether `owner` is still signed in under the sign-in current when this is called. */
export function sameSignIn(owner: string) {
  return sameSignInOf(session, owner);
}

// The moment the session closes, by signing out, at launch while signed out
// or because Fitness ended the sign-in, the widget drops the account's
// snapshots still waiting and shows the signed-out snapshot.
session.subscribe(() => {
  const { status } = session.getState();
  if (status === "signingOut" || status === "signOutUnfinished" || status === "signedOut") {
    setWatchVoiceScope(null);
    clearWatch();
    void widget.signOut(session.generation());
  } else if (status === "signedIn") {
    setWatchVoiceScope(session.watchVoiceScope());
  }
});
export const signInConfigured = settings !== null;

export function useSession() {
  return useSyncExternalStore(session.subscribe, session.getState);
}

/** The account's records and how to change them, as the screens use them. */
export type Sync = SyncState & {
  put: (data: Entity | null, id?: string, expectedRevision?: number) => boolean;
  latest: SyncEngine["latest"];
  getRecords: () => SyncState["records"];
  getCloudSettings: () => SyncState["cloudSettings"];
  retry: () => Promise<boolean>;
  refresh: () => Promise<boolean>;
  useCloud: () => Promise<void>;
  /** Removes the change Fitness refused, so the rest of the queue can save. */
  discardRejected: () => Promise<void>;
  /** The queued changes and typed values on this iPhone, as JSON. */
  draftExport: () => string;
  /** Unsaved changes on this iPhone: queued changes plus typed values. */
  unsaved: () => number;
  /** Stops syncing before the account's data on this iPhone is deleted. */
  stop: () => void;
};

type Account = {
  owner: string;
  sync: Sync;
  /** Settings, present once onboarding has saved them. */
  settings: Settings | undefined;
  /** Today in the account's timezone. */
  today: string;
  /** The day the Week, Food and Body screens show. */
  date: string;
  setDate: (date: string) => void;
  /** True while an editor holds typed values that are not saved yet. */
  inputPending: boolean;
  setInputPending: (pending: boolean) => void;
  api: Api;
};

const AccountContext = createContext<Account | null>(null);

/** The signed-in account. Screens inside the signed-in app use this. */
export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error("Open this screen from your signed-in account.");
  return account;
}

/** The records contract the open account stores, or 0 while no account is open. */
export function useStoredContract() {
  return useContext(AccountContext)?.sync.storedContract ?? 0;
}

/** The account once onboarding has saved settings. */
export function useConfiguredAccount() {
  const account = useAccount();
  if (!account.settings) throw new Error("Finish setting up your plan first.");
  return { ...account, settings: account.settings };
}

function deviceTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Loads the account for `owner` and keeps it in sync while the app runs. */
export function AccountProvider({ owner, children }: { owner: string; children: ReactNode }) {
  const engine = useMemo(() => {
    // The engine's requests belong to the sign-in that opened this account;
    // a change still queued after signing out is never sent under another.
    const generation = session.generation();
    return new SyncEngine({
      owner,
      storage: sqliteStorage,
      transport: {
        load: () => api.loadRecords(generation),
        // A change Fitness refuses as invalid would be refused again, so it
        // is held for the person to discard rather than sent forever.
        save: (request) =>
          api.saveRecord(request, generation).catch((error: unknown) => {
            if (error instanceof ApiError && [400, 413, 422].includes(error.status))
              throw new RejectedChange(error.message);
            throw error;
          }),
      },
    });
  }, [owner]);
  const state = useSyncExternalStore(engine.subscribe, engine.getState);

  useEffect(() => {
    if (!state.ready || !state.loaded || state.pending > 0) return;
    try {
      pruneRestOverrides(Object.keys(drafts.all(owner)), state.records, (key) => drafts.remove(owner, key));
    } catch {
      // Ignore unavailable device storage.
    }
  }, [state.ready, state.loaded, state.pending, state.records, owner]);

  // Runs and weigh-ins an Apple Health sync sends show once its run ends,
  // including a run that stops early on a retryable failure and one that
  // runs in the background while the app is open. This runs before the
  // effect that starts the account's first load, which holds every run that
  // ended before then.
  useEffect(() => {
    const watch = new HealthSyncWatch(Date.now());
    let open = true;
    const check = (status: SyncStatus) => {
      if (open && watch.reports(status)) void engine.refresh();
    };
    const subscription = FitnessHealth.addListener("onStatus", check);
    FitnessHealth.getStatus().then(check, () => undefined);
    return () => {
      open = false;
      subscription.remove();
    };
  }, [engine]);

  useEffect(() => {
    const generation = session.generation();
    const disconnectHealth = connectHealthAccount(engine, api, owner, generation, sameSignIn(owner));
    const signedIn = () => {
      const state = session.getState();
      return state.status === "signedIn" && state.owner === owner && session.generation() === generation;
    };
    // Before the Watch, whose snapshot says when the last set was marked.
    const disconnectFinish = connectFinish(engine, owner, signedIn);
    const disconnectWatch = connectWatch(engine, owner, signedIn, session.watchVoiceScope());
    void engine.start();
    let lastForegroundRefresh = Date.now();
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        const nowMs = Date.now();
        if (nowMs - lastForegroundRefresh >= 5_000) {
          lastForegroundRefresh = nowMs;
          void engine.refresh();
        }
      }
    });
    // Queued changes are sent again every 30 seconds until Fitness takes them.
    const timer = setInterval(() => {
      const current = engine.getState();
      if (current.pending && !current.saving && !current.conflict && !current.rejected) void engine.flush();
    }, 30_000);
    return () => {
      appState.remove();
      disconnectHealth();
      disconnectFinish();
      disconnectWatch();
      clearInterval(timer);
    };
  }, [engine, owner]);

  const timezone = state.settings?.timezone ?? deviceTimezone();
  const [today, setToday] = useState(() => localDate(timezone));
  useEffect(() => {
    const syncToday = () => {
      const current = localDate(timezone);
      setToday((prev) => (prev === current ? prev : current));
    };
    syncToday();
    const timer = setInterval(syncToday, 30_000);
    return () => clearInterval(timer);
  }, [timezone]);
  const [selected, setSelected] = useState<string | null>(null);
  const [inputPending, setInputPending] = useState(false);
  const date = selected ?? today;

  const sync: Sync = useMemo(
    () => ({
      ...state,
      put: (data, id, expectedRevision) => engine.put(data, id, expectedRevision),
      latest: (id) => engine.latest(id),
      getRecords: () => engine.getState().records,
      getCloudSettings: () => engine.getState().cloudSettings,
      retry: () => engine.retry(),
      refresh: () => engine.refresh(),
      useCloud: () => engine.useCloud(),
      discardRejected: () => engine.discardRejected(),
      draftExport: () => engine.draftExport(unsavedDrafts(drafts.all(owner))),
      unsaved: () => engine.getState().pending + Object.keys(unsavedDrafts(drafts.all(owner))).length,
      stop: () => engine.stop(),
    }),
    [engine, state, owner],
  );

  const value = useMemo<Account>(
    () => ({
      owner,
      sync,
      settings: state.settings,
      today,
      date,
      setDate: (next) => setSelected(next === today ? null : next),
      inputPending,
      setInputPending,
      api,
    }),
    [owner, sync, state.settings, today, date, inputPending],
  );
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
