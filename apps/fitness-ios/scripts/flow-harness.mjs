// Requests from scripts/flows.mjs to the Simulator flows' harness.

/** A reset has a minute to answer, and never runs past the attempt's deadline. */
const resetMs = 60_000;
/** The pause before a request is sent again after a connection error. */
const retryPauseMs = 500;

/**
 * Sends a POST to the harness. The harness closes idle connections while a
 * flow runs, so a request can meet a closed socket; it is sent again on a new
 * connection, up to three times in all. With `end`, a time in milliseconds
 * since the epoch, a request still unanswered at `end` is abandoned, and a
 * connection error is tried again only when time is left after the pause.
 */
export async function post(url, end) {
  for (let i = 0; ; i++) {
    const left = end === undefined ? undefined : end - Date.now();
    if (left !== undefined && left <= 0) throw new Error(`${url} did not answer in time.`);
    const signal = left === undefined ? undefined : AbortSignal.timeout(left);
    try {
      return await fetch(url, { method: "POST", signal });
    } catch (error) {
      if (signal?.aborted) throw new Error(`${url} did not answer in time.`, { cause: error });
      // A try needs time after its pause, so one that would start at or past `end` isn't made.
      if (i === 2 || (end !== undefined && end - Date.now() <= retryPauseMs)) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryPauseMs));
    }
  }
}

/**
 * Gives the harness a fresh account and zero request counts: an empty
 * account, or the one `account` names in the reset's query form, such as
 * `today=run`. The reset has `resetMs` to answer, ending sooner at `deadline`
 * when one is given, and throws when it doesn't answer in time or answers
 * with an error, so the attempt fails.
 */
export async function resetHarness(origin, deadline = null, account = "") {
  const end = Math.min(Date.now() + resetMs, deadline ?? Infinity);
  let response;
  try {
    response = await post(`${origin}/__reset${account ? `?${account}` : ""}`, end);
  } catch (error) {
    throw new Error(`The harness reset failed: ${error.message}`, { cause: error });
  }
  await response.body?.cancel();
  if (!response.ok) throw new Error(`The harness reset answered ${response.status}.`);
}
