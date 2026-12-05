import { createServerFn } from "@tanstack/react-start";
import { localDate, settingsId } from "@bent/fitness-contracts/domain";
import { planChanges, reviewPlan } from "@bent/fitness-contracts/proposal";
import { requireOwner } from "./auth";
import {
  PageOutdated,
  forPage,
  pageContract,
  pageDecision,
  pageLoad,
  proposalPageLoad,
  requirePageFor,
} from "./contract";
import {
  ProposalReviewStale,
  StoreRuleError,
  decideProposal,
  pendingProposalId,
  proposalServed,
} from "./store";

// The Plan proposal screen imports this module, so it holds only server
// functions.

/**
 * The pending plan proposal with its checks and the other settings it
 * changes, all from one read of the settings, and that read's revision.
 * Accepting sends the revision back, so it applies only to the settings
 * the owner reviewed. `owner` is the account it was read for, so a page
 * that changed accounts since can read it again.
 */
export const planProposal = createServerFn({ method: "GET" })
  .validator(proposalPageLoad)
  .handler(async ({ data, context }) => {
    const owner = await requireOwner();
    requirePageFor(owner, context.pageAccount);
    // An older page could leave out exercises it doesn't know.
    const { proposal, records } = await forPage(() =>
      proposalServed(
        owner,
        pageContract(data?.contract),
        data?.proposalVersion,
      ),
    );
    if (!proposal) return { owner, proposal: null, review: null };
    const record = records.find((r) => r.id === settingsId);
    if (record?.data.kind !== "settings")
      return { owner, proposal, review: null };
    const settings = record.data;
    const check = reviewPlan(
      settings,
      proposal.plan,
      localDate(settings.timezone),
      records,
      { stored: true },
    );
    return {
      owner,
      proposal,
      review: {
        revision: record.revision,
        ok: check.ok,
        errors: check.ok ? [] : check.errors,
        warnings: check.warnings,
        accepted: check.ok ? check.settings : undefined,
        changes: planChanges(
          settings,
          proposal.plan,
          check.ok ? check.settings : undefined,
        ),
      },
    };
  });

/**
 * Whether a plan proposal waits for the account, for the week's notice:
 * the proposal's id, or null. It reads none of the account's records.
 * `owner` is the account it was read for.
 */
export const proposalNotice = createServerFn({ method: "GET" })
  .validator(pageLoad)
  .handler(async ({ data }) => {
    const owner = await requireOwner();
    const proposalId = await forPage(() =>
      pendingProposalId(owner, pageContract(data?.contract)),
    );
    return { owner, proposalId };
  });

/**
 * Accepts or dismisses a pending proposal. Record rule failures return their
 * message; `stale` means the settings changed after the review loaded.
 */
export const decidePlanProposal = createServerFn({ method: "POST" })
  .validator(pageDecision)
  .handler(async ({ data, context }) => {
    const owner = await requireOwner();
    try {
      requirePageFor(owner, context.pageAccount);
      const decided = await forPage(() =>
        decideProposal(
          owner,
          data.id,
          data.decision === "accepted"
            ? { status: "accepted", reviewedRevision: data.reviewedRevision }
            : { status: "dismissed" },
          pageContract(data.contract),
          data.proposalVersion,
        ),
      );
      return { status: decided.status, error: null, stale: false };
    } catch (error) {
      if (error instanceof PageOutdated)
        return { status: null, error: error.message, stale: false };
      if (error instanceof StoreRuleError)
        return {
          status: null,
          error: error.message,
          stale: error instanceof ProposalReviewStale,
        };
      throw error;
    }
  });
