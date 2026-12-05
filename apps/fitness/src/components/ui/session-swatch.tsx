import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";

const swatchVariants = cva("inline-block flex-none", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
    size: {
      xs: "size-2 rounded-[2px]",
      sm: "size-2.5 rounded-[3px]",
      md: "size-3 rounded-[3px]",
      cell: "size-5 rounded-[5px]",
      bar: "w-1 self-stretch rounded-full",
      edge: "h-1 w-full",
    },
  },
  defaultVariants: { size: "sm" },
});

export type SessionSwatchSize = "xs" | "sm" | "md" | "cell" | "bar" | "edge";

/**
 * A session's colour on its own: a small rounded square beside the
 * session's name, a vertical bar beside a title or the 4 px edge under a
 * detail header. It carries no letter or icon, so screen readers skip it;
 * the name beside it or the row's label says the session.
 */
export function SessionSwatch({
  kind,
  size = "sm",
  className,
}: {
  kind: SessionKind;
  size?: SessionSwatchSize;
  className?: string;
}) {
  return (
    <span
      data-slot="session-swatch"
      data-kind={kind}
      aria-hidden="true"
      className={cn(swatchVariants({ kind, size }), className)}
    />
  );
}
