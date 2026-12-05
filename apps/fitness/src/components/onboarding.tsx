import { useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import {
  defaultSettings,
  localDate,
  settingsId,
} from "@bent/fitness-contracts/domain";
import {
  displayUnits,
  firstPlan,
  planSummary,
  setupCopy,
} from "@bent/fitness-contracts/onboarding";
import type { Sync } from "../sync";
import { cn } from "@bent/ui/utils";
import {
  ChoiceField,
  rowFieldClass,
  rowSentenceClass,
  TextField,
} from "./fields";
import { repeatingWeek } from "@bent/fitness-contracts/repeating-week";
import { RepeatingWeek } from "./repeating-week";
import { Page, PageHeader, PageTitle } from "./ui/page";
import { ActionRow, plainLinkClass } from "./ui/public-page";
import { SettingsCard, SettingsGroup, SettingsRow } from "./ui/settings-list";

export function Onboarding({
  sync,
  assistantAvailable,
  betaOpen,
}: {
  sync: Sync;
  assistantAvailable: boolean;
  betaOpen: boolean;
}) {
  const navigate = useNavigate();
  const fromAssistantSetup = useLocation({
    select: (location) => location.pathname === "/setup-assistant",
  });
  const [timezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [starter] = useState(() =>
    defaultSettings(localDate(timezone), timezone),
  );
  const [goal, setGoal] = useState(starter.goal);
  const [units, setUnits] = useState(starter.units);
  const [error, setError] = useState("");
  const summary = planSummary(starter);

  function save(assistant: boolean) {
    const plan = firstPlan(timezone, goal, units);
    if (!plan) {
      setError(setupCopy.goalError);
      return;
    }
    setError("");
    if (!sync.put(plan, settingsId, 0)) return;
    if (assistant) void navigate({ to: "/setup-assistant", search: {} });
    else if (fromAssistantSetup) void navigate({ to: "/", search: {} });
  }

  return (
    <Page className="gap-6" data-feedback-private>
      <PageHeader>
        <PageTitle ket="nudge">{setupCopy.title}</PageTitle>
      </PageHeader>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 lg:items-start">
        <SettingsGroup id="profile" title={setupCopy.profile}>
          <SettingsCard>
            <SettingsRow>
              <TextField
                layout="row"
                className={rowSentenceClass}
                label={setupCopy.goal}
                value={goal}
                onValueChange={(value) => {
                  setGoal(value);
                  setError("");
                }}
                maxLength={160}
                keepFilled
              />
            </SettingsRow>
            <SettingsRow>
              <ChoiceField
                className={rowFieldClass}
                segmentsClassName="w-full min-[480px]:w-auto [&_.bent-segment]:min-h-9 [&_.bent-segment]:flex-none [&_.bent-segment]:py-1.5 [&_.bent-segment]:text-meta"
                label={setupCopy.units}
                items={displayUnits}
                value={units}
                onValueChange={(value) => {
                  if (value === "kg" || value === "lb") setUnits(value);
                }}
              />
            </SettingsRow>
            <SettingsRow className="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5 text-[0.9375rem]">
              <span>Timezone</span>
              <span className="font-mono text-muted-foreground">
                {timezone}
              </span>
            </SettingsRow>
          </SettingsCard>
          {error && (
            <p
              role="alert"
              className="m-0 rounded-lg border border-missed-border bg-missed-soft px-4 py-3 text-missed-soft-foreground"
            >
              {error}
            </p>
          )}
        </SettingsGroup>
        <SettingsGroup id="starter" title={setupCopy.starter}>
          <SettingsCard>
            <SettingsRow className="p-3.5">
              <RepeatingWeek days={repeatingWeek(starter)} />
            </SettingsRow>
            {[
              { term: "Strength", value: summary.strength },
              { term: "Runs", value: summary.runs },
              { term: "Food", value: summary.food },
            ].map(({ term, value }) => (
              <SettingsRow
                key={term}
                className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5 text-[0.9375rem]"
              >
                <span>{term}</span>
                <span className="text-end text-muted-foreground">{value}</span>
              </SettingsRow>
            ))}
          </SettingsCard>
          <p className="m-0 text-meta text-muted-foreground">
            {setupCopy.starterDescription} {summary.introduction}
          </p>
        </SettingsGroup>
      </div>
      <div className="grid gap-2">
        <ActionRow>
          <Button appearance="primary" onClick={() => save(false)}>
            {setupCopy.save}
          </Button>
          {assistantAvailable && (
            <Button appearance="outline" onClick={() => save(true)}>
              {setupCopy.assistant}
            </Button>
          )}
        </ActionRow>
        {assistantAvailable && (
          <p className="m-0 max-w-prose text-meta text-muted-foreground">
            {setupCopy.assistantDescription}
          </p>
        )}
        {betaOpen && (
          <Button
            className={cn(plainLinkClass, "justify-self-start")}
            render={<Link to="/beta" />}
          >
            Join the iPhone beta
          </Button>
        )}
      </div>
    </Page>
  );
}
