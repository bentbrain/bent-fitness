import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Await,
  Outlet,
  useLoaderData,
  useLocation,
  useNavigate,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AccountContext, useAccount } from "./account-context";
import {
  sessionCheckFailed,
  useSessionCheck,
  useSignedInSession,
} from "./session-check";
import { pendingDeletionOwner } from "../server/account-functions";
import { accountDeletingMessage } from "../account-deleting";
import { UserButton, useAuth, useClerk } from "@clerk/tanstack-react-start";
import { Button } from "@bent/ui/sdk/button";
import { AgentBridge } from "./agent";
import { ConfirmDialog } from "./confirm";
import { appContract } from "@bent/fitness-contracts";
import {
  localDate,
  planChosen,
  settingsId,
} from "@bent/fitness-contracts/domain";
import { load, save, streamedCurrent } from "../server/functions";
import { confirmOwner } from "../server/account-check";
import {
  accountLocked,
  checkBeforeSending,
  checkSignInWith,
  linkSignals,
  sendAfterSignInCheck,
  subscribeAccountLock,
  watchAccount,
} from "../account-guard";
import { AccountStream, type OpeningRecords } from "../streamed-account";
import { AccountLocked } from "./account-locked";
import { releaseForAccount } from "../account-release";
import { useSync } from "../sync";
import type { Sync, Transport } from "../sync";
import { download } from "./fields";
import { Nutrition } from "./nutrition";
import { Bodyweight } from "./bodyweight";
import { SettingsEditor } from "./settings";
import { AccountHandoffMismatch } from "./account-handoff";
import { Onboarding } from "./onboarding";
import { Welcome } from "./landing";
import { History } from "./history";
import { CommandBar } from "./command-bar";
import { AccountFrame as DashboardFrame } from "./account-frame";
import { RouteSkeleton } from "./skeletons";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { Alert, AlertDescription } from "./ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
/**
 * Opens the deletion page when `owner`'s deletion is under way. Fitness
 * names the account whose deletion it is, and the page opens only for
 * `owner`, while this view still shows it.
 */
function useOpenOwnDeletion(owner: string | null) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!owner) return;
    let active = true;
    pendingDeletionOwner({ data: { owner } }).then(
      (pending) => {
        if (active && pending === owner)
          void navigate({ to: "/delete-account" });
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [owner, navigate]);
}
/**
 * Pages the iPhone app opens on the website, with `owner` naming its
 * account. Signing in returns to the page, and another account signed in
 * is asked to switch.
 */
