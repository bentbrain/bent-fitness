import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { docTopics } from "../doc-topics";
import { Icon } from "../components/icons";
import { Card } from "../components/ui/card";
import {
  PublicPage,
  PublicText,
  PublicTitle,
} from "../components/ui/public-page";
import { textLinkVariants } from "../components/ui/text-link";

/** The support address, as published on bent.build. */
const supportEmail = "liam@bent.build";
const supportHref = `mailto:${supportEmail}?subject=${encodeURIComponent("byo.fitness support")}`;

export const Route = createFileRoute("/support")({
  head: () => ({
    meta: [
      { title: "Support · byo.fitness" },
      {
        name: "description",
        content:
          "Get help with byo.fitness on the website, iPhone and Apple Watch: guides, privacy, exporting or deleting your account, and how to email support.",
      },
    ],
  }),
  component: Support,
});

/** The guides people ask about most, in the order they come up. */
const helpTopics = ["getting-started", "apple", "account", "mcp"].flatMap(
  (slug) => docTopics.filter((topic) => topic.slug === slug),
);

const heading = "m-0 text-section-title";
const text = "m-0 max-w-[65ch] text-secondary-foreground";
const list = cn(text, "grid list-disc gap-2 pl-[1.25em]");

function Support() {
  return (
    <PublicPage className="content-start gap-10 pt-10 pb-16">
      <div className="grid gap-3.5">
        <PublicTitle ket="default" className="mb-2">
          byo.fitness support
        </PublicTitle>
        <PublicText>
          Find answers in the guides, or email support about your account, the
          website, the iPhone app or Apple Watch.
        </PublicText>
      </div>

      <section aria-labelledby="support-contact">
        <Card tone="accent" className="gap-3">
          <h2 id="support-contact" className={heading}>
            Contact support
          </h2>
          <p className="m-0 max-w-[65ch]">
            Email{" "}
            <a href={supportHref} className={textLinkVariants()}>
              {supportEmail}
            </a>
            . Say whether you use the website, iPhone or Apple Watch, what you
            did and what happened. On iPhone, include the version shown next to
            About in Settings.
          </p>
          <p className="m-0 max-w-[65ch]">
            Leave out passwords, sign-in codes, API keys, account exports and
            health details. Crop personal details out of screenshots before you
            attach them.
          </p>
          <Button
            appearance="primary"
            className="self-start max-sm:self-stretch"
            render={<a href={supportHref} />}
          >
            <Icon name="mail" size={18} />
            Email support
          </Button>
        </Card>
      </section>

      <section aria-labelledby="support-guides" className="grid gap-4">
        <h2 id="support-guides" className={heading}>
          Guides
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {helpTopics.map(({ slug, title, summary, icon }) => (
            <a
              key={slug}
              href={`/docs/${slug}`}
              className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 no-underline transition-colors hover:border-emphasis"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-emphasis">
                <Icon name={icon} size={22} />
              </span>
              <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                <span className="text-card-title group-hover:text-emphasis">
                  {title}
                </span>
                <span className="text-meta text-secondary-foreground">
                  {summary}
                </span>
              </span>
            </a>
          ))}
        </div>
        <a href="/docs" className={textLinkVariants({ kind: "standalone" })}>
          All byo.fitness guides
          <Icon name="forward" size={16} />
        </a>
      </section>

      <section aria-labelledby="support-privacy" className="grid gap-3.5">
        <h2 id="support-privacy" className={heading}>
          Privacy and your account
        </h2>
        <ul className={list}>
          <li>
            The{" "}
            <Link to="/privacy" className={textLinkVariants()}>
              Privacy policy
            </Link>{" "}
            explains what byo.fitness and the iPhone app read, where your data
            goes, how long it's kept and how to remove it.
          </li>
          <li>
            For a copy of your records and photos, open Settings → Data and
            choose Export account data and photos.
          </li>
          <li>
            To stop Apple Health imports, open Settings → Apple Health on iPhone
            and choose Disconnect. Entries already imported stay in byo.fitness.
          </li>
          <li>
            To permanently remove your sign-in and data, open Settings → Data
            and choose{" "}
            <Link to="/delete-account" className={textLinkVariants()}>
              Delete account
            </Link>
            . Records in Apple Health stay there.
          </li>
        </ul>
      </section>
    </PublicPage>
  );
}
