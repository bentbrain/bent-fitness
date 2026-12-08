import { View } from "react-native";
import { recordPlanChange } from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import { runTimeline } from "@bent/fitness-contracts/running";
import { useAccount } from "../../account/AccountProvider";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { Card, SectionTitle } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { cn } from "../../ui/utils";
import { RunTimelineBar } from "../week/RunTimeline";
import { rotationPreview } from "./rules";

/** The next two weeks as the edited repeating week would schedule them. */
export function RotationPreview({ draft }: { draft: Settings }) {
  const { today, settings, sync } = useAccount();
  // Days already past this week keep the week that applied then.
  const weeks = rotationPreview(recordPlanChange(settings, draft, sync.storedContract, today), today);
  if (!weeks) return null;
  return (
    <View className="gap-3" accessibilityLabel="Next two weeks" testID="rotation-preview">
      <SectionTitle>Next two weeks</SectionTitle>
      {weeks.map((week) => (
        <Card key={week.label} className="gap-2">
          <AppText textRole="footnote" weight="semibold" tone="muted" className="uppercase" accessibilityRole="header">
            {week.label}
          </AppText>
          {week.days.map((day) => {
            return (
              <View
                key={day.day}
                className={cn(
                  "flex-row items-center gap-3 rounded-control px-3 py-2 border-continuous",
                  day.day === today && "bg-card-alt",
                )}
                accessible
                accessibilityLabel={`${day.weekday}${day.day === today ? ", today" : ""}: ${day.title}`}
              >
                <AppText textRole="footnote" weight="semibold" tone="secondary" className="w-10">
                  {day.weekday}
                </AppText>
                {day.type === "rest" ? (
                  <StatusCircle state="rest" size={16} hidden />
                ) : (
                  <SessionSwatch
                    kind={day.type === "run" ? "run" : sessionKindOf(draft, { type: "strength", routine: day.routine })}
                    size="md"
                  />
                )}
                <View className="flex-1 gap-1.5">
                  <AppText
                    weight={day.type === "rest" ? "regular" : "semibold"}
                    tone={day.type === "rest" ? "muted" : "default"}
                    numberOfLines={1}
                  >
                    {day.title}
                  </AppText>
                  {day.type === "run" && day.run ? (
                    <RunTimelineBar timeline={runTimeline(day.run)} size="micro" interactive={false} />
                  ) : null}
                </View>
              </View>
            );
          })}
        </Card>
      ))}
      <AppText textRole="footnote" tone="muted" className="px-1">
        Preview of the unsaved plan. Save to apply it to your week.
      </AppText>
    </View>
  );
}
