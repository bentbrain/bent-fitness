import { hasPendingDeletion } from "./account-deletion";
import { forPage, pageContract } from "./contract";
import { loadServed, loadServedWithVersion, servedVersion } from "./store";

/**
 * `owner`'s records and the records contract Fitness stores, for a page
 * built with records contract `contract`. While the owner's deletion is
 * under way, Fitness answers `deleting` instead.
 */
export async function readOwnRecords(
  owner: string,
  contract: number | undefined,
) {
  if (await hasPendingDeletion(owner))
    return { owner, deleting: true as const };
  const served = await forPage(() => loadServed(owner, pageContract(contract)));
  return { owner, ...served };
}

/** The version of an account's records while its deletion is under way. */
const deletingVersion = "deleting";
/**
 * `readOwnRecords`, with a version of what it read, which
 * `ownRecordsVersion` reads again: see `loadServedWithVersion`.
 */
export async function readOwnRecordsWithVersion(
  owner: string,
  contract: number | undefined,
) {
  if (await hasPendingDeletion(owner))
    return { owner, deleting: true as const, version: deletingVersion };
  const served = await forPage(() =>
    loadServedWithVersion(owner, pageContract(contract)),
  );
  return { owner, ...served };
}
/** The version `readOwnRecordsWithVersion` would read now. */
export async function ownRecordsVersion(
  owner: string,
  contract: number | undefined,
) {
  if (await hasPendingDeletion(owner)) return deletingVersion;
  return forPage(() => servedVersion(owner, pageContract(contract)));
}
