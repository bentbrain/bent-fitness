import { createIsomorphicFn } from "@tanstack/react-start";
import { appContract } from "@bent/fitness-contracts";
import { streamAccount, type StreamedAccount } from "../streamed-account";
import { requireOwner } from "./auth";
import { configurationReady } from "./config";
import { activeAuth } from "./session";
import { readOwnRecordsWithVersion } from "./own-records";

/** How long the server waits for the records before leaving them to the browser. */
const deadlineMs = 10_000;

/**
 * The signed-in account a page the server renders streams, with the Clerk
 * session it renders for: see StreamedAccount. Nothing streams while
 * nobody is signed in, and the browser's own navigations stream nothing.
 */
export const accountForPage = createIsomorphicFn()
  .server(async (): Promise<StreamedAccount | null> => {
    if (!configurationReady()) return null;
    // A session the server can't read or confirm leaves the page to the
    // browser.
    const signedIn = await activeAuth().catch(() => null);
    if (!signedIn) return null;
    const { userId, sessionId } = signedIn;
    return streamAccount(
      sessionId,
      userId,
      async () => {
        // Only an account with access reads its records, as `load` checks.
        const owner = await requireOwner();
        return owner === userId
          ? readOwnRecordsWithVersion(owner, appContract)
          : null;
      },
      deadlineMs,
    );
  })
  .client((): StreamedAccount | null => null);
