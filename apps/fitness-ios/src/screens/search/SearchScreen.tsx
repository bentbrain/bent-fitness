import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { useTabNavigation } from "../../navigation/hooks";
import { EmptyState, Screen } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import type { SFSymbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { activeWorkout } from "../week/logic";
import { matchRange, searchGroups } from "./results";
import type { SearchLead, SearchResult, SearchTarget } from "./results";

const leadIcons: Record<Extract<SearchLead, { icon: string }>["icon"], SFSymbol> = {
  plus: "plus",
  calendar: "calendar",
  chart: "chart.line.uptrend.xyaxis",
  history: "clock.arrow.circlepath",
  scale: "scalemass",
  food: "fork.knife",
};

/** Opens a result's screen, in its own tab. */
function useOpen() {
  const navigation = useTabNavigation<"SearchTab">();
  const { setDate } = useConfiguredAccount();
  return (target: SearchTarget) => {
    haptic("selection");
    switch (target.to) {
      case "plan":
        navigation.navigate("WeekTab", {
          screen: "Plan",
          params: { date: target.date, routineId: target.routineId, sessionId: target.sessionId },
          initial: false,
        });
        return;
      case "run":
        navigation.navigate("WeekTab", {
          screen: "Run",
          params: { date: target.date, sessionId: target.sessionId },
          initial: false,
        });
        return;
      case "day":
        setDate(target.date);
        navigation.navigate("WeekTab", { screen: "Week" });
        return;
      case "weighIn":
        navigation.navigate("ProgressTab", { screen: "Body", initial: false });
        return;
      case "food":
        navigation.navigate("FoodTab", { screen: "Food" });
        return;
      case "progress":
        navigation.navigate("ProgressTab", {
          screen: "Progress",
          params: { tab: "overview", tabRequest: crypto.randomUUID() },
          pop: true,
        });
        return;
      case "history":
        navigation.navigate("ProgressTab", { screen: "History", initial: false, pop: true });
        return;
    }
  };
}

/** Text with the query marked. */
function Marked({ title, query, onVolt }: { title: string; query: string; onVolt: boolean }) {
  const range = matchRange(title, query);
  if (!range) return <>{title}</>;
  const [start, end] = range;
  return (
    <>
      {title.slice(0, start)}
      <AppText
        weight="semibold"
        tone={onVolt ? "onVolt" : "default"}
        className={cn("rounded", onVolt ? "bg-volt-foreground/10" : "bg-primary-soft")}
      >
        {title.slice(start, end)}
      </AppText>
      {title.slice(end)}
    </>
  );
}

/**
 * A result as the command bar shows it: the session's colour or an icon, the
 * title with the query marked, the date or value, and the status circle.
 * The first result is volt, and the keyboard's Search key opens it.
 */
function ResultRow({
  result,
  query,
  highlighted,
  onOpen,
}: {
  result: SearchResult;
  query: string;
  highlighted: boolean;
  onOpen: (target: SearchTarget) => void;
}) {
  const large = useLargeText();
  // A query found only in the date wraps the row, so the long name can't hide the match.
  const dateMatch = Boolean(result.detail && !matchRange(result.title, query) && matchRange(result.detail, query));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={result.spoken}
      onPress={() => onOpen(result.target)}
      className={cn(
        "min-h-11 flex-row items-center gap-3 rounded-[10px] px-3 py-2.5 active:opacity-70",
        highlighted && "bg-volt",
      )}
      testID={`search-${result.key}`}
    >
      {"kind" in result.lead ? (
        <SessionSwatch kind={result.lead.kind} />
      ) : (
        <View
          className="size-6 items-center justify-center rounded-md bg-card-alt"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Symbol name={leadIcons[result.lead.icon]} size={13} tintColorClassName="accent-foreground-muted" />
        </View>
      )}
      <AppText
        tone={highlighted ? "onVolt" : "default"}
        numberOfLines={large || dateMatch ? undefined : 1}
        className="flex-1 text-[15px] leading-5"
      >
        <Marked title={result.title} query={query} onVolt={highlighted} />
        {result.detail ? (
          <AppText tone={highlighted ? "onVolt" : "muted"} className={cn(highlighted && "opacity-70")}>
            {" · "}
            <Marked title={result.detail} query={query} onVolt={highlighted} />
          </AppText>
        ) : null}
        {result.value ? (
          <AppText tone={highlighted ? "onVolt" : "muted"} numeric className="font-mono text-[13px]">
            {`  ${result.value}`}
          </AppText>
        ) : null}
      </AppText>
      {result.state ? (
        <StatusCircle state={result.state} added={result.added} surface={highlighted ? "volt" : "screen"} hidden />
      ) : null}
    </Pressable>
  );
}

/**
 * The Search tab: the command bar's results on iPhone. Type to find an
 * action, a session this week or a lift; an empty search lists them all.
 */
export function SearchScreen() {
  const navigation = useTabNavigation<"SearchTab">();
  const { settings, sync, today } = useConfiguredAccount();
  const [query, setQuery] = useState("");
  const open = useOpen();
  const groups = searchGroups({
    settings,
    records: sync.records,
    today,
    query,
    active: activeWorkout(sync.records)?.data,
  });
  const first = query.trim() ? groups[0]?.results[0] : undefined;
  // The Search key opens the result shown first when it's pressed.
  const openFirst = useRef(() => {});
  useEffect(() => {
    openFirst.current = () => {
      if (first) open(first.target);
    };
  });

  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: {
        placeholder: "Search, start or open",
        autoCapitalize: "none",
        hideWhenScrolling: false,
        onChangeText: (event) => setQuery(event.nativeEvent.text),
        onCancelButtonPress: () => setQuery(""),
        onSearchButtonPress: () => openFirst.current(),
      },
    });
  }, [navigation]);

  return (
    <Screen testID="screen-search" className="gap-1 px-1" keyboardDismissMode="on-drag">
      {groups.length ? (
        groups.map((group) => (
          <View key={group.title} testID={`search-group-${group.title}`}>
            <Eyebrow accessibilityRole="header" className="px-3 pt-3 pb-1">
              {group.title}
            </Eyebrow>
            {group.results.map((result) => (
              <ResultRow key={result.key} result={result} query={query} highlighted={result === first} onOpen={open} />
            ))}
          </View>
        ))
      ) : (
        <EmptyState icon="magnifyingglass" title="No results" body={`Nothing matches “${query.trim()}”.`} />
      )}
    </Screen>
  );
}
