import { accountHeader, accountSwitchedMessage } from "../account-guard";
import { NobodySignedIn } from "./auth";
import { SessionUnconfirmed } from "./session";

/** The server's refusal of a call for an account `answeredFor` isn't. */
function refusal(answeredFor: string) {
  return new Response(accountSwitchedMessage, {
    status: 409,
    headers: { "Cache-Control": "no-store", [accountHeader]: answeredFor },
  });
}

/**
 * Runs a server function a page called for `pageAccount` with `run`, once
 * `signedIn` confirms that account is signed in, and passes `run` the
 * account the server answers for. Otherwise it refuses the call without
 * running it, naming the account signed in, or `""` for nobody. A session
 * Clerk can't confirm right now is refused for nobody, and the page can
 * retry.
 *
 * A function that finds the session ended or unconfirmed later, as after
 * the user lookup waits for Clerk's rate limit, is refused for nobody too,
 * so the page follows the same path: see account-guard. Other failures,
 * such as an account without Fitness access, reach the page as they are.
 * A call that names no account runs, and fails as its function does.
 */
export async function answerForPage<T>(
  pageAccount: string | null,
  signedIn: () => Promise<string | null>,
  run: (answeredFor: string | null) => Promise<T>,
) {
  if (pageAccount === null) return run(null);
  let answeredFor: string | null = null;
  try {
    answeredFor = await signedIn();
  } catch (error) {
    if (!(error instanceof SessionUnconfirmed)) throw error;
  }
  if (pageAccount !== answeredFor) throw refusal(answeredFor ?? "");
  try {
    return await run(answeredFor);
  } catch (error) {
    if (error instanceof NobodySignedIn || error instanceof SessionUnconfirmed)
      throw refusal("");
    throw error;
  }
}
