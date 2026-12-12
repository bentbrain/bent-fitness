import Markdown, { RuleType, type MarkdownToJSX } from "markdown-to-jsx";
import type { ComponentProps } from "react";
import { articleHref } from "./doc-content";

function ArticleLink({ href = "", ...props }: ComponentProps<"a">) {
  return (
    <a
      {...props}
      href={articleHref(href)}
      className="font-semibold text-foreground underline underline-offset-4"
    />
  );
}

const options: MarkdownToJSX.Options = {
  disableParsingRawHTML: true,
  forceBlock: true,
  wrapper: null,
  overrides: {
    a: ArticleLink,
    p: { props: { className: "m-0" } },
    ol: {
      props: {
        className:
          "m-0 grid list-decimal gap-3 pl-6 marker:font-bold marker:text-foreground",
      },
    },
    ul: { props: { className: "m-0 grid list-disc gap-3 pl-6" } },
    pre: {
      props: {
        className:
          "m-0 overflow-x-auto rounded-lg bg-graphite p-4 text-ink-foreground",
      },
    },
    code: { props: { className: "font-mono text-sm" } },
    strong: { props: { className: "font-semibold text-foreground" } },
  },
  // Stack each record with its own column labels on narrow screens.
  renderRule(next, node, render, state) {
    if (node.type !== RuleType.table) return next();
    const labels = node.header.map((cell) => render(cell, state));
    return (
      <table
        key={state.key}
        className="w-full table-fixed border-collapse text-start text-meta max-sm:block"
      >
        <colgroup className="max-sm:hidden">
          {labels.length === 4 ? (
            <>
              <col className="w-[33%]" />
              <col className="w-[13%]" />
              <col className="w-1/5" />
              <col />
            </>
          ) : (
            <>
              <col className="w-1/3" />
              <col span={labels.length - 1} />
            </>
          )}
        </colgroup>
        <thead className="bg-accent text-foreground max-sm:sr-only">
          <tr>
            {labels.map((label, i) => (
              <th key={i} scope="col" className="p-3 text-left">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {node.cells.map((row, i) => {
            const first = row[0][0];
            const id =
              first?.type === RuleType.codeInline &&
              /^(fitness_\w+|set_up_training)$/.test(first.text)
                ? first.text
                : undefined;
            return (
              <tr
                key={i}
                id={id}
                className="scroll-mt-4 border-b border-border target:bg-accent max-sm:block max-sm:py-3"
              >
                {row.map((cell, j) => (
                  <td
                    key={j}
                    className="p-3 align-top first:font-semibold first:text-foreground max-sm:block max-sm:px-0 max-sm:py-1"
                  >
                    <span
                      aria-hidden
                      className="mr-2 font-semibold text-muted-foreground sm:hidden"
                    >
                      {labels[j]}
                    </span>
                    {render(cell, state)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  },
};

export function DocArticle({ body }: { body: string }) {
  return (
    <div className="grid gap-4 leading-relaxed wrap-anywhere text-secondary-foreground [&>*]:min-w-0">
      <Markdown options={options}>{body}</Markdown>
    </div>
  );
}
