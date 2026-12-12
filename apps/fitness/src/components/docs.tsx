import { useState } from "react";
import { Input } from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import type { DocTopic } from "../doc-topics";
import { guides, searchGuides } from "./doc-content";
import { DocArticle } from "./doc-article";
import { Icon } from "./icons";
import { Ket } from "./ket";
import { Wordmark } from "./ui/public-page";

function Header() {
  return (
    <header className="border-b border-ink-foreground/10 bg-graphite text-ink-foreground">
      <div className="mx-auto flex h-17 max-w-page items-center justify-between px-gutter">
        <a href="/" className="no-underline">
          <Wordmark className="text-lg text-ink-foreground [&>span]:text-volt" />
        </a>
        <a
          href="/"
          className="flex min-h-11 items-center gap-2 text-meta font-semibold text-volt no-underline hover:underline"
        >
          Open Fitness <Icon name="arrowRight" size={18} />
        </a>
      </div>
    </header>
  );
}

export function GuidesHome() {
  const [query, setQuery] = useState("");
  const searching = Boolean(query.trim());
  const results = searching
    ? searchGuides(query)
    : guides.map(({ title, summary, icon, slug }) => ({
        title,
        detail: summary,
        icon,
        href: "/docs/" + slug,
      }));
  return (
    <div className="min-h-dvh bg-background">
      <Header />
      <main>
        <div className="overflow-hidden bg-graphite text-ink-foreground">
          <div className="relative isolate mx-auto max-w-page px-gutter py-9 sm:py-14">
            <div
              aria-hidden
              className="absolute top-1/2 right-16 -z-10 hidden size-58 -translate-y-1/2 place-items-center rounded-full border border-volt/30 ring-32 ring-volt/5 md:grid"
            >
              <Ket expression="wink" size={148} className="rotate-12" />
            </div>
            <h1 className="m-0 text-4xl font-extrabold tracking-tight sm:text-5xl">
              Fitness guides
            </h1>
            <p className="mt-3 mb-6 text-ink-muted">
              Learn how to use Fitness on the web, iPhone and Apple Watch.
            </p>
            <div className="relative max-w-xl md:w-3/5">
              <Icon
                name="search"
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label="Search guides"
                placeholder="Search guides and MCP tools"
                value={query}
                onValueChange={setQuery}
                className="min-h-13 pl-12"
              />
            </div>
            <nav
              aria-label="Quick links"
              className="mt-4 flex flex-wrap gap-x-5 gap-y-3 text-meta font-semibold text-volt"
            >
              <a href="/docs/getting-started" className="hover:underline">
                First plan
              </a>
              <a
                href="/docs/apple#import-weigh-ins-and-runs"
                className="hover:underline"
              >
                Apple Health
              </a>
              <a href="/docs/mcp#endpoints" className="hover:underline">
                MCP endpoints
              </a>
            </nav>
          </div>
        </div>
        <section
          aria-labelledby="topics"
          className="mx-auto max-w-page px-gutter pt-8 pb-16"
        >
          <h2
            id="topics"
            aria-live="polite"
            className="mt-0 mb-5 text-section-title"
          >
            {searching
              ? `${results.length} ${results.length === 1 ? "result" : "results"}`
              : "Browse by topic"}
          </h2>
          {results.length === 0 && (
            <p>
              Try a different phrase, like “run”, “saved meals” or “Apple
              Health”.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {results.map(({ href, icon, title, detail }) => (
              <a
                key={href}
                href={href}
                className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 no-underline transition-colors hover:border-emphasis sm:gap-4 sm:p-5"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-emphasis">
                  <Icon name={icon} size={22} />
                </span>
                <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                  <span className="text-card-title group-hover:text-emphasis">
                    {title}
                  </span>
                  <span className="text-meta text-secondary-foreground">
                    {detail}
                  </span>
                </span>
                <Icon
                  name="forward"
                  size={16}
                  className="mt-1 shrink-0 text-muted-foreground"
                />
              </a>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export function GuidePage({ topic }: { topic: DocTopic }) {
  const index = guides.findIndex(({ slug }) => slug === topic.slug);
  const { sections } = guides[index];
  const next = guides[index + 1];
  return (
    <div className="min-h-dvh bg-background">
      <Header />
      <main className="mx-auto grid max-w-page items-start gap-4 px-gutter pt-4 pb-16 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-10 md:pt-10">
        <nav
          aria-label="Fitness guides"
          className="grid gap-1 md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:overflow-auto"
        >
          <a
            href="/docs"
            className="flex min-h-11 items-center gap-2 font-semibold text-emphasis no-underline hover:underline"
          >
            <Icon name="back" size={16} />
            All guides
          </a>
          {guides.map(({ slug, title, icon }) => (
            <a
              key={slug}
              href={"/docs/" + slug}
              aria-current={slug === topic.slug ? "page" : undefined}
              className={cn(
                "hidden min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-meta no-underline hover:bg-accent md:flex",
                slug === topic.slug && "bg-accent font-semibold text-emphasis",
              )}
            >
              <Icon name={icon} size={18} className="shrink-0" />
              {title}
            </a>
          ))}
        </nav>
        <article className="min-w-0">
          <h1 className="mt-0 mb-5 text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">
            {topic.title}
          </h1>
          {sections.length > 1 && (
            <nav
              id="contents"
              aria-label="On this page"
              className="mb-6 flex flex-wrap gap-x-5 gap-y-2 border-y border-border py-4 text-meta font-semibold text-emphasis"
            >
              {sections.slice(1).map(({ title, id }) => (
                <a
                  key={id}
                  href={"#" + id}
                  className="underline underline-offset-4"
                >
                  {title}
                </a>
              ))}
            </nav>
          )}
          {sections.map(({ id, title, body }) => (
            <section key={id} id={id || undefined} className="scroll-mt-5">
              {id && (
                <div className="mt-9 mb-3 flex items-baseline justify-between gap-4">
                  <h2 className="m-0 text-section-title">{title}</h2>
                  {topic.slug === "mcp" && (
                    <a
                      href="#contents"
                      className="text-meta font-semibold text-emphasis hover:underline"
                    >
                      Contents
                    </a>
                  )}
                </div>
              )}
              <DocArticle body={body} />
            </section>
          ))}
          <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-meta font-semibold text-emphasis">
            <a href="/docs">All guides</a>
            {next && (
              <a
                href={"/docs/" + next.slug}
                className="flex items-center gap-2"
              >
                {next.title}
                <Icon name="arrowRight" size={18} />
              </a>
            )}
          </footer>
        </article>
      </main>
    </div>
  );
}
