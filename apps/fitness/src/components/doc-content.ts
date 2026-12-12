import guide from "../../docs/user-guide.md?raw";
import mcp from "../../docs/mcp.md?raw";
import { docTopics } from "../doc-topics";

function anchor(title: string) {
  return title.toLowerCase().replaceAll(" ", "-");
}

// The web directory replaces the Markdown files' introductory navigation.
const chapters = guide.split(/^## /m).slice(1);
export const guides = docTopics.map((topic) => {
  const chapter =
    topic.slug === "mcp"
      ? mcp.replace(/^# .*\n/, "").replace(/^\[Connect\].*$/m, "")
      : (chapters
          .find((section) => section.startsWith(topic.title + "\n"))
          ?.slice(topic.title.length) ?? "");
  const sections = chapter.split(/^###? /m).map((part, index) => {
    const title = index ? part.split("\n", 1)[0] : topic.title;
    const body = (index ? part.slice(title.length) : part).trim();
    const id = index ? anchor(title) : "";
    return {
      title,
      body,
      id,
      href: `/docs/${topic.slug}${id ? "#" + id : ""}`,
    };
  });
  return { ...topic, sections };
});

export function articleHref(href: string) {
  if (href === "user-guide.md") return "/docs";
  if (href.startsWith("mcp.md")) return href.replace("mcp.md", "/docs/mcp");
  if (href.startsWith("#") || href.startsWith("user-guide.md#")) {
    const id = href.split("#")[1];
    return (
      guides
        .flatMap(({ sections }) => sections)
        .find(({ title }) => anchor(title) === id)?.href ?? href
    );
  }
  if (href.includes(".md"))
    return (
      "https://github.com/bentbrain/bent-fitness/blob/main/apps/fitness/docs/" +
      href
    );
  return href.replace(/^https:\/\/fitness\.bent\.build(?=\/|$)/, "") || "/";
}

function normalise(value: string) {
  return value.toLowerCase().replace(/[-_]/g, " ");
}

const entries = guides.flatMap(({ sections, title, summary, icon }) =>
  sections.flatMap((section) => {
    const results = [
      {
        title: section.title,
        detail: section.id ? title : summary,
        icon,
        href: section.href,
        text: normalise(
          [title, section.title, section.id ? "" : summary, section.body].join(
            " ",
          ),
        ),
      },
    ];
    for (const match of section.body.matchAll(
      /^\| `(fitness_\w+|set_up_training)`[^\n]*\|\s*([^|\n]+)\|$/gm,
    )) {
      results.push({
        title: match[1],
        detail: match[2].trim(),
        icon,
        href: "/docs/mcp#" + match[1],
        text: normalise(match[0]),
      });
    }
    return results;
  }),
);

export function searchGuides(query: string) {
  const terms = normalise(query.trim()).split(/\s+/);
  const matches = entries.filter(({ text }) =>
    terms.every((term) => text.includes(term)),
  );
  const inTitle = (title: string) =>
    Number(terms.every((term) => normalise(title).includes(term)));
  return matches.sort((a, b) => inTitle(b.title) - inTitle(a.title));
}
