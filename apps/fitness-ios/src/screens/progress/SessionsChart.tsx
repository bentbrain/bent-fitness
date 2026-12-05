import { sessionKinds } from "@bent/fitness-contracts/logbook";
import type { WeekSessions } from "@bent/fitness-contracts/progress";
import { cva } from "class-variance-authority";
import { View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { AppText } from "../../ui/Text";
import { kindName, weekSpoken } from "./lifts";

const block = cva("h-6 rounded-md border-continuous", {
  variants: {
    kind: { a: "", b: "", c: "", run: "", other: "" },
    state: { done: "", planned: "border-2 border-dashed" },
  },
  compoundVariants: [
    { kind: "a", state: "done", className: "bg-session-a" },
    { kind: "b", state: "done", className: "bg-session-b" },
    { kind: "c", state: "done", className: "bg-session-c" },
    { kind: "run", state: "done", className: "bg-session-run" },
    { kind: "other", state: "done", className: "bg-session-other" },
    { kind: "a", state: "planned", className: "border-session-a/60" },
    { kind: "b", state: "planned", className: "border-session-b/60" },
    { kind: "c", state: "planned", className: "border-session-c/60" },
    { kind: "run", state: "planned", className: "border-session-run/60" },
    { kind: "other", state: "planned", className: "border-session-other/60" },
  ],
});

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/**
 * Sessions per week as stacked blocks in their session colours, oldest week
 * on the left. Dashed blocks are still planned this week. The legend names
 * each colour shown. VoiceOver reads each week as one sentence.
 */
export function SessionsChart({ weeks }: { weeks: (WeekSessions & { label: string })[] }) {
  const { settings } = useConfiguredAccount();
  const kinds = sessionKinds.filter((kind) => weeks.some((week) => week.blocks.some((item) => item.kind === kind)));
  const planned = weeks.some((week) => week.blocks.some((item) => item.state === "planned"));
  return (
    <View className="gap-3" testID="progress-sessions">
      <View className="gap-1.5">
        <View className="flex-row items-end gap-2">
          {weeks.map((week) => (
            <View
              key={week.monday}
              className="flex-1 flex-col-reverse gap-0.5"
              accessible
              accessibilityLabel={weekSpoken(settings, week)}
              testID={`progress-week-${week.monday}`}
            >
              {week.blocks.map((item, index) => (
                <View key={index} className={block(item)} />
              ))}
            </View>
          ))}
        </View>
        <View className="flex-row gap-2" {...hidden}>
          {weeks.map((week) => (
            <AppText
              key={week.monday}
              weight="semibold"
              tone="muted"
              numberOfLines={1}
              adjustsFontSizeToFit
              className="flex-1 text-center text-[10px] leading-3"
            >
              {week.label}
            </AppText>
          ))}
        </View>
      </View>
      <View className="flex-row flex-wrap gap-x-4 gap-y-1" {...hidden}>
        {kinds.map((kind) => (
          <View key={kind} className="flex-row items-center gap-1.5">
            <SessionSwatch kind={kind} />
            <AppText weight="semibold" tone="muted" className="text-[11px] leading-4">
              {kindName(settings, kind)}
            </AppText>
          </View>
        ))}
        {planned ? (
          <View className="flex-row items-center gap-1.5">
            <View className="size-2.5 rounded-[3px] border border-dashed border-foreground-muted" />
            <AppText weight="semibold" tone="muted" className="text-[11px] leading-4">
              Planned
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}
