/**
 * Imports Apple Health weigh-ins, runs and walks sent by the iPhone sync app, an
 * Apple Shortcut or a Health Auto Export JSON file. Fitness links each Health
 * sample to the record it became, or to the entry it matched, so repeated
 * syncs decide each sample once.
 */
import type {
  ApiErrorCode,
  DeviceReply,
  HealthImportReply,
} from "@bent/fitness-contracts";
import {
  completedActivity,
  isWalk,
  localDate,
  multipleSessionsContract,
  plannedSession,
  plannedSessionFromStart,
  regularSessionId,
  runSchema,
  scheduledSessionsFromStart,
  sessionResults,
  settingsId,
  settingsSchema,
  weightSchema,
  withRecordedAt,
} from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry } from "@bent/fitness-contracts/domain";
import {
  runDetailsContract,
  runDetailsFor,
} from "@bent/fitness-contracts/run-details";
import { withPlannedRun } from "@bent/fitness-contracts/week";
import { agentScopes, authenticateImport } from "./auth";
import type { AgentAccess } from "./auth";
import {
  HealthImportError,
  healthImportLimits,
  assignRuns,
  readDeviceExport,
  readHealthExport,
  sameActivity,
  sameRun,
} from "./health-export";
import type { DeviceEntry } from "./health-export";
import { checkDeviceReply } from "./device-reply";
import { BatchConflict, StoreRuleError, changeHealth } from "./store";
import {
  ContractAhead,
  ContractUnavailable,
  ReaderOutdated,
  appOutdatedMessage,
} from "./contract-errors";
import { readBodyUpTo } from "./body";
import type { DeviceKeyClaims, HealthChange, HealthLink } from "./store";

type Outcome = { date: string; status: "added" | "kept"; reason?: string };

const reasons = {
  imported: "Imported in an earlier sync.",
  removed: "Removed in byo.fitness after an earlier sync.",
  weighIn: "A weigh-in is already recorded for this date.",
  run: "A run with about the same distance is already recorded for this date.",
};

function timezoneOf(records: RecordEntry[]) {
  const stored = records.find((r) => r.id === settingsId)?.data;
  return stored?.kind === "settings"
    ? settingsSchema.parse(stored).timezone
    : "UTC";
}

function created(data: Entity) {
  return {
    operationId: crypto.randomUUID(),
    id: crypto.randomUUID(),
    revision: 0,
    data,
  };
}

/** A sample's decision, as the device reply reports it. */
type Decision =
  | { result: "added"; code: "new" }
  | {
      result: "kept";
      code: "already_imported" | "matched_existing" | "removed_in_fitness";
    }
  | { result: "kept"; code: "date_has_weighin" };

const weightKey = (at: string) => "weight:" + at;
const runKey = (start: string) => "run:" + start;
const runMetrics = (date: string, minutes: number, distanceKm: number) =>
  `${date}:${minutes}:${Math.round(distanceKm * 1000)}`;

/**
 * Decides each new weigh-in and run in an open import and saves the result.
 *
 * A sample becomes a new entry or matches an existing one. Watch runs with
 * session metadata need an unambiguous match. A run without it matches a run
 * on the same date by distance, and by duration too when the entered run is
 * linked to a session or unplanned. Each entered run matches at most one
 * sample, and later syncs preserve any edits or removals made in Fitness.
 */
