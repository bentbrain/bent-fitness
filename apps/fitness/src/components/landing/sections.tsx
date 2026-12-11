import type { ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";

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
    <div data-slot="section-heading" className={cn("grid gap-3", className)}>
      <span
        className={cn(
          "text-eyebrow uppercase",
          tone === "ink" ? "text-volt" : "text-muted-foreground",
        )}
      >
        {eyebrow}
      </span>
      <h2
        id={id}
        className="m-0 text-[length:clamp(1.75rem,1.3rem+2vw,2.5rem)] leading-[1.05] font-extrabold tracking-[-0.03em] text-balance"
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
    text: "Add the Fitness connector to your assistant, sign in, and approve what it can read and change. Logging and planning need an assistant that lets connectors make changes.",
  },
  {
    name: "Message",
    text: "Describe a meal, tell your assistant how far you ran or share a race goal.",
  },
  {
    name: "Check in Fitness",
    text: "Open or refresh Fitness to see what your assistant logged. Review and accept proposed training plans on the web.",
  },
];

/** The three steps from connecting an assistant to seeing the change. */
export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="grid gap-5">
      <h2 id="how-heading" className="m-0 text-xl font-bold">
        How it works
      </h2>
      <ol className="m-0 grid list-none gap-6 p-0 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.name}
            className="grid content-start gap-2 border-t border-ink-foreground/20 pt-5"
          >
            <span className="grid size-7 place-items-center rounded-full bg-volt font-mono text-[0.8125rem] font-bold text-volt-foreground">
              {index + 1}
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
