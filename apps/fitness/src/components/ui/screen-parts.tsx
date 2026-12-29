import type { ComponentProps } from "react";
import { cn } from "@bent/ui/utils";

/** A small bold heading above a list, chart or form. */
export function SectionLabel({ className, ...props }: ComponentProps<"h2">) {
  return (
    <h2
      data-slot="section-label"
      className={cn(
        "mt-0 mb-2.5 text-[1rem] font-bold tracking-[-0.01em] text-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** A note under a chart or table that says how to read it. */
export function MeasureNote({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="measure-note"
      className={cn(
        "mt-2.5 mb-0 text-[0.8125rem] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** The bordered card surface these screens put lists, charts and tiles on. */
export const surfaceClass =
  "rounded-lg border border-border bg-card shadow-card";

/** A paragraph of quieter guidance text. */
export const mutedTextClass =
  "mt-0 mb-[1em] text-[0.875rem] text-muted-foreground";

/** What a list or chart shows before it has anything in it. */
export const emptyClass =
  "mt-0 mb-4 rounded-lg border border-dashed border-border-strong bg-card p-4.5 text-muted-foreground";

/** A list of records on one surface, such as the food logged on a day. */
export const recordListClass = cn(surfaceClass, "m-0 mb-4 list-none px-4");

/**
 * One record in a list: its name and summary first, then its buttons, with
 * a line above every row after the first.
 */
export const recordRowClass =
  "flex min-h-[60px] items-center gap-1.5 py-2 [&+&]:border-t [&+&]:border-border";

/** The record's name and summary, which take the row's spare width. */
export const recordTextClass =
  "min-w-0 flex-1 wrap-anywhere [&_p]:m-0 [&_p]:text-[0.8125rem] [&_p]:text-muted-foreground [&_strong]:font-[650]";

/** A compact button for a record row. */
export const recordButtonClass = "min-h-9 px-3 py-1.5 text-[0.875rem]/tight";