async function decide(
  change: HealthChange,
  records: RecordEntry[],
  samples: ReturnType<typeof readHealthExport>,
) {
  const live = new Map(records.map((r) => [r.id, r]));
  const decisions = new Map<string, Decision>();
  const links = await change.links([
    ...samples.weights.flatMap((w) => w.samples.map((s) => weightKey(s.at))),
    ...samples.runs.map((r) => runKey(r.start)),
  ]);
  // The reason for a sample decided in an earlier sync. A match describes
  // that decision, since the entry may have changed since.
  const decided = (link: HealthLink, kind: string) =>
    !live.has(link.recordId)
      ? reasons.removed
      : !link.matched
        ? reasons.imported
        : `Matched to the ${kind} on ${link.date} in an earlier sync.`;
  const earlier = (link: HealthLink): Decision => ({
    result: "kept",
    code: !live.has(link.recordId)
      ? "removed_in_fitness"
      : link.matched
        ? "matched_existing"
        : "already_imported",
  });
  const added: HealthLink[] = [];

  // Each weigh-in sample keeps its own decision. For each date, the earliest
  // undecided sample becomes the weigh-in or matches the date's weigh-in.
  const weights: Outcome[] = [];
  for (const weight of samples.weights) {
    const linked = weight.samples.flatMap((s) => {
      const link = links.get(weightKey(s.at));
      if (link) decisions.set(weightKey(s.at), earlier(link));
      return link ? [link] : [];
    });
    const undecided = weight.samples.filter((s) => !links.has(weightKey(s.at)));
    const [first] = undecided;
    if (!first) {
      // Report the decision for this date: a live weigh-in on it first,
      // then a removed one, then a link made under another timezone.
      const onDate = linked.filter((l) => l.date === weight.date);
      const shown =
        onDate.find((l) => live.has(l.recordId)) ?? onDate[0] ?? linked[0];
      weights.push({
        date: weight.date,
        status: "kept",
        reason: shown ? decided(shown, "weigh-in") : "",
      });
      continue;
    }
    // New samples match the date's live weigh-in. A date whose synced
    // weigh-in was removed in Fitness, and has none now, stays without one.
    // Only links to a record on this date count, so a timezone change does
    // not carry a removal to another date.
    const removed = linked.find(
      (l) => l.date === weight.date && !live.has(l.recordId),
    );
    const recorded = records.find(
      (r) => r.data.kind === "weight" && r.data.date === weight.date,
    );
    let link: Pick<HealthLink, "recordId" | "matched">;
    // The decision for the date's later new samples.
    let rest: Decision;
    if (recorded) {
      weights.push({
        date: weight.date,
        status: "kept",
        reason: reasons.weighIn,
      });
      link = { recordId: recorded.id, matched: true };
      rest = { result: "kept", code: "date_has_weighin" };
      decisions.set(weightKey(first.at), rest);
    } else if (removed) {
      weights.push({
        date: weight.date,
        status: "kept",
        reason: reasons.removed,
      });
      link = { recordId: removed.recordId, matched: removed.matched };
      rest = { result: "kept", code: "removed_in_fitness" };
      decisions.set(weightKey(first.at), rest);
    } else {
      const saved = await change.save(
        created(
          weightSchema.parse({
            kind: "weight",
            date: weight.date,
            kg: first.kg,
          }),
        ),
      );
      if (!saved) throw new Error("Expected the saved weigh-in.");
      weights.push({ date: weight.date, status: "added" });
      link = { recordId: saved.id, matched: false };
      rest = { result: "kept", code: "date_has_weighin" };
      decisions.set(weightKey(first.at), { result: "added", code: "new" });
    }
    for (const s of undecided) {
      if (s !== first) decisions.set(weightKey(s.at), rest);
      added.push({
        sample: weightKey(s.at),
        date: weight.date,
        revision: null,
        distanceKm: null,
        minutes: null,
        planSessionId: null,
        ...link,
      });
    }
  }

  const runs: (Outcome & { start: string })[] = [];
  // Runs in Fitness, and the Health links that point to them. A match to an
  // entered run that is unchanged since can move to another entered run, or
  // give way to a closer new match, in which case its Health run is saved
  // as a new run. Other links stay as they are.
  const entered = records.filter(
    (r) => r.data.kind === "run" && !isWalk(r.data),
  );
  // Walks follow the runs: see the end.
  const sentRuns = samples.runs.filter((run) => !run.walk);
  const toEntered = await change.linksTo(entered.map((r) => r.id));
  const claimsByRecord = new Map<string, number>();
  for (const { recordId } of toEntered)
    claimsByRecord.set(recordId, (claimsByRecord.get(recordId) ?? 0) + 1);
  function releaseClaim(recordId: string) {
    const claims = claimsByRecord.get(recordId) ?? 0;
    if (claims > 1) claimsByRecord.set(recordId, claims - 1);
    else claimsByRecord.delete(recordId);
  }
  // An entered run with a session link or an unplanned mark keeps it, so a
  // match to one has to agree on duration as well as distance.
  const classified = (data: Entity) =>
    data.kind === "run" && Boolean(data.planSessionId || data.unplanned);
  const movable = toEntered.filter((l) => {
    const record = live.get(l.recordId);
    return (
      l.matched &&
      l.distanceKm !== null &&
      l.minutes !== null &&
      record?.revision === l.revision &&
      record.data.kind === "run" &&
      // A Watch tag settled which entered run this is.
      !(classified(record.data) && l.planSessionId) &&
      record.data.date === l.date
    );
  });
  const pairs = new Map<string, RecordEntry>();
  const moved = new Map<string, HealthLink>();
  const displaced = new Set<string>();
  let savedRuns = 0;
  const settings = records.find(({ id }) => id === settingsId)?.data;
  const sessionIds = new Map<string, string>();
  const replacedLinks = new Set<string>();
  const reserved = new Set<string>();
  const receivedRuns = new Map(sentRuns.map((run) => [runKey(run.start), run]));
  // Only runs depend on the stored contract.
  const storedContract = samples.runs.length > 0 ? await change.contract() : 0;
  const sessionsEnabled = storedContract >= multipleSessionsContract;
  /** A Health run as it's saved, keeping the planned run it completes. */
  function plannedFor(id: string, run: Extract<Entity, { kind: "run" }>) {
    return settings?.kind === "settings"
      ? withPlannedRun(settings, [...live.values()], id, run, storedContract)
      : run;
  }
  /** A new run from the Health run that started at `start`. */
  function createdRun(run: Extract<Entity, { kind: "run" }>, start: string) {
    const recorded = withRecordedAt(run, null, storedContract, new Date(start));
    const mutation = created(recorded);
    return { ...mutation, data: plannedFor(mutation.id, recorded) };
  }
  const ambiguousRunDate = (date: string) =>
    sessionsEnabled &&
    settings?.kind === "settings" &&
    scheduledSessionsFromStart(settings, date).filter(
      ({ type }) => type === "run",
    ).length > 1;
  // A Health run without a session tag can complete only the regular run
  // session, and only while that has no result, including one from a run
  // earlier in this import. Like a run logged in Fitness, it is otherwise
  // unplanned on a date with run sessions.
  const runSessionsDone = (date: string) => {
    if (!sessionsEnabled || settings?.kind !== "settings") return false;
    const plans = scheduledSessionsFromStart(settings, date);
    const done = sessionResults(
      plans,
      completedActivity(
        [...live.values()].filter(
          ({ data }) => "date" in data && data.date === date,
        ),
      ).get(date),
    );
    for (const [sample, id] of sessionIds)
      if (receivedRuns.get(sample)?.date === date)
        done.set(id === regularSessionId ? undefined : id, sample);
    const runs = plans.filter(({ type }) => type === "run");
    return (
      runs.length > 0 &&
      (runs.every(({ id }) => id !== undefined) ||
        runs.every(({ id }) => done.has(id)))
    );
  };
  type RunMetrics = { date: string; minutes: number; distanceKm: number };
  const taggedRuns = new Map<
    string,
    RunMetrics & { id: string; available: boolean; assignable: boolean }
  >();
  // A tag finds a result already linked to its session on any date. It links
  // a new result only to a session Week shows, which before the plan's start
  // date leaves out the repeating week.
  function tagRun(sample: string, run: RunMetrics, id: string | null) {
    if (!id || !sessionsEnabled) return;
    const plan = settings?.kind === "settings" ? settings : undefined;
    const available =
      plan !== undefined && plannedSession(plan, run.date, id)?.type === "run";
    const assignable =
      plan !== undefined &&
      plannedSessionFromStart(plan, run.date, id)?.type === "run";
    taggedRuns.set(sample, { ...run, id, available, assignable });
  }
  for (const [sample, run] of receivedRuns) {
    const link = links.get(sample);
    tagRun(
      sample,
      run,
      run.planSessionId ??
        (link?.date === run.date ? link.planSessionId : null),
    );
  }
  // A page can supply the tag that disambiguates a run from an earlier page.
  // Revisit the earlier import without adding an outcome for an absent sample.
  const taggedDates = new Set([...taggedRuns.values()].map(({ date }) => date));
  for (const link of toEntered) {
    const { sample, date, minutes, distanceKm, planSessionId } = link;
    if (
      planSessionId &&
      !link.matched &&
      taggedDates.has(date) &&
      !receivedRuns.has(sample) &&
      minutes !== null &&
      distanceKm !== null
    ) {
      tagRun(sample, { date, minutes, distanceKm }, planSessionId);
      links.set(sample, link);
    }
  }
  // The same plan can be started more than once. Only consolidate a result
  // when one sample matches its recorded duration and distance, including
  // samples already saved that may be absent from this batch.
  const candidatesByMetrics = new Map<
    string,
    { sample: string; planSessionId: string | undefined }[]
  >();
  function rememberCandidate(
    date: string,
    minutes: number,
    distanceKm: number,
    sample: string,
    link: HealthLink | undefined,
  ) {
    const stored = link && live.get(link.recordId)?.data;
    const recordedSession =
      stored?.kind === "run" && stored.date === date
        ? stored.planSessionId
        : undefined;
    const tagged = taggedRuns.get(sample);
    const previousTag =
      link?.date === date ? (link.planSessionId ?? undefined) : undefined;
    const planSessionId =
      recordedSession ??
      (tagged?.date === date ? tagged.id : undefined) ??
      previousTag;
    const metrics = runMetrics(date, minutes, distanceKm);
    const candidates = candidatesByMetrics.get(metrics) ?? [];
    candidates.push({ sample, planSessionId });
    candidatesByMetrics.set(metrics, candidates);
  }
  if (taggedRuns.size > 0) {
    for (const [sample, run] of receivedRuns) {
      rememberCandidate(
        run.date,
        run.minutes,
        run.distanceKm,
        sample,
        links.get(sample),
      );
    }
    for (const link of toEntered) {
      if (link.minutes === null || link.distanceKm === null) continue;
      rememberCandidate(
        link.date,
        link.minutes,
        link.distanceKm,
        link.sample,
        link,
      );
    }
  }
  // Without a tag, two alike runs of one day can each match the entry of the
  // other's session. A tag that names the other entry's session puts it right.
  for (const [sample, run] of taggedRuns) {
    const link = links.get(sample);
    const held = link?.matched ? live.get(link.recordId)?.data : undefined;
    if (
      !link ||
      held?.kind !== "run" ||
      held.date !== run.date ||
      !held.planSessionId ||
      held.planSessionId === run.id
    )
      continue;
    const own = entered.find(
      ({ data }) =>
        data.kind === "run" &&
        data.date === run.date &&
        data.planSessionId === run.id &&
        sameActivity(data, run),
    );
    if (!own) continue;
    const other = toEntered
      .map((l) => links.get(l.sample) ?? l)
      .find((l) => l.recordId === own.id);
    if (other) {
      const { minutes, distanceKm } = other;
      if (
        !other.matched ||
        other.planSessionId === run.id ||
        minutes === null ||
        distanceKm === null ||
        !sameActivity(held, { minutes, distanceKm })
      )
        continue;
      const { recordId, revision } = link;
      const swapped = { ...other, recordId, revision };
      links.set(other.sample, swapped);
      moved.set(other.sample, swapped);
    } else {
      releaseClaim(link.recordId);
      claimsByRecord.set(own.id, 1);
    }
    const replacement = {
      ...link,
      recordId: own.id,
      revision: other?.revision ?? own.revision,
      planSessionId: run.id,
    };
    links.set(sample, replacement);
    moved.set(sample, replacement);
  }
  // Reuse an earlier import first when a plan has no result yet.
  const runsForMatching = [...taggedRuns].sort(
    ([first], [second]) => Number(links.has(second)) - Number(links.has(first)),
  );
  for (const [sample, run] of runsForMatching) {
    const { id, available, assignable } = run;
    let link = links.get(sample);
    const linked = link && live.get(link.recordId);
    // A tag is tied to the live record's date and existing assignment.
    if (
      link &&
      (linked?.data.kind !== "run" ||
        isWalk(linked.data) ||
        linked.data.date !== run.date ||
        linked.data.planSessionId !== undefined)
    )
      continue;
    // Keep the source tag for later pages, including after the owner edits the run.
    if (link && link.planSessionId !== id) {
      link = { ...link, planSessionId: id };
      moved.set(sample, link);
      links.set(sample, link);
    }
    const slot = `${run.date}:${id}`;
    const metrics = runMetrics(run.date, run.minutes, run.distanceKm);
    const matchesMetrics = (data: { minutes: number; distanceKm: number }) =>
      runMetrics(run.date, data.minutes, data.distanceKm) === metrics;
    const edited = link && linked?.revision !== link.revision;
    // An owner-edited run keeps its link, except a match to an unplanned run
    // or one made by distance alone: an edit to the entered run, such as to
    // its notes, doesn't make it this session's run. That match gives way
    // below and leaves the entered run as the owner saved it.
    const provisional =
      link?.matched &&
      linked?.data.kind === "run" &&
      (linked.data.unplanned || !matchesMetrics(linked.data));
    if (edited && available && !provisional) continue;
    const uniqueSample = !candidatesByMetrics
      .get(metrics)
      ?.some(
        (other) =>
          other.sample !== sample &&
          (other.planSessionId === undefined || other.planSessionId === id),
      );
    const existing = available
      ? entered.find(
          ({ data }) =>
            data.kind === "run" &&
            data.date === run.date &&
            data.planSessionId === id,
        )
      : undefined;
    if (existing?.data.kind === "run") {
      reserved.add(slot);
      if (
        !claimsByRecord.has(existing.id) &&
        uniqueSample &&
        matchesMetrics(existing.data) &&
        (!link ||
          link.matched ||
          (linked?.data.kind === "run" && matchesMetrics(linked.data)))
      ) {
        claimsByRecord.set(existing.id, 1);
        if (link && linked) {
          // Retire the unchanged duplicate that this same sample imported.
          // The owner's manually entered result and any edited imports stay.
          if (!link.matched && claimsByRecord.get(linked.id) === 1) {
            await change.save({
              operationId: crypto.randomUUID(),
              id: linked.id,
              revision: linked.revision,
              data: null,
            });
            live.delete(linked.id);
          }
          releaseClaim(linked.id);
          const replacement = {
            ...link,
            recordId: existing.id,
            revision: existing.revision,
            matched: true,
          };
          links.set(sample, replacement);
          moved.set(sample, replacement);
        } else {
          pairs.set(sample, existing);
        }
        continue;
      }
    } else if (assignable && !reserved.has(slot)) {
      reserved.add(slot);
      if (
        link &&
        linked?.data.kind === "run" &&
        (!link.matched ||
          (id === regularSessionId &&
            uniqueSample &&
            !linked.data.unplanned &&
            (matchesMetrics(linked.data) || sameActivity(linked.data, run))))
      ) {
        const saved = await change.save({
          operationId: crypto.randomUUID(),
          id: linked.id,
          revision: linked.revision,
          data: plannedFor(linked.id, {
            ...linked.data,
            unplanned: undefined,
            planSessionId: id,
          }),
        });
        if (!saved) throw new Error("Expected the saved run.");
        live.set(saved.id, saved);
        const replacement = { ...link, revision: saved.revision };
        links.set(sample, replacement);
        moved.set(sample, replacement);
        continue;
      }
      // The one run logged without a session link that's about as long and as
      // far is this run, so it takes the link instead of a second result.
      const [only, another] =
        !link && id === regularSessionId && uniqueSample
          ? entered.filter(
              (r) =>
                r.data.kind === "run" &&
                r.data.date === run.date &&
                !classified(r.data) &&
                !claimsByRecord.has(r.id) &&
                sameActivity(r.data, run),
            )
          : [];
      if (only?.data.kind === "run" && !another) {
        const saved = await change.save({
          operationId: crypto.randomUUID(),
          id: only.id,
          revision: only.revision,
          data: plannedFor(only.id, { ...only.data, planSessionId: id }),
        });
        if (!saved) throw new Error("Expected the saved run.");
        live.set(saved.id, saved);
        claimsByRecord.set(saved.id, 1);
        pairs.set(sample, saved);
        continue;
      }
      sessionIds.set(sample, id);
    }
    // The sample's session already has another result, so the unplanned run
    // logged for it stays its match.
    if (
      link?.matched &&
      linked?.data.kind === "run" &&
      linked.data.unplanned &&
      !sessionIds.has(sample)
    )
      continue;
    // Before the plan's start date the tag names a session Week doesn't
    // show, so this sample's own import and an exact earlier match stay.
    if (
      available &&
      !assignable &&
      (!link?.matched ||
        (uniqueSample &&
          linked?.data.kind === "run" &&
          matchesMetrics(linked.data)))
    )
      continue;
    if (link?.matched) {
      // A distance-only match did not identify this planned run. Keep the
      // earlier entry and give the sample its own result and ledger link.
      links.delete(sample);
      releaseClaim(link.recordId);
      replacedLinks.add(sample);
    } else if (link && linked?.data.kind === "run" && !linked.data.unplanned) {
      const saved = await change.save({
        operationId: crypto.randomUUID(),
        id: linked.id,
        revision: linked.revision,
        data: plannedFor(linked.id, { ...linked.data, unplanned: true }),
      });
      if (!saved) throw new Error("Expected the saved run.");
      live.set(saved.id, saved);
      // Keep the prior revision for an owner-edited run so later metadata
      // cannot turn this classification update into permission to merge it.
      const replacement = {
        ...link,
        revision: edited ? link.revision : saved.revision,
      };
      links.set(sample, replacement);
      moved.set(sample, replacement);
    }
  }
  const unlinked = sentRuns.filter(({ start }) => {
    const sample = runKey(start);
    return !links.has(sample) && !taggedRuns.has(sample);
  });
  for (const date of new Set(unlinked.map((r) => r.date))) {
    const held = movable
      .map((l) => moved.get(l.sample) ?? l)
      .filter((l) => l.date === date && !taggedRuns.has(l.sample));
    const candidates = entered.filter(
      (r) =>
        r.data.kind === "run" &&
        live.has(r.id) &&
        r.data.date === date &&
        (!claimsByRecord.has(r.id) || held.some((l) => l.recordId === r.id)),
    );
    const today = unlinked.filter((r) => r.date === date);
    const result = assignRuns(
      [
        ...held.map((l) => ({
          distanceKm: l.distanceKm ?? 0,
          minutes: l.minutes ?? 0,
        })),
        ...today,
      ],
      candidates.map((r) => ({
        distanceKm: r.data.kind === "run" ? r.data.distanceKm : 0,
        minutes: r.data.kind === "run" ? r.data.minutes : 0,
        classified: classified(live.get(r.id)?.data ?? r.data),
      })),
      held.map((l) => {
        const index = candidates.findIndex((r) => r.id === l.recordId);
        return index >= 0 ? index : null;
      }),
      (run, record) =>
        record.classified ? sameActivity(run, record) : sameRun(run, record),
    );
    for (const [i, l] of held.entries()) {
      const j = result[i];
      const record = j === null || j === undefined ? undefined : candidates[j];
      if (record) {
        if (record.id !== l.recordId)
          moved.set(l.sample, {
            ...l,
            recordId: record.id,
            revision: record.revision,
          });
        continue;
      }
      // A closer match took this run's entry: save the Health run itself.
      const saved = await change.save(
        createdRun(
          runSchema.parse({
            kind: "run",
            date: l.date,
            minutes: l.minutes,
            distanceKm: Math.round((l.distanceKm ?? 0) * 1000) / 1000,
            notes: "Apple Health",
            ...(ambiguousRunDate(l.date) || runSessionsDone(l.date)
              ? { unplanned: true }
              : {}),
          }),
          l.sample.slice(runKey("").length),
        ),
      );
      if (!saved) throw new Error("Expected the saved run.");
      live.set(saved.id, saved);
      savedRuns++;
      displaced.add(l.sample);
      moved.set(l.sample, {
        ...l,
        recordId: saved.id,
        matched: false,
        revision: saved.revision,
      });
    }
    today.forEach((run, k) => {
      const j = result[held.length + k];
      const record = j === null || j === undefined ? undefined : candidates[j];
      if (record) pairs.set(runKey(run.start), record);
    });
  }
  for (const run of sentRuns) {
    const sample = runKey(run.start);
    const link = links.get(sample);
    if (link && displaced.has(sample)) {
      runs.push({ date: run.date, start: run.start, status: "added" });
      decisions.set(sample, { result: "added", code: "new" });
      continue;
    }
    if (link) {
      runs.push({
        date: run.date,
        start: run.start,
        status: "kept",
        reason: decided(link, "run"),
      });
      decisions.set(sample, earlier(link));
      continue;
    }
    const existing = pairs.get(sample);
    if (existing) {
      runs.push({
        date: run.date,
        start: run.start,
        status: "kept",
        reason: reasons.run,
      });
      decisions.set(sample, { result: "kept", code: "matched_existing" });
      added.push({
        sample,
        recordId: existing.id,
        date: run.date,
        matched: true,
        revision: existing.revision,
        distanceKm: run.distanceKm,
        minutes: run.minutes,
        planSessionId: taggedRuns.get(sample)?.id ?? null,
      });
      continue;
    }
    const planSessionId = sessionIds.get(sample);
    const unplanned =
      !planSessionId &&
      (taggedRuns.has(sample) ||
        ambiguousRunDate(run.date) ||
        runSessionsDone(run.date));
    const saved = await change.save(
      createdRun(
        runSchema.parse({
          kind: "run",
          date: run.date,
          minutes: run.minutes,
          distanceKm: Math.round(run.distanceKm * 1000) / 1000,
          notes: "Apple Health",
          ...(planSessionId ? { planSessionId } : {}),
          ...(unplanned ? { unplanned: true } : {}),
        }),
        run.start,
      ),
    );
    if (!saved) throw new Error("Expected the saved run.");
    live.set(saved.id, saved);
    savedRuns++;
    runs.push({ date: run.date, start: run.start, status: "added" });
    decisions.set(sample, { result: "added", code: "new" });
    const savedLink = {
      sample,
      recordId: saved.id,
      date: run.date,
      matched: false,
      revision: saved.revision,
      distanceKm: run.distanceKm,
      minutes: run.minutes,
      planSessionId: taggedRuns.get(sample)?.id ?? null,
    };
    if (replacedLinks.has(sample)) moved.set(sample, savedLink);
    else added.push(savedLink);
  }
  // A walk stays out of the plan. It matches a run logged in Fitness when
  // both have about the same distance and duration, as when a run was
  // recorded on the Watch as a walk. The match keeps no measurements, so it
  // never moves to another run. A walk the owner changed to a run keeps its link.
  // The logged runs this import matched, or moved an earlier match to.
  const matchedRuns = new Set([
    ...[...pairs.values()].map(({ id }) => id),
    ...[...moved.values()].map(({ recordId }) => recordId),
  ]);
  for (const walk of samples.runs.filter((run) => run.walk)) {
    const sample = runKey(walk.start);
    const link = links.get(sample);
    if (link) {
      decisions.set(sample, earlier(link));
      continue;
    }
    const logged = entered.find(
      ({ id, data }) =>
        data.kind === "run" &&
        live.has(id) &&
        data.date === walk.date &&
        !claimsByRecord.has(id) &&
        !matchedRuns.has(id) &&
        sameActivity(data, walk),
    );
    if (logged) {
      matchedRuns.add(logged.id);
      decisions.set(sample, { result: "kept", code: "matched_existing" });
      added.push({
        sample,
        recordId: logged.id,
        date: walk.date,
        matched: true,
        revision: logged.revision,
        distanceKm: null,
        minutes: null,
        planSessionId: null,
      });
      continue;
    }
    const saved = await change.save(
      createdRun(
        runSchema.parse({
          kind: "run",
          activity: "walk",
          date: walk.date,
          minutes: walk.minutes,
          distanceKm: Math.round(walk.distanceKm * 1000) / 1000,
          notes: "Apple Health",
        }),
        walk.start,
      ),
    );
    if (!saved) throw new Error("Expected the saved walk.");
    live.set(saved.id, saved);
    decisions.set(sample, { result: "added", code: "new" });
    added.push({
      sample,
      recordId: saved.id,
      date: walk.date,
      matched: false,
      revision: saved.revision,
      distanceKm: walk.distanceKm,
      minutes: walk.minutes,
      planSessionId: null,
    });
  }
  // The runs this import's links leave or reach: only their summaries can change.
  const touched = [
    ...new Set([
      ...samples.runs.map((run) => runKey(run.start)),
      ...moved.keys(),
    ]),
  ];
  const before = await change.links(touched);
  await change.relink([...moved.values()]);
  await change.link(added);
  await attachRunDetails(change, samples.runs, touched, before, live);
  return { weights, runs, savedRuns, decisions };
}

