import type { ComponentProps, ReactNode } from "react";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import { Link } from "@tanstack/react-router";
import wordmark from "@bent/fitness-contracts/wordmark.json";
import { cn } from "@bent/ui/utils";
import { Ket } from "../ket";
import { textLinkVariants } from "./text-link";

/**
 * A signed-out page, such as the landing page or account deletion: a top
 * bar with the wordmark in the page's own colours, then one centred
 * column, 720px at most, with its content in the middle of the screen.
 * Buttons that sit directly in it take `justify-self-start`.
 */
export function PublicPage({ className, ...props }: ComponentProps<"main">) {
  return (
    <div
      data-slot="public-frame"
      className="grid min-h-dvh grid-rows-[auto_minmax(0,1fr)]"
    >
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-page items-center px-gutter">
          <Wordmark />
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
 * The signed-out page's heading, larger than a screen's title, with Bounce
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

/** Use the same outlined letters as the app launch screen and share cards. */
export function Wordmark({
  className,
  before,
  ...props
}: Omit<ComponentProps<"span">, "children"> & { before?: ReactNode }) {
  return (
    <span
      data-slot="wordmark"
      className={cn(
        "inline-flex items-center text-xl text-foreground no-underline",
        className,
      )}
      {...props}
    >
      {before}
      <svg
        role="img"
        aria-label="byo.fitness"
        viewBox={wordmark.viewBox}
        className="h-[0.93em] w-auto fill-current"
        fillRule="evenodd"
      >
        <path d={wordmark.letters} />
        <path
          data-slot="brand-dot"
          className="fill-emphasis"
          d={wordmark.dot}
        />
      </svg>
    </span>
  );
}

/** Links to the privacy policy and support, under a sign-in or sign-up form. */
export function HelpLinks({ className, ...props }: ComponentProps<"nav">) {
  const link = textLinkVariants({ kind: "standalone" });
  return (
    <nav
      data-slot="help-links"
      aria-label="Help"
      className={cn("flex flex-wrap justify-center gap-x-6", className)}
      {...props}
    >
      <Link to="/privacy" className={link}>
        Privacy policy
      </Link>
      <Link to="/support" className={link}>
        Support
      </Link>
    </nav>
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
