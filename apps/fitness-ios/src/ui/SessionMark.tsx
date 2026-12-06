import { sessionKinds, sessionMark } from "@bent/fitness-contracts/logbook";
import type { RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { cn } from "./utils";

/** Each kind's fill when done and its dashed outline when planned. Spelled out so Tailwind finds every class. */
const kindStates: Record<SessionKind, { done: string; planned: string; doneText: string; plannedText: string }> = {
  a: {
    done: "bg-session-a",
    planned: "border-session-a",
    doneText: "text-session-a-foreground",
    plannedText: "text-session-a-soft-foreground",
  },
  b: {
    done: "bg-session-b",
    planned: "border-session-b",
    doneText: "text-session-b-foreground",
    plannedText: "text-session-b-soft-foreground",
  },
  c: {
    done: "bg-session-c",
    planned: "border-session-c",
    doneText: "text-session-c-foreground",
    plannedText: "text-session-c-soft-foreground",
  },
  run: {
    done: "bg-session-run",
    planned: "border-session-run",
    doneText: "text-session-run-foreground",
    plannedText: "text-session-run-soft-foreground",
  },
  other: {
    done: "bg-session-other",
    planned: "border-session-other",
    doneText: "text-session-other-foreground",
    plannedText: "text-session-other-soft-foreground",
  },
};

const markVariants = cva("items-center justify-center border-continuous", {
  variants: {
    kind: { a: "", b: "", c: "", run: "", other: "" },
    state: {
      done: "",
      planned: "border-[1.5px] border-dashed bg-card",
      notRecorded: "border-[1.5px] border-missed bg-missed-soft",
    },
    size: { key: "size-4 rounded-[5px]", cell: "size-7 rounded-lg" },
  },
  compoundVariants: sessionKinds.flatMap((kind) => [
    { kind, state: "done" as const, className: kindStates[kind].done },
    { kind, state: "planned" as const, className: kindStates[kind].planned },
  ]),
  defaultVariants: { size: "cell" },
});

const letterVariants = cva("font-bold", {
  variants: {
    kind: { a: "", b: "", c: "", run: "", other: "" },
    state: { done: "", planned: "", notRecorded: "text-missed-foreground line-through" },
    size: { key: "text-[9px] leading-[11px]", cell: "text-[11px] leading-[13px]" },
  },
  compoundVariants: sessionKinds.flatMap((kind) => [
    { kind, state: "done" as const, className: kindStates[kind].doneText },
    { kind, state: "planned" as const, className: kindStates[kind].plannedText },
  ]),
  defaultVariants: { size: "cell" },
});

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/**
 * A session as its lettered square: A, B or C for the routines, R for a
 * run and O for anything else, in the session's colour. Done is filled,
 * planned is a dashed outline and not recorded is orange with the letter
 * struck through. `badge` sits at the top right: "+" for an added session,
 * or "+1" for more sessions on the same day. The mark is decorative; the
 * row's label says the session in words.
 */
export function SessionMark({
  kind,
  state,
  badge,
  size = "cell",
  className,
}: {
  kind: SessionKind;
  state: RingSegment["state"];
  badge?: string;
  size?: "key" | "cell";
  className?: string;
}) {
  return (
    <View data-slot="session-mark" className={cn(markVariants({ kind, state, size }), className)} {...hidden}>
      <Text allowFontScaling={false} className={letterVariants({ kind, state, size })}>
        {sessionMark(kind)}
      </Text>
      {badge ? <MarkBadge className="absolute -top-1.5 -right-1.5">{badge}</MarkBadge> : null}
    </View>
  );
}

/** The small round badge on a mark: "+" for added, or "+1" for more sessions that day. */
export function MarkBadge({ children, className }: { children: string; className?: string }) {
  return (
    <View
      className={cn(
        "h-3.5 min-w-3.5 items-center justify-center rounded-full border border-border-strong bg-card px-0.5",
        className,
      )}
      {...hidden}
    >
      <Text allowFontScaling={false} className="text-[9px] leading-[11px] font-bold text-foreground">
        {children}
      </Text>
    </View>
  );
}

/**
 * The thin ink ring around today's cell, matching the weight of the today
 * mark elsewhere. Other cells keep the same space, so rows line up.
 */
export function TodayRing({ today, children }: { today: boolean; children: ReactNode }) {
  return (
    <View
      data-slot="today-ring"
      className={cn(
        "items-center justify-center rounded-[11px] border-[1.5px] p-px border-continuous",
        today ? "border-foreground" : "border-transparent",
      )}
    >
      {children}
    </View>
  );
}
