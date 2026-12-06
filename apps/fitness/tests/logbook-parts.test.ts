import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planStates } from "@bent/fitness-contracts/logbook";
import { SessionMark } from "../src/components/ui/session-mark";
import { SessionSwatch } from "../src/components/ui/session-swatch";
import { StatusCircle } from "../src/components/ui/status-circle";
import { ringArcs, TotalsRing } from "../src/components/ui/totals-ring";

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(element);

test("each status circle state has its own shape and label", () => {
  const shapes = new Set<string>();
  for (const state of planStates) {
    const html = render(createElement(StatusCircle, { state }));
    expect(html).toContain('role="img"');
    const shape = html.replace(/aria-label="[^"]*"|<title>.*<\/title>/g, "");
    shapes.add(shape.replace(/data-state="[^"]*"/, ""));
  }
  expect(shapes.size).toBe(planStates.length);
  expect(render(createElement(StatusCircle, { state: "done" }))).toContain(
    'aria-label="Done"',
  );
});

test("an added circle says so and knocks its badge out of the surface", () => {
  const html = render(
    createElement(StatusCircle, {
      state: "done",
      added: true,
      surface: "volt",
    }),
  );
  expect(html).toContain('aria-label="Added, done"');
  expect(html).toContain("fill-volt");
  expect(html).toContain("text-volt-foreground");
});

test("a hidden circle leaves the label to its row", () => {
  const html = render(
    createElement(StatusCircle, { state: "planned", hidden: true }),
  );
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toContain("role=");
  expect(html).not.toContain("<title>");
});

test("only the in-progress circle turns, and only when motion is welcome", () => {
  const html = render(createElement(StatusCircle, { state: "inProgress" }));
  expect(html).toContain("motion-safe:animate-turn");
  expect(html).toContain("motion-reduce:animate-none");
  expect(render(createElement(StatusCircle, { state: "done" }))).not.toContain(
    "animate-turn",
  );
});

test("the swatch is colour only and hidden from screen readers", () => {
  const html = render(createElement(SessionSwatch, { kind: "b" }));
  expect(html).toContain('aria-hidden="true"');
  expect(html).toContain("bg-session-b");
  expect(html).toMatch(/><\/span>$/);
});

test("the totals ring labels its count and draws one arc per session", () => {
  const html = render(
    createElement(TotalsRing, {
      title: "Strength",
      segments: [
        { kind: "a", state: "done" },
        { kind: "b", state: "notRecorded" },
        { kind: "a", state: "planned" },
        { kind: "c", state: "done", added: true },
      ],
    }),
  );
  expect(html).toContain(
    'aria-label="Strength: 1 of 3 planned done, 1 added, 1 not recorded"',
  );
  expect(html).toContain(">1/3<");
  expect(html.match(/<circle/g)?.length).toBe(4);
});

test("ring arcs start at 12 o'clock and keep a gap in a dense week", () => {
  const { arcs } = ringArcs(14, 44, 5);
  expect(arcs[0]?.dashoffset).toBe(-0);
  const [length = 0] = (arcs[0]?.dasharray ?? "").split(" ").map(Number);
  expect(length).toBeGreaterThan(0);
  expect(ringArcs(1, 44, 5).arcs[0]?.dasharray.endsWith(" 0")).toBe(true);
});

test("a session mark carries its letter, and its state as a shape", () => {
  const done = render(
    createElement(SessionMark, { kind: "run", state: "done" }),
  );
  expect(done).toContain(">R<");
  expect(done).toContain("bg-session-run");
  expect(done).toContain('aria-hidden="true"');
  const planned = render(
    createElement(SessionMark, { kind: "a", state: "planned" }),
  );
  expect(planned).toContain("border-dashed");
  expect(planned).not.toContain("bg-session-a ");
  const missed = render(
    createElement(SessionMark, {
      kind: "b",
      state: "notRecorded",
      badge: "+1",
    }),
  );
  expect(missed).toContain("line-through");
  expect(missed).toContain("border-missed");
  expect(missed).toContain(">+1<");
});
