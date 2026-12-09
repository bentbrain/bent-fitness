/**
 * The classes of the workout bar's controls. The bar the frame opens with
 * draws its placeholders with them too, so both bars break into the same
 * rows at every width and text size.
 */

/** A link back from an activity screen, such as Week from a workout. */
export const backButtonClass =
  "inline-flex min-h-10 items-center gap-1 rounded-md border border-border py-1 pr-3 pl-2 text-[0.9375rem] font-medium text-foreground no-underline transition-colors hover:bg-muted";

/** The workout's Finish button, over the outline appearance. */
export const finishButtonClass = "order-4 min-h-10 px-3.5 lg:order-5";

/** The workout's elapsed time. */
export const elapsedClass =
  "order-7 inline-flex flex-none items-center gap-1.5 font-mono text-sm text-muted-foreground tabular-nums lg:order-4";