const handoffPaths = ["/setup-assistant", "/proposal"];
export function AuthenticatedApp() {
  const { userId, isLoaded } = useAuth();
  const locked = useSyncExternalStore(
    subscribeAccountLock,
    accountLocked,
    () => false,
  );
  const check = useSessionCheck();
  const session = useSignedInSession();
  // A request the server refuses because nobody is signed in asks Clerk to
  // fetch this tab's sign-in again. A session that has ended is gone from
  // it, so the page signs out and shows the landing page.
  const clerk = useClerk();
  useEffect(() => checkSignInWith(async () => clerk.client?.reload()), [clerk]);
  // The records the server streamed with the page wait here for Clerk to
  // report a session. Its first report settles them: a view it opens for
  // their session uses them, and the page drops them either way.
  const streamed = useLoaderData({ from: "/_app" });
  const [stream] = useState(() => new AccountStream(streamed));
  useEffect(() => {
    if (session !== null) stream.discard();
  }, [session, stream]);
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, "");
  const handoff = handoffPaths.find((page) => page === path);
  const assistantAccount = handoff
    ? new URLSearchParams(location.searchStr).get("owner")
    : null;
  const returnPath = assistantAccount
    ? `${handoff}?` + new URLSearchParams({ owner: assistantAccount })
    : (handoff ?? "/");
  // An account whose deletion is under way opens the deletion page, once
  // Clerk has confirmed in the browser which account is signed in.
  useOpenOwnDeletion(userId && check === "confirmed" ? userId : null);
  if (locked) return <AccountLocked />;
  // The server renders the frame and the page's skeleton, and streams the
  // account's records after them. The account shows once Clerk has
  // confirmed the session in the browser. The frame shows while Clerk
  // changes accounts too.
  if (!isLoaded || (userId && check !== "confirmed"))
    return check === "failed" ? (
      <AccountFrame
        navigation
        status={{ state: "error", text: "Needs attention" }}
      >
        <Alert variant="missed" role="alert">
          <AlertDescription>
            <p>{sessionCheckFailed}</p>
          </AlertDescription>
        </Alert>
      </AccountFrame>
    ) : (
      <AccountFrame navigation status={opening}>
        <RouteSkeleton />
      </AccountFrame>
    );
  if (userId && assistantAccount && userId !== assistantAccount)
    return <AccountHandoffMismatch returnPath={returnPath} />;
  return userId ? (
    <OpenAccount
      key={userId}
      owner={userId}
      session={session}
      stream={stream}
    />
  ) : (
    <Welcome afterSignIn={returnPath} />
  );
}
function browserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
const opening = { state: "busy", text: "Loading…" };
/** What the header says about saving. */
function saveState(sync: Sync, inputPending: boolean) {
  if (!sync.online)
    return { state: "offline", text: "Offline · pending on device" };
  if (sync.saving) return { state: "busy", text: "Saving…" };
  if (sync.error) return { state: "error", text: "Needs attention" };
  if (inputPending) return { state: "busy", text: "Unsaved input on device" };
  if (sync.pending) return { state: "busy", text: `${sync.pending} pending` };
  return sync.ready ? { state: "saved", text: "Saved" } : opening;
}
function AccountFrame(
  props: Omit<React.ComponentProps<typeof DashboardFrame>, "profile">,
) {
  return (
    <DashboardFrame
      {...props}
      profile={
        <UserButton userProfileMode="navigation" userProfileUrl="/account" />
      }
    />
  );
}
/**
 * Opens `owner`'s view. When Clerk reports the session the server streamed
 * the page's records for, the view opens with them once they arrive, and
 * the page shows its skeleton until then. Otherwise the view reads the
 * account itself.
 */
function OpenAccount({
  owner,
  session,
  stream,
}: {
  owner: string;
  session: string | null;
  stream: AccountStream;
}) {
  // Settled when the view opens, so the view stays the same one whatever
  // Clerk reports later.
  const [streamed] = useState(() => stream.claim(owner, session));
  // A new session while the records are still on their way stops the wait
  // for good: the view opens and reads the account itself.
  const [stopWaiting] = useState(() => Promise.resolve(null));
  const stopped = useRef(false);
  if (streamed && !streamed.hasArrived && !streamed.readFor(session, owner))
    stopped.current = true;
  const waitFor = stopped.current ? stopWaiting : streamed?.arrived;
  return streamed && !streamed.ready ? (
    <Suspense
      fallback={
        <AccountFrame navigation status={opening}>
          <RouteSkeleton />
        </AccountFrame>
      }
    >
      <Await promise={waitFor ?? stopWaiting}>
        {() => <Account owner={owner} streamed={streamed} />}
      </Await>
    </Suspense>
  ) : (
    <Account owner={owner} streamed={streamed} />
  );
}
/** A version of the conflicting record, as JSON. */
const conflictCodeClass =
  "my-3 max-h-60 overflow-auto rounded-sm bg-muted p-2.5 text-xs/[1.4] font-medium";
/** How long the check that streamed records are current may take. */
const streamCheckMs = 5_000;
/**
 * The signed-in app. The frame shows the page's skeleton until the
 * account's records have loaded, from the page's stream or from the
 * browser's own read.
 */