/**
 * Stores what Health recorded during each run by its sample, once the
 * import has written its links, while the sample is linked to a live run:
 * one this import saved, one an earlier sync saved, or an entered run it
 * matched. Details follow their sample when a closer match or a plan tag
 * moves it, and go when its run is removed. Each run then gets the summary
 * of its sample's details without a new revision, so owner edits, sample
 * links and assistant receipts keep the revision they name. Fitness stores
 * details from records contract 11, so a sync sends them again once it
 * does. Until Fitness stores records contract 18, it leaves out the
 * workout's total distance, which that contract adds.
 */
async function attachRunDetails(
  change: HealthChange,
  runs: ReturnType<typeof readHealthExport>["runs"],
  touched: string[],
  before: Map<string, HealthLink>,
  live: Map<string, RecordEntry>,
) {
  if (!runs.length) return;
  const contract = await change.contract();
  if (contract < runDetailsContract) return;
  const links = await change.links(touched);
  for (const run of runs) {
    const link = links.get(runKey(run.start));
    if (run.details === undefined || !link) continue;
    if (live.get(link.recordId)?.data.kind !== "run") continue;
    await change.storeRunDetails(
      link.sample,
      runDetailsFor(contract, run.details),
    );
  }
  await change.dropUnlinkedRunDetails();
  const affected = new Set(
    [...before.values(), ...links.values()].map((link) => link.recordId),
  );
  const refreshed = await change.refreshRunSummaries(
    [...affected].flatMap((id) => live.get(id) ?? []),
  );
  for (const record of refreshed) live.set(record.id, record);
}

