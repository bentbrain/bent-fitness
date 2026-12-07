import { useEffect, useState } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { assistants } from "./stories";
import type { Assistant } from "./stories";

/**
 * Colours and tilts go by position, not by assistant, so no sticker takes
 * on a company's brand colour.
 */
const stickerVariants = cva(
  "relative inline-flex h-8 items-center rounded-[9px] border-2 border-ink px-3 text-[0.875rem] font-extrabold tracking-[-0.01em] whitespace-nowrap shadow-sticker transition-transform duration-300 motion-safe:hover:-translate-y-1 motion-safe:hover:rotate-0",
  {
    variants: {
      position: {
        first: "z-30 -rotate-[5deg] bg-volt text-volt-foreground",
        second: "z-20 -ml-1.5 rotate-[3deg] bg-session-a-bright text-ink",
        third: "z-10 -ml-1.5 -rotate-[2deg] bg-session-b-bright text-ink",
      },
    },
  },
);

const positions = ["first", "second", "third"] as const;

/** The assistants in a new random order, once the page is running in the browser. */
export function useShuffledAssistants() {
  const [order, setOrder] = useState<readonly Assistant[] | null>(null);
  useEffect(() => {
    setOrder(
      assistants
        .map((name) => ({ name, key: Math.random() }))
        .sort((a, b) => a.key - b.key)
        .map(({ name }) => name),
    );
  }, []);
  return order;
}

/**
 * Overlapping, tilted name stickers. The server renders them hidden in a
 * fixed order and the browser reveals them shuffled, so the first paint
 * never jumps between orders. If the page's script hasn't run after a
 * moment, the fixed order fades in instead. Screen readers hear the names
 * as text.
 */
export function AssistantStickers({
  order,
  className,
}: {
  order: readonly Assistant[] | null;
  className?: string;
}) {
  const shown = order ?? assistants;
  return (
    <span
      data-slot="assistant-stickers"
      className={cn(
        "inline-flex items-center px-1 align-middle transition-opacity duration-200",
        order ? "opacity-100" : "animate-late-show opacity-0",
        className,
      )}
    >
      <span className="sr-only">{`${shown[0]}, ${shown[1]}, ${shown[2]}`}</span>
      {shown.map((name, index) => (
        <span
          key={name}
          aria-hidden="true"
          className={stickerVariants({ position: positions[index] })}
        >
          {name}
        </span>
      ))}
    </span>
  );
}

/** A small name tag above an assistant's reply. */
export function AssistantTag({
  name,
  className,
}: {
  name: Assistant;
  className?: string;
}) {
  return (
    <span
      data-slot="assistant-tag"
      className={cn(
        "inline-flex h-5 w-fit items-center rounded-[5px] border border-ink-border bg-ink-foreground px-1.5 text-[0.6875rem] font-extrabold text-ink",
        className,
      )}
    >
      {name}
    </span>
  );
}