function Account({
  owner,
  streamed,
}: {
  owner: string;
  streamed: OpeningRecords | null;
}) {
  // Requests from this view name its account, and answers for another lock
  // the page: see account-guard. A tab coming back into view checks too.
  useLayoutEffect(() => watchAccount(owner, confirmOwner, document), [owner]);
  const clerk = useClerk();
  const loadCloud = useServerFn(load);
  const checkStreamed = useServerFn(streamedCurrent);
  const saveCloud = useServerFn(save);
  // Requests carry the page's records contract. Saves also carry the owner
  // they were queued for, in case the sign-in changes before sending.
  const transport = useMemo<Transport>(
    () => ({
      load: async (signal) => {
        /**
         * Whether the streamed records are still current. The check gets
         * part of the load's time, so a load can still follow it.
         */
        const streamedStillCurrent = async (
          version: string,
          signal: AbortSignal,
        ) => {
          const deadline = new AbortController();
          const timer = setTimeout(() => deadline.abort(), streamCheckMs);
          const linked = linkSignals(signal, deadline.signal);
          try {
            return await checkStreamed({
              data: { version, contract: appContract },
              signal: linked.signal,
            });
          } catch {
            return false;
          } finally {
            clearTimeout(timer);
            linked.release();
          }
        };
        // The view's first load uses the records the server streamed, while
        // Clerk still reports the session they were read for, Fitness
        // confirms they are still the signed-in account's records as they
        // are now, and the page still shows this account. Another window can
        // sign in as another account before Clerk here hears of it, and an
        // answer for another account locks the page. Records that changed
        // since the server read them leave the view to a load.
        const session = () => clerk.session?.id ?? null;
        const user = () => clerk.user?.id ?? null;
        const records = await streamed?.take(session(), user());
        if (
          records &&
          (await streamedStillCurrent(records.version, signal)) &&
          streamed?.readFor(session(), user())
        ) {
          checkBeforeSending(owner);
          return records;
        }
        // A load refused while Clerk still reports the session runs once
        // more: see sendAfterSignInCheck.
        return sendAfterSignInCheck(
          () => loadCloud({ data: { contract: appContract }, signal }),
          session,
          signal,
        );
      },
      save: (request, owner, signal) =>
        saveCloud({ data: { request, contract: appContract, owner }, signal }),
    }),
    [checkStreamed, clerk, loadCloud, owner, saveCloud, streamed],
  );
  const sync = useSync(owner, transport);
  // Fitness stops syncing an account whose deletion is under way. The page
  // checks that the deletion is this account's before opening its page.
  useOpenOwnDeletion(sync.error === accountDeletingMessage ? owner : null);
  const { assistantEndpoint, betaOpen } = useLoaderData({ from: "__root__" });
  const { date: selectedDate } = useSearch({ from: "/_app" });
  const settings =
    sync.settings?.kind === "settings" ? sync.settings : undefined;
  const timezone = settings?.timezone ?? browserTimezone();
  const [today, setToday] = useState(() => localDate(timezone));
  useEffect(() => {
    const syncToday = () => {
      const current = localDate(timezone);
      setToday((prev) => (prev === current ? prev : current));
    };
    syncToday();
    const timer = setInterval(syncToday, 30000);
    return () => clearInterval(timer);
  }, [timezone]);
  const date = selectedDate || today;
  const [inputPending, setInputPending] = useState(false);
  const router = useRouter();
  useEffect(
    () =>
      // Move focus to the new page heading after in-app navigation.
      router.subscribe("onRendered", (event) => {
        if (!event.pathChanged || !event.fromLocation) return;
        const heading =
          document.querySelector("[data-slot=content] [data-page-focus]") ??
          document.querySelector("[data-slot=content] h1") ??
          document.querySelector("[data-slot=takeover-bar] h1");
        if (heading instanceof HTMLElement) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        }
      }),
    [router],
  );
  const location = useLocation();
  // A profile saved without a plan stays in setup, apart from the pages
  // that plan with an assistant and review its proposal.
  const planned = settings !== undefined && planChosen(settings);
  const settingsRevision =
    sync.records.find((record) => record.id === settingsId)?.revision ?? 0;
  const setupPage = handoffPaths.includes(location.pathname.replace(/\/$/, ""));
  const navigation = planned || (!sync.ready && !sync.error);
  const status = saveState(sync, inputPending);
  const account = useMemo(
    () =>
      settings
        ? {
            sync,
            settings,
            date,
            today,
            owner,
            setInputPending,
          }
        : undefined,
    [settings, sync, date, today, owner],
  );
  return (
    <AccountFrame
      navigation={navigation}
      status={status}
      tools={
        account &&
        planned && (
          <AccountContext.Provider value={account}>
            <CommandBar />
          </AccountContext.Provider>
        )
      }
    >
      <AgentBridge readSaveStatus={sync.readSaveStatus} />
      <ConfirmDialog />
      {sync.error && (
        <Alert variant="missed" role="alert" className="mb-4">
          <AlertDescription>
            <p>{sync.error}</p>
            <div className="flex flex-wrap gap-2">
              {!sync.conflict && (
                <Button appearance="outline" onClick={() => void sync.retry()}>
                  Retry connection
                </Button>
              )}
              <Button
                appearance="outline"
                data-agent-confirm="Downloads the changes waiting on this device to this device"
                onClick={() =>
                  void releaseForAccount(
                    owner,
                    () => download("fitness-pending.json", sync.draftExport()),
                    { offline: "release" },
                  ).catch(() => undefined)
                }
              >
                Export pending changes
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {sync.conflict && (
        <Card className="mb-4" data-feedback-private>
          <CardHeader>
            <CardTitle level="h2">Review the conflict</CardTitle>
            <CardDescription>
              Your device draft is kept until you choose. Export it first if you
              want to keep both versions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Disclosure className="mb-3" summary="Cloud version">
              <pre className={conflictCodeClass}>
                {JSON.stringify(sync.conflict.current?.data ?? null, null, 2)}
              </pre>
            </Disclosure>
            <Disclosure className="mb-3" summary="Device changes">
              <pre className={conflictCodeClass}>{sync.draftExport()}</pre>
            </Disclosure>
          </CardContent>
          <CardFooter>
            <Button
              appearance="outline"
              data-agent-confirm="Replaces this record's changes on this device with the cloud version"
              onClick={() => void sync.useCloud()}
            >
              Use cloud version for this record
            </Button>
          </CardFooter>
          <p className="m-0 text-meta text-muted-foreground">
            To keep parts of your draft, export it, load the cloud version, then
            enter your changes again.
          </p>
        </Card>
      )}
      {!sync.ready ? (
        sync.error ? null : (
          <RouteSkeleton />
        )
      ) : !account || (!planned && !setupPage) ? (
        <Onboarding
          key={account ? `saved-${settingsRevision}` : "new"}
          sync={sync}
          assistantAvailable={assistantEndpoint !== null}
          betaOpen={betaOpen}
          saved={
            account && {
              settings: account.settings,
              revision: settingsRevision,
            }
          }
        />
      ) : (
        <AccountContext.Provider value={account}>
          <Outlet />
        </AccountContext.Provider>
      )}
    </AccountFrame>
  );
}
export function HistoryScreen() {
  return <History />;
}
export function FoodScreen() {
  const { sync, date, settings } = useAccount();
  return <Nutrition key={date} sync={sync} date={date} settings={settings} />;
}
export function BodyScreen() {
  const { sync, date, settings } = useAccount();
  return <Bodyweight key={date} sync={sync} date={date} settings={settings} />;
}
export function SettingsScreen() {
  const { sync, settings } = useAccount();
  const revision =
    sync.records.find((record) => record.id === settingsId)?.revision ?? 0;
  return (
    <SettingsEditor
      key={sync.editorReset}
      section="profile"
      revision={revision}
      settings={settings}
      sync={sync}
    />
  );
}
export function ScheduleScreen() {
  const { sync, settings } = useAccount();
  const revision =
    sync.records.find((record) => record.id === settingsId)?.revision ?? 0;
  return (
    <SettingsEditor
      // Opens again once this device's drafts are restored over the
      // streamed account.
      key={sync.editorReset}
      section="plan"
      revision={revision}
      settings={settings}
      sync={sync}
    />
  );
}