/**
 * Saves new weigh-ins and runs from one Health export.
 *
 * Connections with read access get each sample's outcome; write-only
 * connections get the counts they sent, so the reply does not show what the
 * account holds.
 */
export async function importHealth(
  owner: string,
  access: AgentAccess,
  body: unknown,
): Promise<HealthImportReply> {
  return changeHealth(owner, async (change) => {
    const records = await change.records();
    const samples = readHealthExport(body, timezoneOf(records));
    const { weights, runs, savedRuns } = await decide(change, records, samples);
    // Dates and skips depend on the account timezone, so a write-only
    // connection gets only counts taken from its own payload.
    if (!access.read) return { received: samples.sent };
    return {
      added: {
        weights: weights.filter((w) => w.status === "added").length,
        // Includes earlier runs saved after a closer match took their entry.
        runs: savedRuns,
      },
      weights,
      runs,
      skipped: samples.skipped,
      ignored: samples.ignored,
    };
  });
}

/** A backfill grouped its days in another timezone. Nothing was saved. */
class TimezoneChanged extends Error {
  constructor(readonly accountTimezone: string) {
    super(
      "The account timezone changed. Group the samples by day in the account timezone and send them again.",
    );
  }
}

function deviceOutcomes(
  entries: DeviceEntry[],
  decisions: Map<string, Decision>,
): DeviceReply["outcomes"] {
  return entries.flatMap((entry): DeviceReply["outcomes"] => {
    const base = { ref: entry.ref, type: entry.type };
    if (entry.skip) return [{ ...base, result: "skipped", code: entry.skip }];
    if (entry.duplicate)
      return [{ ...base, result: "kept", code: "duplicate_in_request" }];
    const key = entry.at
      ? (entry.type === "weight" ? weightKey : runKey)(entry.at)
      : null;
    const decision = key ? decisions.get(key) : undefined;
    // A missing decision leaves the ref without an outcome, which the reply
    // check reports.
    return decision ? [{ ...base, ...decision }] : [];
  });
}

