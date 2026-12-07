import type { ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Icon } from "../icons";
import type { IconName } from "../icons";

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

/** A section heading set as an eyebrow, for sections the content explains. */
const eyebrowHeading = "m-0 text-eyebrow text-muted-foreground uppercase";

const steps: { name: string; text: string }[] = [
  {
    name: "Connect",
    text: "Add the Fitness connector to your assistant, sign in, and approve what it can read and change. Logging and planning need an assistant that lets connectors make changes.",
  },
  {
    name: "Message",
    text: "Drop in a meal, a weigh-in, a run or a race goal like any other message.",
  },
  {
    name: "Check in Fitness",
    text: "Open or refresh Fitness to see the meals, runs and weigh-ins your assistant saved. Training plans wait on the web for you to review and accept.",
  },
];

/** The three steps from connecting an assistant to seeing the change. */
export function HowItWorks() {
  return (
    <section
      aria-labelledby="how-heading"
      className="mx-auto grid max-w-page gap-5 px-gutter py-12 md:py-16"
    >
      <h2 id="how-heading" className={eyebrowHeading}>
        How it works
      </h2>
      <ol className="m-0 grid list-none gap-px overflow-hidden rounded-2xl border border-border bg-border p-0 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.name} className="grid content-start gap-2 bg-card p-5">
            <span className="grid size-7 place-items-center rounded-full bg-volt font-mono text-[0.8125rem] font-bold text-volt-foreground">
              {index + 1}
            </span>
            <strong className="mt-1 text-card-title">{step.name}</strong>
            <span className="text-meta text-muted-foreground">{step.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const features: { icon: IconName; name: string; text: string }[] = [
  {
    icon: "week",
    name: "Week",
    text: "Your planned strength sessions, runs and rest days, with the next session ready to start.",
  },
  {
    icon: "exercises",
    name: "Workouts",
    text: "Sets logged by reps, weight or time, a rest timer, form cues for each exercise and tutorial videos for catalogue exercises.",
  },
  {
    icon: "food",
    name: "Food",
    text: "Daily calories and protein against your targets, optional carbs, fat and fibre, and one-tap saved meals.",
  },
  {
    icon: "progress",
    name: "Progress",
    text: "Sessions by week, strength by exercise, completed runs and your bodyweight trend.",
  },
];

/** What each part of the app does on the web and iPhone. */
export function FeatureGrid() {
  return (
    <section
      aria-labelledby="features-heading"
      className="mx-auto grid max-w-page gap-5 px-gutter py-12 md:py-16"
    >
      <h2 id="features-heading" className={eyebrowHeading}>
        On the web and iPhone
      </h2>
      <ul className="m-0 grid list-none gap-px overflow-hidden rounded-2xl border border-border bg-border p-0 sm:grid-cols-2 lg:grid-cols-4">
        {features.map((feature) => (
          <li
            key={feature.name}
            className="grid content-start gap-2 bg-card p-5"
          >
            <Icon name={feature.icon} size={22} />
            <strong className="mt-1 text-card-title">{feature.name}</strong>
            <span className="text-meta text-muted-foreground">
              {feature.text}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
