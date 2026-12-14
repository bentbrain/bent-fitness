import type { ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";

const eyebrowVariants = cva(
  "flex items-center gap-2.5 font-mono text-[0.75rem] font-semibold tracking-[0.16em] uppercase before:h-[3px] before:w-5 before:rounded-full before:content-['']",
  {
    variants: {
      tone: {
        default: "text-muted-foreground before:bg-foreground",
        ink: "text-volt before:bg-volt",
        cyan: "text-graphite/70 before:bg-graphite",
      },
    },
    defaultVariants: { tone: "default" },
  },
);

/**
 * A section's eyebrow: a short bar, then the label in monospace capitals.
 * `tone` follows the surface: the page background, graphite or cyan.
 */
export function Eyebrow({
  tone,
  children,
  className,
}: VariantProps<typeof eyebrowVariants> & {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-slot="eyebrow"
      className={cn(eyebrowVariants({ tone }), className)}
    >
      {children}
    </span>
  );
}

/** A landing section's eyebrow, heading and optional lede. */
export function SectionHeading({
  id,
  eyebrow,
  tone = "default",
  lede,
  children,
  className,
}: {
  id: string;
  eyebrow: string;
  tone?: "default" | "ink";
  lede?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="section-heading" className={cn("grid gap-4", className)}>
      <Eyebrow tone={tone}>{eyebrow}</Eyebrow>
      <h2
        id={id}
        className="m-0 font-display text-[length:clamp(2rem,1.4rem+2.6vw,3.25rem)] leading-[1] font-bold tracking-[-0.04em] text-balance"
      >
        {children}
      </h2>
      {lede && (
        <p
          className={cn(
            "m-0 max-w-[40rem] text-[1.0625rem] leading-relaxed",
            tone === "ink"
              ? "text-ink-foreground/80"
              : "text-secondary-foreground",
          )}
        >
          {lede}
        </p>
      )}
    </div>
  );
}

/** A short list with a volt tick before each point. */
export function TickList({ items }: { items: string[] }) {
  return (
    <ul className="m-0 grid list-none gap-2.5 p-0 text-[0.9375rem]">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-[18px] flex-none place-items-center rounded-full bg-volt text-volt-foreground">
            <Icon name="check" size={12} />
          </span>
          {item}
        </li>
      ))}
    </ul>
  );
}

const steps: { name: string; text: string }[] = [
  {
    name: "Connect",
    text: "Add the byo.fitness connector to your assistant, sign in, and approve what it can read and change. Logging and planning need an assistant that lets connectors make changes.",
  },
  {
    name: "Message",
    text: "Describe a meal, tell your assistant how far you ran or share a race goal.",
  },
  {
    name: "Check in byo.fitness",
    text: "Open or refresh byo.fitness to see what your assistant logged. Review and accept proposed training plans on the web.",
  },
];

/** The three steps from connecting an assistant to seeing the change. */
export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="grid gap-5">
      <h2
        id="how-heading"
        className="m-0 font-display text-2xl font-bold tracking-[-0.03em]"
      >
        How it works
      </h2>
      <ol className="m-0 grid list-none gap-6 p-0 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.name}
            className="grid content-start gap-2 border-t border-ink-foreground/20 pt-5"
          >
            <span className="font-mono text-[0.75rem] font-semibold tracking-[0.16em] text-volt">
              {String(index + 1).padStart(2, "0")}
            </span>
            <strong className="mt-1 text-card-title">{step.name}</strong>
            <span className="text-meta text-ink-foreground/75">
              {step.text}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
