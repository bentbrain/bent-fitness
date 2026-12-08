import type { StoredRunDetails } from "@bent/fitness-contracts/run-details";
import { useEffect, useState } from "react";
import type { ShareRouteQuery } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";

export type RunDetailsLoad =
  | { key: string; state: "loading" }
  | { key: string; state: "ready"; details: StoredRunDetails }
  | { key: string; state: "none" }
  | { key: string; state: "failed" };

/** The run's details from Fitness, loaded again when they change. */
export function useRunDetails(runId: string, version: number | undefined) {
  const { api } = useConfiguredAccount();
  const [attempt, setAttempt] = useState(0);
  const key = `${runId}:${version ?? "none"}:${attempt}`;
  const [load, setLoad] = useState<RunDetailsLoad>({ key, state: "loading" });
  useEffect(() => {
    if (version === undefined) {
      setLoad({ key, state: "none" });
      return;
    }
    let live = true;
    setLoad({ key, state: "loading" });
    api.loadRunDetails(runId).then(
      (details) => {
        if (live) setLoad(details ? { key, state: "ready", details } : { key, state: "none" });
      },
      () => {
        if (live) setLoad({ key, state: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [api, runId, version, key]);
  return {
    load: load.key === key ? load : ({ key, state: "loading" } as const),
    retry: () => setAttempt((value) => value + 1),
  };
}

/**
 * The distance Apple Health measured, from the splits or the series, so the
 * route matches the workout these details came from even when the run in
 * Fitness was logged with another distance. Without either, the route
 * matches on the run's own distance.
 */
function healthMetres(details: StoredRunDetails["details"]) {
  const splits = details.splits.reduce((total, split) => total + split.metres, 0);
  const series = details.series.reduce((most, point) => Math.max(most, point.m ?? 0), 0);
  const metres = Math.max(splits, series);
  return metres > 0 ? metres : undefined;
}

/** How the native route views find the run's workout in Apple Health. */
export function routeQuery(stored: StoredRunDetails, distanceKm: number): ShareRouteQuery {
  return {
    startedAt: Date.parse(stored.start),
    seconds: stored.details.movingSeconds,
    metres: healthMetres(stored.details) ?? (distanceKm > 0 ? distanceKm * 1000 : undefined),
  };
}
