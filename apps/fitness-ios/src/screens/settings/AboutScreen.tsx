import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState, RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Screen } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText, Eyebrow } from "../../ui/Text";
import { TotalsRing } from "../../ui/TotalsRing";
import { MotionDemos } from "./MotionDemos";

const states: { state: PlanState; shape: string; added?: boolean }[] = [
  { state: "planned", shape: "Empty circle" },
  { state: "inProgress", shape: "Dashed circle that turns slowly" },
  { state: "done", shape: "Circle with a dot" },
  { state: "notRecorded", shape: "Circle struck through" },
  { state: "skipped", shape: "Circle with a bar" },
  { state: "rest", shape: "Short dash" },
  { state: "done", shape: "Plus at the top right, on any state", added: true },
];

/** A sample week's strength: two planned sessions done, one still planned. */
const sampleRing: RingSegment[] = [
  { kind: "a", state: "done" },
  { kind: "b", state: "done" },
  { kind: "a", state: "planned" },
];

function Section({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  return (
    <View className="gap-2" testID={testID}>
      <Eyebrow accessibilityRole="header" className="px-4">
        {title}
      </Eyebrow>
      {children}
    </View>
  );
}

/**
 * About: the status circles and what each shape means, the session colours
 * and the totals ring, and the app's motions with live demos.
 */
export function AboutScreen() {
  const { settings } = useConfiguredAccount();
  const sessions: { kind: SessionKind; name: string }[] = [
    ...settings.routines
      .slice(0, 3)
      .map((routine) => ({ kind: sessionKindOf(settings, { type: "strength", routine }), name: routine.name })),
    { kind: "run", name: "Run" },
    { kind: "other", name: "Other" },
  ];
  const version = [nativeApplicationVersion, nativeBuildVersion ? `(${nativeBuildVersion})` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <Screen testID="screen-about">
      <Section title="Status" testID="about-status">
        <View className="overflow-hidden rounded-group border border-border bg-grouped-card border-continuous">
          {states.map(({ state, shape, added }, index) => {
            const label = planStateLabel(state, added);
            const name = added ? "Added" : label;
            return (
              <Fragment key={`${state}-${added ? "added" : "base"}`}>
                {index > 0 ? <View className="ml-4 h-px bg-separator" /> : null}
                <View
                  className="min-h-12 flex-row items-center gap-3 px-4 py-2.5"
                  accessible
                  accessibilityLabel={`${name}: ${shape.toLowerCase()}`}
                >
                  <StatusCircle state={state} added={added} size={20} hidden />
                  <View className="size-8 items-center justify-center rounded-lg bg-volt border-continuous">
                    <StatusCircle state={state} added={added} size={20} surface="volt" hidden />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <AppText weight="semibold">{name}</AppText>
                    <AppText textRole="footnote" tone="muted">
                      {shape}
                    </AppText>
                  </View>
                </View>
              </Fragment>
            );
          })}
        </View>
      </Section>

      <Section title="Sessions" testID="about-sessions">
        <View className="gap-4 rounded-group border border-border bg-grouped-card p-4 border-continuous">
          <View className="flex-row flex-wrap gap-x-4 gap-y-2">
            {sessions.map(({ kind, name }) => (
              <View key={`${kind}-${name}`} className="flex-row items-center gap-1.5">
                <SessionSwatch kind={kind} />
                <AppText textRole="footnote">{name}</AppText>
              </View>
            ))}
          </View>
          <View className="flex-row items-center gap-3">
            <TotalsRing title="Strength" segments={sampleRing} size={52} stroke={6} />
            <AppText textRole="footnote" tone="muted" className="flex-1">
              One segment per session: full is done, faint is planned and a thin grey line is not recorded.
            </AppText>
          </View>
        </View>
      </Section>

      <Section title="Motion">
        <MotionDemos />
      </Section>

      {version ? (
        <AppText textRole="footnote" tone="muted" className="text-center" testID="app-version">
          {`bent Fitness ${version}`}
        </AppText>
      ) : null}
    </Screen>
  );
}
