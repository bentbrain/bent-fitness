import { AccountSwitched, accountLocked, accountShown } from "./account-guard";
import { confirmAccount } from "./server/account-check";

/**
 * Hands `owner`'s data out of the page, as a download, once the server
 * confirms `owner` is still signed in and the page still shows that account.
 *
 * `offline: "release"` is for this device's own queued changes, which people
 * export when Fitness can't reach the server: those still download when the
 * check can't reach it, but never after an answer for another account.
 */
export async function releaseForAccount(
  owner: string,
  release: () => void,
  { offline }: { offline: "release" | "refuse" } = { offline: "refuse" },
) {
  try {
    await confirmAccount();
  } catch (error) {
    if (error instanceof AccountSwitched || accountLocked()) throw error;
    if (offline === "refuse") throw error;
  }
  if (accountLocked() || accountShown() !== owner) throw new AccountSwitched();
  release();
}
