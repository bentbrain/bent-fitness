/**
 * Records why Fitness refused a request because Clerk couldn't answer for
 * its session or account, when `FITNESS_LOG_SESSION_REFUSALS` is `1`. The
 * provider checks set it. A record holds a reason, an HTTP status and
 * timings in milliseconds, never a token, session, account or email.
 */
export function logRefusal(
  source: "session" | "user",
  details: Record<string, number | string>,
) {
  if (process.env.FITNESS_LOG_SESSION_REFUSALS?.trim() !== "1") return;
  console.error(`[clerk refusal] ${JSON.stringify({ source, ...details })}`);
}
