import { clerkClient } from "@clerk/tanstack-react-start/server";
import { signInTicketSeconds } from "@bent/fitness-contracts/sign-in-handoff";
import type { SignInHandoffPath } from "@bent/fitness-contracts/sign-in-handoff";
import type { TransactionSql } from "postgres";
import { relation, transaction } from "./db";

/**
 * Sign-in tickets for the iPhone app's website pages. Each account may ask
 * for `perWindow` tickets in any `windowMinutes`. Requests are kept for
 * `keepDays` as the account's record of them. Clerk has `clerkMs` to issue
 * a ticket.
 */
const limits = {
  perWindow: 10,
  windowMinutes: 10,
  keepDays: 30,
  clerkMs: 8000,
};
const defaults = { ...limits };
/** Changes the limits, or restores them, for tests. */
export function setTicketLimitsForTests(changes: Partial<typeof limits> = {}) {
  Object.assign(limits, defaults, changes);
}

/**
 * The account's erasure lock, which account deletion and the account
 * trigger take too: a ticket request either finishes before erasure starts
 * or sees that the account is being deleted.
 */
const erasureLock = 171141942;

/** Takes the account's erasure lock and reports whether erasure has begun. */
async function lockAccount(sql: TransactionSql, owner: string) {
  await sql`SET LOCAL lock_timeout = '5s'`;
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${owner}, ${erasureLock}))`;
  const [row] = await sql`SELECT EXISTS(
      SELECT 1 FROM ${relation(sql, "fitness_account_deletions")} WHERE owner_digest=sha256(convert_to(${owner}, 'UTF8'))
    ) OR EXISTS(
      SELECT 1 FROM ${relation(sql, "fitness_pending_clerk_deletions")} WHERE owner_id=${owner}
    ) AS deleting`;
  return row?.deleting === true;
}

/**
 * Records a ticket request before Clerk is asked, so every request counts
 * toward the limit. Refuses an account being deleted. Refuses with the
 * seconds until one is free once the account has asked for `perWindow`
 * tickets in the last `windowMinutes`. Removes the account's requests older
 * than `keepDays`.
 */
export async function recordTicketRequest(
  owner: string,
  target: SignInHandoffPath,
  clientId: string,
): Promise<
  | { ok: true; id: string }
  | { ok: false; reason: "deleting" }
  | { ok: false; reason: "limited"; retryAfter: number }
> {
  return transaction(async (sql) => {
    if (await lockAccount(sql, owner))
      return { ok: false as const, reason: "deleting" as const };
    const table = relation(sql, "fitness_sign_in_handoffs");
    await sql`DELETE FROM ${table} WHERE owner_id=${owner} AND created_at < now() - make_interval(days => ${limits.keepDays})`;
    const recent =
      await sql`SELECT extract(epoch FROM created_at + make_interval(mins => ${limits.windowMinutes}) - now())::float8 AS remaining FROM ${table} WHERE owner_id=${owner} AND created_at > now() - make_interval(mins => ${limits.windowMinutes}) ORDER BY created_at`;
    if (recent.length >= limits.perWindow) {
      const freed = Number(recent[recent.length - limits.perWindow]?.remaining);
      return {
        ok: false as const,
        reason: "limited" as const,
        retryAfter: Math.max(1, Math.ceil(Number.isFinite(freed) ? freed : 1)),
      };
    }
    const [row] =
      await sql`INSERT INTO ${table}(owner_id, target, client_id) VALUES(${owner}, ${target}, ${clientId}) RETURNING id`;
    if (!row) throw new Error("The sign-in request wasn't recorded.");
    return { ok: true as const, id: String(row.id) };
  });
}

/**
 * Records the ID Clerk gave the request's ticket; the ticket itself is
 * never stored. Returns false when the account's deletion began while Clerk
 * was issuing the ticket, so the ticket must not be handed out.
 */
export async function recordTicketIssued(
  owner: string,
  id: string,
  tokenId: string,
) {
  return transaction(async (sql) => {
    if (await lockAccount(sql, owner)) return false;
    const updated =
      await sql`UPDATE ${relation(sql, "fitness_sign_in_handoffs")} SET token_id=${tokenId} WHERE owner_id=${owner} AND id=${id} RETURNING id`;
    return updated.length > 0;
  });
}

/** Revokes a ticket that must not be handed out. */
export async function revokeSignInTicket(id: string) {
  await clerkClient().signInTokens.revokeSignInToken(id);
}

/** Clerk issued a ticket for another account than the one asked for. */
class TicketMismatch extends Error {}

/**
 * Asks Clerk for a single-use sign-in ticket for `owner` that works for
 * `signInTicketSeconds`. The ticket stands in for the first factor only:
 * an account with a second factor is still asked for it on the website.
 * When Clerk takes longer than `clerkMs`, the request fails, and a ticket
 * Clerk issues after that is revoked once it arrives, including one that
 * arrives after the limit but before its timer fires. That revocation runs
 * after the reply, while the server stays up; the ticket is never handed
 * out and expires within `signInTicketSeconds` either way.
 */
export async function issueSignInTicket(owner: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = performance.now() + limits.clerkMs;
  const created = clerkClient().signInTokens.createSignInToken({
    userId: owner,
    expiresInSeconds: signInTicketSeconds,
  });
  try {
    const token = await Promise.race([
      created,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void created
            .then((late) => revokeSignInTicket(late.id))
            .catch(() => undefined);
          reject(new Error("Timed out"));
        }, limits.clerkMs);
      }),
    ]);
    if (performance.now() >= deadline) {
      await revokeSignInTicket(token.id).catch(() => undefined);
      throw new Error("Timed out");
    }
    if (token.userId !== owner) {
      await revokeSignInTicket(token.id).catch(() => undefined);
      throw new TicketMismatch();
    }
    return {
      id: token.id,
      ticket: token.token,
      expiresAt: Date.now() + signInTicketSeconds * 1000,
    };
  } finally {
    clearTimeout(timer);
  }
}