/**
 * Saves weigh-ins and runs from a device sync request and replies with one
 * outcome per ref. A backfill that names another timezone than the
 * account's fails before anything is saved. `now` fixes the clock in tests.
 */
async function importDeviceHealth(
  key: DeviceKeyClaims,
  body: unknown,
  now = new Date(),
): Promise<DeviceReply> {
  return changeHealth(key.owner, async (change) => {
    // Held until commit, so a disconnect or replacement that has not
    // happened yet waits, and one that has stops this import.
    if (!(await change.holdDeviceKey(key))) throw new DeviceKeyInactive();
    const records = await change.records();
    const timezone = timezoneOf(records);
    const samples = readDeviceExport(body, timezone, localDate(timezone, now));
    if (
      samples.expectedTimezone !== null &&
      samples.expectedTimezone !== timezone
    )
      throw new TimezoneChanged(timezone);
    const { decisions } = await decide(change, records, samples);
    const reply: DeviceReply = {
      kind: "device",
      accountTimezone: timezone,
      outcomes: deviceOutcomes(samples.entries, decisions),
      ...((await change.contract()) >= runDetailsContract
        ? { runDetails: true as const }
        : {}),
    };
    // Checked before the import commits, so a reply that cannot account for
    // every ref saves nothing.
    checkDeviceReply(samples.entries, reply);
    return reply;
  });
}

