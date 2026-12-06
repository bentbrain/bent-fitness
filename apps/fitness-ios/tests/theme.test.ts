import { describe, expect, test } from "bun:test";

const css = await Bun.file(new URL("../global.css", import.meta.url)).text();
const webCss = await Bun.file(new URL("../../fitness/src/styles.css", import.meta.url)).text();
const sharedCss = await Bun.file(new URL("../../../packages/design-tokens/src/tokens.css", import.meta.url)).text();

/** The value a colour token has in the light or dark block of global.css. */
function token(variant: "light" | "dark", name: string) {
  const block = new RegExp(`@variant ${variant} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  return new RegExp(`--color-${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
}

/** The website's tokens: light values in :root, dark values in its `@variant dark` block. */
const webRoot = /:root\s*\{([\s\S]*?)\n\}/.exec(webCss)?.[1] ?? "";
const webDark = /@variant dark \{([^}]*)\}/.exec(webRoot)?.[1] ?? "";
const webLight = webRoot.replace(/@variant dark \{[^}]*\}/, "").replace(/@media[^{]*\{[^}]*\}/g, "");

function webToken(variant: "light" | "dark", name: string) {
  const find = (block: string) => new RegExp(`(?:^|\\s)--${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
  const value = variant === "dark" ? (find(webDark) ?? find(webLight)) : find(webLight);
  // A value from @bent/design-tokens, such as var(--bent-color-done-deep-dark).
  const shared = /^var\((--bent-[a-z-]+)\)$/.exec(value ?? "")?.[1];
  return shared ? new RegExp(`${shared}:\\s*([^;]+);`).exec(sharedCss)?.[1]?.trim() : value;
}

/** iPhone token → website token with the same role. */
const shared: Record<string, string> = {
  screen: "background",
  card: "card",
  "card-alt": "muted",
  foreground: "foreground",
  "foreground-secondary": "secondary-foreground",
  "foreground-muted": "muted-foreground",
  border: "border",
  "border-strong": "border-strong",
  primary: "emphasis",
  "primary-strong": "emphasis-hover",
  "primary-foreground": "emphasis-foreground",
  "primary-soft": "accent",
  "primary-line": "accent-border",
  chart: "chart-1",
  volt: "volt",
  "volt-foreground": "volt-foreground",
  ink: "ink",
  "ink-foreground": "ink-foreground",
  "ink-muted": "ink-muted",
  "ink-border": "ink-border",
  "meter-track": "meter-track",
  "meter-fill": "meter-fill",
  pending: "pending",
  done: "done",
  "done-foreground": "done-soft-foreground",
  "on-done": "done-foreground",
  "done-soft": "done-soft",
  "done-border": "done-border",
  missed: "missed",
  "missed-foreground": "missed-soft-foreground",
  "on-missed": "missed-foreground",
  "missed-soft": "missed-soft",
  "missed-border": "missed-border",
  kcal: "kcal",
  "kcal-over": "kcal-over",
  protein: "protein",
  "protein-reached": "protein-reached",
  "ring-fade": "ring-fade",
  danger: "destructive",
  "run-warmup": "run-warmup",
  "run-recovery": "run-recovery",
  "run-easy": "run-easy",
  "run-tempo": "run-tempo",
  "run-fast": "run-fast",
  "run-other": "run-other",
  "session-a": "session-a",
  "session-a-foreground": "session-a-foreground",
  "session-a-soft": "session-a-soft",
  "session-a-soft-foreground": "session-a-soft-foreground",
  "session-a-bright": "session-a-bright",
  "session-b": "session-b",
  "session-b-foreground": "session-b-foreground",
  "session-b-soft": "session-b-soft",
  "session-b-soft-foreground": "session-b-soft-foreground",
  "session-b-bright": "session-b-bright",
  "session-c": "session-c",
  "session-c-foreground": "session-c-foreground",
  "session-c-soft": "session-c-soft",
  "session-c-soft-foreground": "session-c-soft-foreground",
  "session-c-bright": "session-c-bright",
  "session-run": "session-run",
  "session-run-foreground": "session-run-foreground",
  "session-run-soft": "session-run-soft",
  "session-run-soft-foreground": "session-run-soft-foreground",
  "session-run-bright": "session-run-bright",
  "session-other": "session-other",
  "session-other-foreground": "session-other-foreground",
  "session-other-soft": "session-other-soft",
  "session-other-soft-foreground": "session-other-soft-foreground",
  "session-other-bright": "session-other-bright",
};

type Variant = "light" | "dark";
const variants: readonly Variant[] = ["light", "dark"];

describe("theme", () => {
  test("light and dark use the Chalk & Volt Fitness palette", () => {
    expect(token("light", "primary")).toBe("#141612");
    expect(token("light", "primary-foreground")).toBe("#c8f53b");
    expect(token("light", "screen")).toBe("#f4f4f0");
    expect(token("light", "volt")).toBe("#c8f53b");
    expect(token("light", "ink")).toBe("#141612");
    expect(token("dark", "primary")).toBe("#c8f53b");
    expect(token("dark", "primary-foreground")).toBe("#141612");
    expect(token("dark", "screen")).toBe("#0b0c09");
    expect(token("dark", "volt")).toBe("#c8f53b");
  });

  for (const variant of variants)
    test(`${variant} tokens match the website's`, () => {
      for (const [ios, web] of Object.entries(shared)) {
        expect({ ios, web, value: token(variant, ios) }).toEqual({ ios, web, value: webToken(variant, web) });
      }
    });

  /** WCAG contrast between two #rrggbb colours. */
  function contrast(a: string, b: string) {
    const luminance = (hex: string) => {
      const channel = (i: number) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    };
    const hi = Math.max(luminance(a), luminance(b));
    const lo = Math.min(luminance(a), luminance(b));
    return (hi + 0.05) / (lo + 0.05);
  }

  const sessions = ["a", "b", "c", "run", "other"] as const;
  for (const variant of variants)
    for (const session of sessions)
      test(`${variant} session-${session} reads on its surfaces`, () => {
        const value = (name: string) => token(variant, name) ?? "";
        const colour = value(`session-${session}`);
        // Marks and chart lines on the page and on cards: 3:1 for graphics.
        expect(contrast(colour, value("screen"))).toBeGreaterThanOrEqual(3);
        expect(contrast(colour, value("card"))).toBeGreaterThanOrEqual(3);
        // Letters on a session mark, and text on its soft tint: 4.5:1.
        expect(contrast(value(`session-${session}-foreground`), colour)).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(value(`session-${session}-soft-foreground`), value(`session-${session}-soft`)),
        ).toBeGreaterThanOrEqual(4.5);
        expect(contrast(value(`session-${session}-soft-foreground`), value("card"))).toBeGreaterThanOrEqual(4.5);
      });

  // Food ring colours as Liam chose them. The rings, legend marks and centre total
  // meet 3:1 for graphics and large text. The legend's amounts and notes are small
  // text, which the app holds to 4.5:1; the pairs listed here fall short of that and
  // wait on Liam's decision, so the test fails if any other pair falls short too.
  const ringTextBelowAa = new Set(["light kcal screen", "light kcal card", "light kcal-over screen"]);
  for (const variant of variants)
    for (const ring of ["kcal", "kcal-over", "protein", "protein-reached"] as const)
      test(`${variant} ${ring} ring reads on the page`, () => {
        const value = (name: string) => token(variant, name) ?? "";
        for (const surface of ["screen", "card"] as const) {
          const ratio = contrast(value(ring), value(surface));
          expect(ratio).toBeGreaterThanOrEqual(3);
          expect(ratio >= 4.5).toBe(!ringTextBelowAa.has(`${variant} ${ring} ${surface}`));
        }
      });

  for (const variant of variants)
    test(`${variant} rings fade toward the page colour`, () => {
      expect(token(variant, "ring-fade")).toBe(token(variant, "screen"));
    });

  test("light and dark define the same tokens", () => {
    const names = (variant: "light" | "dark") =>
      [...(new RegExp(`@variant ${variant} \\{([^}]*)\\}`).exec(css)?.[1] ?? "").matchAll(/--color-([a-z-]+):/g)]
        .map((match) => match[1])
        .sort();
    expect(names("dark")).toEqual(names("light"));
    expect(names("light").length).toBeGreaterThan(20);
  });
});
