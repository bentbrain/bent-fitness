import { formatRunClock } from "@bent/fitness-contracts/running";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import type { SessionFacts } from "@bent/fitness-contracts/week";
import { cva } from "class-variance-authority";
import { View } from "react-native";
import { Symbol } from "../../ui/Symbol";
import type { SFSymbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { cn } from "../../ui/utils";

const fill = cva("h-full rounded-full", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
  },
});

function Fact({ icon, text, onVolt }: { icon: SFSymbol; text: string; onVolt: boolean }) {
  return (
    <View className="flex-row items-center gap-1">
      <Symbol
        name={icon}
        size={13}
        tintColorClassName={onVolt ? "accent-volt-foreground" : "accent-foreground-muted"}
      />
      <AppText tone={onVolt ? "onVolt" : "muted"} numeric className="font-mono text-[13px] leading-4">
        {text}
      </AppText>
    </View>
  );
}

/**
 * A session's facts as icons with numbers: a set bar in the session colour
 * once a workout is done, distance and time once a run is done, and the
 * length, exercises and set limit while planned. Screen readers get the
 * facts from the row's label, so the line is hidden from them.
 */
export function SessionFactsLine({
  facts,
  kind,
  onVolt = false,
  className,
}: {
  facts: SessionFacts;
  kind: SessionKind;
  onVolt?: boolean;
  className?: string;
}) {
  if (facts.kind === "none") return null;
  if (facts.kind === "plan" && facts.minutes === undefined && facts.exercises === undefined && facts.km === undefined)
    return null;
  return (
    <View
      className={cn("flex-row flex-wrap items-center gap-x-3 gap-y-1", className)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {facts.kind === "sets" ? (
        <View className="flex-row items-center gap-2">
          <View
            className={cn("h-1.5 w-12 overflow-hidden rounded-full", onVolt ? "bg-volt-foreground/15" : "bg-border")}
          >
            <View
              className={fill({ kind })}
              // eslint-disable-next-line no-restricted-syntax -- the bar's length is the share of sets handled.
              style={{ width: `${facts.total ? (facts.done / facts.total) * 100 : 0}%` }}
            />
          </View>
          <AppText tone={onVolt ? "onVolt" : "muted"} numeric className="font-mono text-[13px] leading-4">
            {`${facts.done}/${facts.total}`}
          </AppText>
        </View>
      ) : facts.kind === "run" ? (
        <Fact
          icon="point.topleft.down.to.point.bottomright.curvepath"
          text={`${facts.km} km · ${formatRunClock(facts.seconds)}`}
          onVolt={onVolt}
        />
      ) : (
        <>
          {facts.minutes === undefined ? null : (
            <Fact icon="timer" text={`${facts.approximate ? "~" : ""}${facts.minutes} min`} onVolt={onVolt} />
          )}
          {facts.km === undefined ? null : (
            <Fact
              icon="point.topleft.down.to.point.bottomright.curvepath"
              text={`${facts.approximateKm ? "~" : ""}${facts.km} km`}
              onVolt={onVolt}
            />
          )}
          {facts.exercises === undefined ? null : (
            <Fact icon="dumbbell" text={String(facts.exercises)} onVolt={onVolt} />
          )}
          {facts.maxSets === undefined ? null : (
            <Fact icon="square.3.layers.3d" text={`≤${facts.maxSets}`} onVolt={onVolt} />
          )}
        </>
      )}
    </View>
  );
}
