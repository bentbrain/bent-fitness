import { describe, expect, test } from "bun:test";
import { assets, brandStoryboard } from "../plugins/launch-screen.js";

const css = await Bun.file(new URL("../global.css", import.meta.url)).text();

/** A token's value in the light or dark block of global.css. */
function token(variant: "light" | "dark", name: string) {
  const block = new RegExp(`@variant ${variant} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  return new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`).exec(block)?.[1];
}

/** An asset catalog colour as #rrggbb. */
function hex(entry: { color: { components: Record<string, string> } }) {
  const channel = (name: string) =>
    Math.round(Number(entry.color.components[name]) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${channel("red")}${channel("green")}${channel("blue")}`;
}

describe("launch screen", () => {
  const files: Record<string, string> = assets();

  test("the page colour follows the screen token in light and dark", () => {
    const { colors } = JSON.parse(files["SplashScreenBackground.colorset/Contents.json"] ?? "{}");
    expect(colors.map(hex)).toEqual([token("light", "screen"), token("dark", "screen")]);
    expect(colors[1].appearances).toEqual([{ appearance: "luminosity", value: "dark" }]);
  });

  test("the wordmark uses graphite on snow and a cyan dot on graphite", () => {
    for (const [variant, file] of [
      ["light", "wordmark-light.svg"],
      ["dark", "wordmark-dark.svg"],
    ] as const) {
      const svg = (files[`SplashScreen.imageset/${file}`] ?? "").toLowerCase();
      const fills = [...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((match) => match[1]);
      expect(fills).toEqual([token(variant, "foreground"), token(variant, "primary")]);
    }
  });

  test("the storyboard draws the named page colour", () => {
    const template =
      '<view><color key="backgroundColor" systemColor="systemBackgroundColor"/></view>\n<resources>\n</resources>';
    const branded = brandStoryboard(template);
    expect(branded).toContain('<color key="backgroundColor" name="SplashScreenBackground"/>');
    expect(branded).toContain('<namedColor name="SplashScreenBackground">');
    expect(() => brandStoryboard("<view/>")).toThrow("unexpected background");
  });
});
