import {
  AccountSwitched,
  accountChecking,
  accountLocked,
  accountShown,
  identitySettled,
} from "./account-guard";
import { confirmAccount } from "./server/account-check";

type Waiting = { resolve: () => void; reject: (error: unknown) => void };
let asking: Waiting[] | null = null;
/**
 * Asks the server which account is signed in, once for all the callers that
 * ask in the same moment. Each confirmation is sent after every caller it
 * answers asked.
 */
function confirmTogether() {
  return new Promise<void>((resolve, reject) => {
    if (asking) {
      asking.push({ resolve, reject });
      return;
    }
    const callers = [{ resolve, reject }];
    asking = callers;
    setTimeout(() => {
      asking = null;
      confirmAccount().then(
        () => {
          for (const caller of callers) caller.resolve();
        },
        (error: unknown) => {
          for (const caller of callers) caller.reject(error);
        },
      );
    }, 0);
  });
}

/**
 * Hands `owner`'s data out of the page, as a download or a newly shown
 * photo, once the server confirms `owner` is still signed in and the page
 * still shows that account.
 *
 * `offline: "release"` is for this device's own queued changes, which people
 * export when Fitness can't reach the server: those still download when the
 * check can't reach it, but never while the page checks which account is
 * signed in, or after an answer for another account or for nobody.
 */
export async function releaseForAccount(
  owner: string,
  release: () => void,
  { offline }: { offline: "release" | "refuse" } = { offline: "refuse" },
) {
  try {
    await confirmTogether();
  } catch (error) {
    if (error instanceof AccountSwitched || accountLocked()) throw error;
    if (offline === "refuse") throw error;
  }
  // A check of which account is signed in may have started meanwhile, from
  // this confirmation or another request: nothing leaves the page until it
  // ends without locking. The data leaves in the same moment the page finds
  // no check running and its account still shown.
  do await identitySettled();
  while (accountChecking());
  if (accountLocked() || accountShown() !== owner) throw new AccountSwitched();
  release();
}
