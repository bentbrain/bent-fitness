import type { ComponentProps, HTMLAttributes, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@bent/ui/utils";

/**
 * One group on Settings: its name as a small uppercase label, then its
 * rows in one card. `id` lets the section menu link to it.
 */
export function SettingsGroup({
  title,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title"> & { title: string }) {
  const heading = props.id ? `${props.id}-heading` : undefined;
  return (
    <section
      data-slot="settings-group"
      aria-labelledby={heading}
      className={cn("grid min-w-0 scroll-mt-24 content-start gap-2", className)}
      {...props}
    >
      <h2
        id={heading}
        className="m-0 text-eyebrow text-muted-foreground uppercase"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

const settingsCardVariants = cva(
  "m-0 min-w-0 list-none overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-card",
  {
    variants: {
      layout: {
        /** Rows with a line between them. */
        rows: "grid divide-y divide-border p-0",
        /** One padded block, such as the theme tiles. */
        padded: "grid gap-3 p-3.5",
      },
    },
    defaultVariants: { layout: "rows" },
  },
);

/** The card that holds a group's rows, or with `as="div"` one block of content. */
export function SettingsCard({
  className,
  layout,
  as: Element = "ul",
  ...props
}: HTMLAttributes<HTMLElement> &
  VariantProps<typeof settingsCardVariants> & { as?: "ul" | "div" }) {
  return (
    <Element
      data-slot="settings-card"
      className={cn(settingsCardVariants({ layout }), className)}
      {...props}
    />
  );
}

/** One row of a settings card. */
export function SettingsRow({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="settings-row"
      className={cn("min-w-0", className)}
      {...props}
    />
  );
}

/**
 * The look of a row that is a link or a button: an icon or swatch, the
 * name, quiet facts and a chevron at the end.
 */
export const settingsActionClass =
  "flex min-h-13 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-start text-[0.9375rem] text-foreground no-underline transition-colors hover:bg-muted focus-visible:-outline-offset-2 disabled:cursor-default disabled:opacity-45";

/** A row's facts: quiet monospace numbers with their icons. */
export function SettingsFacts({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      data-slot="settings-facts"
      className={cn(
        "flex flex-none items-center gap-3 font-mono text-meta text-muted-foreground tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}
