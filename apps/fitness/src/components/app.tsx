import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import {
  Await,
  Link,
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
import { Icon } from "./icons";
import { PageRegion } from "./page-region";
import { CommandBar } from "./command-bar";
import { openingBar, RouteSkeleton } from "./skeletons";
import { TakeoverContext, useTakeoverSlot } from "./takeover";
import type { IconName } from "./icons";
import { Disclosure } from "@bent/ui/sdk/disclosure";
import { cn } from "@bent/ui/utils";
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
const navigationItems = [
  {
    to: "/",
    name: "Week",
    icon: "week",
    paths: ["/", "/plan", "/workout", "/run"],
  },
  { to: "/guides", name: "Exercises", icon: "exercises", paths: ["/guides"] },
  { to: "/food", name: "Food", icon: "food", paths: ["/food"] },
  {
    to: "/progress",
    name: "Progress",
    icon: "progress",
    paths: ["/progress", "/history", "/body"],
  },
] satisfies {
  to: "/" | "/guides" | "/food" | "/progress";
  name: string;
  icon: IconName;
  paths: string[];
}[];
function browserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
/** What the frame shows: the header's save state and the navigation. */
type Frame = {
  status: { state: string; text: string };
  navigation: boolean;
  /** Header tools that need the account, such as the command bar. */
  tools?: ReactNode;
};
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
/** Week fills the window with its two panes. */
function isFullBleed(pathname: string, navigation: boolean) {
  return navigation && (pathname.replace(/\/$/, "") || "/") === "/";
}
/**
 * The header, navigation and page frame, which render before the account
 * loads. Navigation shows while the account loads, and once it has, if the
 * account has set up its plan. A workout in progress takes over the header
 * with its own bar.
 */
function AccountFrame({
  navigation,
  status,
  tools,
  children,
}: Frame & { children: ReactNode }) {
  const location = useLocation();
  // The server draws a workout's bar too, so the header keeps its height
  // when the page opens in the browser.
  const slot = useTakeoverSlot(navigation && openingBar(location.pathname));
  const takeover = navigation && slot.active;
  const fullBleed = isFullBleed(location.pathname, navigation);
  return (
    <TakeoverContext.Provider value={slot.context}>
      <div
        data-slot="app-shell"
        data-takeover={takeover || undefined}
        className="min-h-dvh"
      >
        <PageRegion
          kind="banner"
          render={<header />}
          className={cn(
            "sticky top-0 z-30 flex h-[calc(var(--header)+env(safe-area-inset-top))] items-center gap-2 border-b border-border bg-card pt-[env(safe-area-inset-top)] pr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] text-foreground sm:gap-3",
            // The workout's bar wraps to two lines on phones, with the save
            // state on the first beside Finish and the set circles below
            // across the whole width.
            takeover &&
              "h-auto min-h-[calc(var(--header)+env(safe-area-inset-top))] gap-y-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 max-lg:flex-wrap sm:gap-y-2 lg:h-[calc(var(--header)+env(safe-area-inset-top))] lg:pt-[env(safe-area-inset-top)] lg:pb-0",
          )}
          aria-label="App header"
        >
          <div
            ref={slot.ref}
            data-slot="takeover-bar"
            className={cn(
              "flex h-full min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3 lg:flex-nowrap",
              // On phones the bar's parts join the header's own rows.
              takeover ? "max-lg:contents" : "hidden",
            )}
          >
            {slot.placeholder}
          </div>
          {!takeover && (
            <>
              <Button
                className="-mx-2 inline-flex min-h-11 flex-none items-center gap-2 rounded-md px-2 text-base font-bold tracking-[-0.02em] text-foreground no-underline lg:text-[1.0625rem]"
                render={
                  <Link
                    to="/"
                    search={{}}
                    activeOptions={{ exact: true, includeSearch: false }}
                  />
                }
              >
                {/* Text only: each screen shows Ket once, in its page title. */}
                <span data-slot="app-brand">
                  bent<span className="text-emphasis">/</span>fitness
                </span>
              </Button>
              {navigation && (
                <PageRegion
                  className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(var(--tabbar)+env(safe-area-inset-bottom))] grid-cols-4 border-t border-border bg-card px-[max(0.5rem,env(safe-area-inset-left))] pt-1.5 pb-[env(safe-area-inset-bottom)] lg:static lg:ml-4 lg:flex lg:h-auto lg:items-center lg:gap-1 lg:border-t-0 lg:bg-transparent lg:p-0"
                  aria-label="Main navigation"
                >
                  {navigationItems.map((item) => (
                    <Button
                      key={item.to}
                      className="group flex flex-col items-center justify-center gap-1 rounded-md text-[0.6875rem] font-semibold text-muted-foreground no-underline transition-colors aria-[current=page]:text-foreground lg:min-h-9 lg:flex-row lg:gap-2 lg:px-3 lg:text-[0.9375rem] lg:hover:bg-muted lg:hover:text-foreground lg:aria-[current=page]:bg-volt lg:aria-[current=page]:text-volt-foreground"
                      aria-current={
                        item.paths.includes(location.pathname)
                          ? "page"
                          : undefined
                      }
                      render={
                        <Link
                          to={item.to}
                          search={{}}
                          activeOptions={{ exact: true }}
                        />
                      }
                    >
                      <span className="grid h-7 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-volt group-aria-[current=page]:text-volt-foreground lg:size-auto lg:bg-transparent lg:group-aria-[current=page]:bg-transparent">
                        <Icon name={item.icon} size={18} />
                      </span>
                      {item.name}
                    </Button>
                  ))}
                </PageRegion>
              )}
              <span className="flex-1" />
              {tools}
            </>
          )}
          <div
            data-slot="account-tools"
            className={cn(
              "flex min-w-0 flex-initial items-center justify-end gap-1 sm:gap-2",
              // On phones the save state follows Finish in the bar's first
              // row, and a long one truncates. Its width stays the same
              // whatever it says, so the bar keeps its height and the workout
              // below stays in place as it saves.
              takeover && "max-lg:order-4 max-lg:w-22 max-lg:flex-none",
            )}
            data-feedback-private
            data-feedback-redact
          >
            <span
              data-slot="sync-state"
              className="min-w-0 truncate rounded-full px-2 py-1 text-xs leading-tight font-medium text-muted-foreground before:mr-1.5 before:inline-block before:size-1.5 before:rounded-full before:bg-done before:align-middle before:content-[''] data-[state=busy]:before:bg-pending data-[state=error]:bg-missed-soft data-[state=error]:text-missed-soft-foreground data-[state=error]:before:bg-missed data-[state=offline]:before:bg-pending"
              data-state={status.state}
              role="status"
            >
              {status.text}
            </span>
            {navigation && !takeover && (
              <Button
                className="grid size-10 flex-none place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-volt aria-[current=page]:text-volt-foreground"
                aria-label="Settings"
                aria-current={
                  // The repeating week opens from Settings.
                  ["/settings", "/schedule"].includes(location.pathname)
                    ? "page"
                    : undefined
                }
                render={<Link to="/settings" search={{}} />}
              >
                <Icon name="settings" />
              </Button>
            )}
            <span className={cn(takeover && "hidden")}>
              <UserButton
                userProfileMode="navigation"
                userProfileUrl="/account"
              />
            </span>
          </div>
        </PageRegion>
        <main
          data-slot="content"
          className={cn(
            "mx-auto w-full min-w-0",
            takeover
              ? // Room for the rest timer pinned to the bottom on phones,
                // at its current height.
                "pb-[calc(var(--rest-dock,8rem)+max(0.75rem,env(safe-area-inset-bottom))+1rem)]"
              : "pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)]",
            fullBleed
              ? "lg:pb-0"
              : "pt-6 pr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pt-8 lg:pb-16",
            fullBleed ? "max-w-none" : navigation ? "max-w-page" : "max-w-3xl",
            takeover && "max-w-[80rem]",
          )}
        >
          {children}
        </main>
      </div>
    </TakeoverContext.Provider>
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
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const today = localDate(
    settings?.timezone ?? browserTimezone(),
    new Date(now),
  );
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
  // The notices sit inside Week's full-width panes.
  const inset = isFullBleed(location.pathname, navigation) && "mx-gutter mt-4";
  const account = settings && {
    sync,
    settings,
    date,
    today,
    owner,
    setInputPending,
  };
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
        <Alert variant="missed" role="alert" className={cn("mb-4", inset)}>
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
        <Card className={cn("mb-4", inset)} data-feedback-private>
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
/**
 * Food and Bodyweight open a fresh form for each date the person chooses. A
 * new today, such as a timezone saved on another device or midnight, keeps
 * the page open, so what is typed in its form stays.
 */
function useChosenDate() {
  return useSearch({ from: "/_app" }).date ?? "today";
}
export function FoodScreen() {
  const { sync, date, settings } = useAccount();
  const chosen = useChosenDate();
  return <Nutrition key={chosen} sync={sync} date={date} settings={settings} />;
}
export function BodyScreen() {
  const { sync, date, settings } = useAccount();
  const chosen = useChosenDate();
  return (
    <Bodyweight key={chosen} sync={sync} date={date} settings={settings} />
  );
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
