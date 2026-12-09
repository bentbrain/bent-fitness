import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import {
  localDate,
  planlessContract,
  settingsId,
} from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  displayUnits,
  experienceChoices,
  noTemplatesText,
  parseAge,
  planSummary,
  profileError,
  savedProfile,
  setupCopy,
  startingProfile,
} from "@bent/fitness-contracts/onboarding";
import {
  atGym,
  setupEquipment,
  profileOnly,
  rankTemplates,
  setupDays,
  templatePlan,
  withEquipment,
  withGym,
} from "@bent/fitness-contracts/templates";
import { equipmentNames } from "@bent/fitness-contracts/catalogue";
import { Checkbox } from "@bent/ui/sdk/field";
import type { SetupProfile } from "@bent/fitness-contracts/templates";
import { repeatingWeek } from "@bent/fitness-contracts/repeating-week";
import { cn } from "@bent/ui/utils";
import type { Sync } from "../sync";
import {
  ChoiceField,
  rowFieldClass,
  rowSentenceClass,
  TextField,
} from "./fields";
import { BuildWeek, SetupError } from "./onboarding-build";
import { RepeatingWeek } from "./repeating-week";
import { Badge } from "./ui/badge";
import { Page, PageHeader, PageTitle } from "./ui/page";
import { ActionRow, plainLinkClass } from "./ui/public-page";
import { SettingsCard, SettingsGroup, SettingsRow } from "./ui/settings-list";

type Step = "profile" | "choose" | "templates" | "build";

/** A row's segmented choices, compact enough to sit beside their label. */
const rowSegmentsClass =
  "w-full min-[480px]:w-auto [&_.bent-segment]:min-h-9 [&_.bent-segment]:flex-none [&_.bent-segment]:py-1.5 [&_.bent-segment]:text-meta";

/**
 * Sets up an account's plan: the person's details, then a template, an
 * assistant's proposal or a week they build. Nothing goes on the week
 * until they choose a plan. `saved` is a profile saved earlier without a
 * plan, which an assistant reads while it plans.
 */