const noStore = { "Cache-Control": "no-store" };
function json(value: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json(value, { status, headers: { ...noStore, ...headers } });
}

/** Reads the body up to the size limit, stopping as soon as it is exceeded. */
export function readImportBody(request: Request) {
  return readBodyUpTo(request, healthImportLimits.bytes);
}

const challenge = { "WWW-Authenticate": `Bearer error="invalid_token"` };
function failure(error: string, code: ApiErrorCode, status: number) {
  return json({ error, code }, status, status === 401 ? challenge : {});
}

/** The device key stopped being its installation's active key. Nothing was saved. */
class DeviceKeyInactive extends Error {}

/** A device sync request: strict parsing and one outcome per ref. */
async function deviceImport(
  key: DeviceKeyClaims,
  request: Request,
  now?: Date,
) {
  const text = await readImportBody(request);
  if (text === null)
    return failure(
      "Send up to 4 MB per request. Split the samples across requests.",
      "payload_too_large",
      413,
    );
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return failure("Send the request as JSON.", "invalid_device_request", 400);
  }
  try {
    return json(await importDeviceHealth(key, body, now));
  } catch (error) {
    if (error instanceof HealthImportError)
      return failure(
        error.message,
        error.code ?? "invalid_device_request",
        400,
      );
    if (error instanceof StoreRuleError)
      return failure(error.message, "invalid_device_request", 400);
    if (error instanceof DeviceKeyInactive)
      return failure(
        "This device key is no longer valid. Connect the iPhone again.",
        "key_invalid",
        401,
      );
    if (error instanceof TimezoneChanged)
      return json(
        {
          error: error.message,
          code: "timezone_changed",
          accountTimezone: error.accountTimezone,
        },
        409,
      );
    if (error instanceof BatchConflict)
      return failure(
        "An entry changed while saving. Send the samples again.",
        "import_conflict",
        409,
      );
    // As the records API replies: builds update, with only the message
    // earlier builds show, and a database without a contract is unavailable.
    if (error instanceof ReaderOutdated)
      return json({ error: appOutdatedMessage }, 426);
    if (error instanceof ContractUnavailable)
      return failure(error.message, "server_error", 503);
    console.error("fitness.health.device_import_failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return failure(
      "The import could not be saved. Try again.",
      "server_error",
      500,
    );
  }
}

