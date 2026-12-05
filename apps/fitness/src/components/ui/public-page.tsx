import type { ComponentProps, ReactNode } from "react";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import { cn } from "@bent/ui/utils";
import { Ket } from "../ket";

/**
 * A signed-out page, such as the landing page or account deletion: a top
 * bar with the wordmark in the page's own colours, then one centred
 * column, 720px at most, with its content in the middle of the screen.
 * Buttons that sit directly in it take `justify-self-start`. `brand` sits
 * before the wordmark, such as Ket on a page whose title isn't its own.
 */
export function PublicPage({
  className,
  brand,
  ...props
}: ComponentProps<"main"> & { brand?: ReactNode }) {
  return (
    <div
      data-slot="public-frame"
      className="grid min-h-dvh grid-rows-[auto_minmax(0,1fr)]"
    >
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-page items-center px-gutter">
          <Wordmark before={brand} />
        </div>
      </header>
      <main
        data-slot="public-page"
        className={cn(
          "mx-auto grid w-full max-w-[720px] content-center gap-[18px] px-gutter py-10",
          className,
        )}
        {...props}
      />
    </div>
  );
}

/**
 * The signed-out page's heading, larger than a screen's title, with Ket
 * beside it when `ket` is given.
 */
export function PublicTitle({
  className,
  ket,
  ...props
}: ComponentProps<"h1"> & { ket?: KetExpression | "default" }) {
  const title = (
    <h1
      data-slot="public-title"
      className={cn(
        "m-0 text-[length:clamp(2rem,7vw,3.25rem)] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance",
        className,
      )}
      {...props}
    />
  );
  if (!ket) return title;
  return (
    <div
      data-slot="public-heading"
      className="flex min-w-0 items-center gap-3 sm:gap-4"
    >
      <Ket
        expression={ket === "default" ? undefined : ket}
        motion
        size={68}
        className="flex-none"
      />
      {title}
    </div>
  );
}

/** A paragraph on a signed-out page. */
export function PublicText({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="public-text"
      className={cn("m-0 max-w-[52ch] text-secondary-foreground", className)}
      {...props}
    />
  );
}

/**
 * The bent/fitness wordmark in monospace, with the slash in the emphasis
 * colour unless `slash` is false. `before` sits ahead of it, such as Ket.
 */
export function Wordmark({
  className,
  slash = true,
  before,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  slash?: boolean;
  before?: ReactNode;
}) {
  return (
    <div
      data-slot="wordmark"
      className={cn(
        "font-mono text-base font-[650] tracking-[-0.04em] text-foreground no-underline",
        before && "inline-flex items-center",
        className,
      )}
      {...props}
    >
      {before}
      bent
      {slash ? <span className="px-0.5 text-emphasis">/</span> : "/"}
      fitness
    </div>
  );
}

/** A row of buttons that wraps onto more lines when it runs out of room. */
export function ActionRow({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="action-row"
      className={cn("flex flex-wrap items-center gap-[0.65rem]", className)}
      {...props}
    />
  );
}

/**
 * A UI SDK Button without an appearance, rendered as a link that stands on
 * its own line in the surrounding text colour, with a 44px touch target.
 */
export const plainLinkClass =
  "inline-flex min-h-11 items-center gap-1.5 font-semibold no-underline hover:underline";

/** Classes for an outline Button that deletes the account, in the missed colour. */
export const deleteAccountClass = "border-current text-missed-soft-foreground";