export function Onboarding({
  sync,
  assistantAvailable,
  betaOpen,
  saved,
}: {
  sync: Sync;
  assistantAvailable: boolean;
  betaOpen: boolean;
  saved?: { settings: Settings; revision: number };
}) {
  const navigate = useNavigate();
  const [timezone] = useState(
    () =>
      saved?.settings.timezone ??
      Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const today = localDate(timezone);
  const [profile, setProfile] = useState<SetupProfile>(() =>
    saved ? savedProfile(saved.settings) : startingProfile(),
  );
  const [ageText, setAgeText] = useState(() =>
    profile.age === null ? "" : String(profile.age),
  );
  const [step, setStep] = useState<Step>(saved ? "choose" : "profile");
  const [error, setError] = useState("");
  // The assistant saves a profile with an empty week, from records contract 13.
  const assistant =
    assistantAvailable && sync.storedContract >= planlessContract;
  // Onboarding opens again when the saved profile changes, so the draft
  // always starts from the profile and revision it saves over.
  const revision = saved?.revision ?? 0;

  function change(next: Partial<SetupProfile>) {
    setProfile((current) => ({ ...current, ...next }));
    setError("");
  }

  function go(next: Step) {
    setError("");
    setStep(next);
  }

  /** Saves the chosen plan and opens the week. */
  function save(plan: Settings | null) {
    if (!plan) {
      setError(profileError(profile) || setupCopy.goalError);
      return;
    }
    setError("");
    if (!sync.put(plan, settingsId, revision)) return;
    void navigate({ to: "/", search: {} });
  }

  /** Saves the profile with an empty week and opens assistant setup. */
  function planWithAssistant() {
    const settings = profileOnly(profile, timezone, today, saved?.settings);
    if (!settings) {
      setError(profileError(profile) || setupCopy.goalError);
      return;
    }
    if (!sync.put(settings, settingsId, revision)) return;
    void navigate({ to: "/setup-assistant", search: {} });
  }

  return (
    <Page className="gap-6" data-feedback-private>
      <PageHeader>
        <PageTitle ket="nudge">
          {step === "profile"
            ? setupCopy.title
            : step === "choose"
              ? setupCopy.choose.title
              : step === "templates"
                ? setupCopy.templates.title
                : setupCopy.build.title}
        </PageTitle>
      </PageHeader>
      {step === "profile" && (
        <ProfileStep
          profile={profile}
          contract={sync.storedContract}
          ageText={ageText}
          timezone={timezone}
          error={error}
          onChange={change}
          onAgeText={(text) => {
            setAgeText(text);
            change({ age: parseAge(text) });
          }}
          onContinue={() => {
            const problem = profileError(profile);
            if (problem) setError(problem);
            else go("choose");
          }}
        />
      )}
      {step === "choose" && (
        <div className="grid max-w-3xl gap-3">
          <PathCard
            primary
            title={setupCopy.choose.template.title}
            body={setupCopy.choose.template.body}
            onClick={() => go("templates")}
          />
          {assistant && (
            <PathCard
              title={setupCopy.choose.assistant.title}
              body={setupCopy.choose.assistant.body}
              onClick={planWithAssistant}
            />
          )}
          <PathCard
            title={setupCopy.choose.manual.title}
            body={setupCopy.choose.manual.body}
            onClick={() => go("build")}
          />
          {error && <SetupError>{error}</SetupError>}
          <p className="m-0 max-w-prose text-meta text-muted-foreground">
            {setupCopy.choose.note}
          </p>
          <Button
            className={cn(plainLinkClass, "justify-self-start")}
            onClick={() => go("profile")}
          >
            {setupCopy.choose.back}
          </Button>
        </div>
      )}
      {step === "templates" && (
        <TemplatesStep
          profile={profile}
          contract={sync.storedContract}
          timezone={timezone}
          today={today}
          saved={saved?.settings}
          error={error}
          onUse={save}
          onBack={() => go("choose")}
        />
      )}
      {step === "build" && (
        <BuildWeek
          profile={profile}
          contract={sync.storedContract}
          timezone={timezone}
          today={today}
          saved={saved?.settings}
          onSave={save}
          onBack={() => go("choose")}
        />
      )}
      {betaOpen && step === "profile" && (
        <Button
          className={cn(plainLinkClass, "justify-self-start")}
          render={<Link to="/beta" />}
        >
          Join the iPhone beta
        </Button>
      )}
    </Page>
  );
}

function ProfileStep({
  profile,
  contract,
  ageText,
  timezone,
  error,
  onChange,
  onAgeText,
  onContinue,
}: {
  profile: SetupProfile;
  contract: number;
  ageText: string;
  timezone: string;
  error: string;
  onChange: (next: Partial<SetupProfile>) => void;
  onAgeText: (text: string) => void;
  onContinue: () => void;
}) {
  return (
    <form
      className="grid max-w-3xl gap-6"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
    >
      <SettingsGroup id="profile" title={setupCopy.profile}>
        <SettingsCard>
          <SettingsRow>
            <TextField
              layout="row"
              className={rowSentenceClass}
              label={setupCopy.goal}
              placeholder={setupCopy.goalPlaceholder}
              value={profile.goal}
              onValueChange={(value) => onChange({ goal: value })}
              maxLength={160}
              keepFilled
            />
          </SettingsRow>
          <SettingsRow>
            <TextField
              layout="row"
              label={setupCopy.age}
              inputMode="numeric"
              value={ageText}
              onValueChange={onAgeText}
              maxLength={3}
              accepts={(value) => /^\d+$/.test(value)}
            />
          </SettingsRow>
          <SettingsRow>
            <ChoiceField
              className={rowFieldClass}
              segmentsClassName={rowSegmentsClass}
              label={setupCopy.experience}
              items={experienceChoices}
              value={profile.experience}
              onValueChange={(value) => {
                const next = experienceChoices.find((c) => c.value === value);
                if (next) onChange({ experience: next.value });
              }}
            />
          </SettingsRow>
          <SettingsRow>
            <ChoiceField
              className={rowFieldClass}
              segmentsClassName={rowSegmentsClass}
              label={setupCopy.days}
              items={setupDays.map((days) => ({
                value: String(days),
                label: String(days),
              }))}
              value={String(profile.days)}
              onValueChange={(value) => {
                const days = Number(value);
                if (setupDays.some((choice) => choice === days))
                  onChange({ days });
              }}
            />
          </SettingsRow>
          <SettingsRow className="px-4 py-3">
            <fieldset className="m-0 grid gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-[0.9375rem]">
                {setupCopy.equipment}
              </legend>
              <div className="grid gap-x-4 min-[480px]:grid-cols-2">
                {setupEquipment(contract).map((item) => (
                  <Checkbox
                    key={item}
                    label={equipmentNames[item]}
                    checked={profile.equipment.includes(item)}
                    onCheckedChange={(on) =>
                      onChange({
                        equipment: withEquipment(profile.equipment, item, on),
                      })
                    }
                  />
                ))}
              </div>
              <Checkbox
                className="items-start py-2"
                label={
                  <span className="grid gap-0.5">
                    <span>{setupCopy.gym}</span>
                    <span className="text-meta text-muted-foreground">
                      {setupCopy.gymDescription}
                    </span>
                  </span>
                }
                checked={atGym(profile.equipment)}
                onCheckedChange={(on) =>
                  onChange({ equipment: withGym(profile.equipment, on) })
                }
              />
            </fieldset>
          </SettingsRow>
          <SettingsRow>
            <ChoiceField
              className={rowFieldClass}
              segmentsClassName={rowSegmentsClass}
              label={setupCopy.units}
              items={displayUnits}
              value={profile.units}
              onValueChange={(value) => {
                if (value === "kg" || value === "lb")
                  onChange({ units: value });
              }}
            />
          </SettingsRow>
          <SettingsRow className="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5 text-[0.9375rem]">
            <span>Timezone</span>
            <span className="font-mono text-muted-foreground">{timezone}</span>
          </SettingsRow>
        </SettingsCard>
        {error && <SetupError>{error}</SetupError>}
      </SettingsGroup>
      <ActionRow>
        <Button appearance="primary" type="submit">
          {setupCopy.continue}
        </Button>
      </ActionRow>
    </form>
  );
}

/** One way to set up a plan, as a large button. */
function PathCard({
  title,
  body,
  primary = false,
  onClick,
}: {
  title: string;
  body: string;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      data-slot="setup-path"
      onClick={onClick}
      className={cn(
        "grid w-full cursor-pointer justify-items-start gap-1 rounded-2xl border-[1.5px] p-5 text-start transition-colors",
        primary
          ? "border-ink bg-ink text-ink-foreground hover:bg-ink-hover"
          : "border-ink bg-card text-foreground hover:bg-muted dark:border-border-strong",
      )}
    >
      <span className="text-card-title font-bold">{title}</span>
      <span
        className={cn(
          "text-meta font-normal",
          primary ? "text-ink-muted" : "text-muted-foreground",
        )}
      >
        {body}
      </span>
    </Button>
  );
}

/** How many ranked templates show before Show all templates. */
const shownTemplates = 3;

function TemplatesStep({
  profile,
  contract,
  timezone,
  today,
  saved,
  error,
  onUse,
  onBack,
}: {
  profile: SetupProfile;
  contract: number;
  timezone: string;
  today: string;
  saved: Settings | undefined;
  error: string;
  onUse: (plan: Settings | null) => void;
  onBack: () => void;
}) {
  const [all, setAll] = useState(false);
  const ranked = rankTemplates(profile, contract);
  const shown = all ? ranked : ranked.slice(0, shownTemplates);
  return (
    <div className="grid gap-4">
      {ranked.length === 0 && (
        <p className="m-0 text-muted-foreground">{noTemplatesText(profile)}</p>
      )}
      <ol className="m-0 grid list-none gap-3 p-0 lg:grid-cols-2">
        {shown.map((template, index) => {
          const plan = templatePlan(template, profile, timezone, today, saved);
          if (!plan) return null;
          const summary = planSummary(plan);
          return (
            <li
              key={template.id}
              data-slot="setup-template"
              className={cn(
                "grid content-start gap-3 rounded-2xl border bg-card p-4",
                index === 0
                  ? "border-[1.5px] border-ink shadow-[0_0_0_3px_var(--volt)] dark:border-volt"
                  : "border-border",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-card-title">{template.name}</h2>
                {index === 0 && (
                  <Badge variant="volt">{setupCopy.templates.best}</Badge>
                )}
              </div>
              <RepeatingWeek days={repeatingWeek(plan)} />
              <p className="m-0 text-meta text-muted-foreground">
                {template.description}
              </p>
              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-meta">
                {[
                  { term: "Strength", value: summary.strength },
                  { term: "Runs", value: summary.runs },
                  { term: "Session", value: summary.session },
                  { term: "Food", value: summary.food },
                ].map(({ term, value }) =>
                  value ? (
                    <div key={term} className="contents">
                      <dt className="text-muted-foreground">{term}</dt>
                      <dd className="m-0">{value}</dd>
                    </div>
                  ) : null,
                )}
              </dl>
              {summary.introduction && (
                <p className="m-0 text-meta text-muted-foreground">
                  {summary.introduction}
                </p>
              )}
              <Button
                appearance={index === 0 ? "primary" : "outline"}
                className="justify-self-start"
                aria-label={`${setupCopy.templates.use}: ${template.name}`}
                onClick={() => onUse(plan)}
              >
                {setupCopy.templates.use}
              </Button>
            </li>
          );
        })}
      </ol>
      {error && <SetupError>{error}</SetupError>}
      <div className="flex flex-wrap gap-2">
        {!all && ranked.length > shownTemplates && (
          <Button appearance="outline" onClick={() => setAll(true)}>
            {setupCopy.templates.more}
          </Button>
        )}
        <Button className={plainLinkClass} onClick={onBack}>
          {setupCopy.templates.back}
        </Button>
      </div>
    </div>
  );
}