/**
 * POST /api/health/import: one Health export per request, authorized by an
 * API key. Device keys get the device reply; `options.now` fixes the clock
 * for their requests in tests.
 */
export async function handleHealthImport(
  request: Request,
  options: { now?: Date } = {},
) {
  const agent = await authenticateImport(request);
  if (agent.kind === "failed") {
    const { status, error, code } = agent.failure;
    return json(
      code ? { error, code } : { error },
      status,
      status === 401 ? challenge : {},
    );
  }
  if (agent.kind === "device")
    return deviceImport(agent.key, request, options.now);
  if (!agent.access.write)
    return json(
      { error: `Use an API key with ${agentScopes.write} access.` },
      403,
    );
  const text = await readImportBody(request);
  if (text === null)
    return json(
      {
        error:
          "Send up to 4 MB per request. Turn on Batch Requests in Health Auto Export, or sync a shorter date range.",
      },
      413,
    );
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Send the export as JSON." }, 400);
  }
  try {
    return json(await importHealth(agent.owner, agent.access, body));
  } catch (error) {
    if (error instanceof HealthImportError || error instanceof StoreRuleError)
      return json({ error: error.message }, 400);
    if (error instanceof BatchConflict)
      return json(
        { error: "An entry changed while saving. Send the export again." },
        409,
      );
    // This deployment is older than the records Fitness stores, or the
    // database holds no contract: nothing was saved, so send it again later.
    if (error instanceof ContractAhead || error instanceof ContractUnavailable)
      return json({ error: error.message }, 503);
    console.error("fitness.health.import_failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return json({ error: "The import could not be saved. Try again." }, 500);
  }
}
