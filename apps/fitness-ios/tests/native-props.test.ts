import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * React Native passes a native view's props and its style together, and
 * reads any prop named like a style key as that style. A view prop called
 * `start` became the view's left inset. So no native view prop may share a
 * name with a style key.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const modules = join(root, "modules");

function swiftFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ["Tests", ".build", "node_modules"].includes(entry.name) ? [] : swiftFiles(path);
    return entry.name.endsWith(".swift") ? [path] : [];
  });
}

/** Every `Prop("name")` an Expo module declares for its views, with the file it's in. */
function nativeViewProps() {
  return swiftFiles(modules).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\bProp\(\s*"([^"]+)"\s*\)/g)].map((match) => ({
      name: match[1]!,
      file: relative(root, file),
    })),
  );
}

/** The style keys React Native sends to native views, read from its own attribute list. */
function styleKeys() {
  const reactNative = dirname(createRequire(join(root, "package.json")).resolve("react-native/package.json"));
  const source = readFileSync(join(reactNative, "Libraries/Components/View/ReactNativeStyleAttributes.js"), "utf8");
  const body = /const ReactNativeStyleAttributes[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
  return new Set([...body.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]!));
}

describe("native view props", () => {
  const keys = styleKeys();

  test("React Native's style keys are read", () => {
    for (const key of ["start", "end", "top", "left", "flex", "width", "height", "marginStart", "paddingTop"])
      expect(keys).toContain(key);
    for (const key of ["position", "display", "opacity", "transform", "inset", "zIndex"]) expect(keys).toContain(key);
  });

  test("the app's native views declare props", () => {
    const names = nativeViewProps().map((prop) => prop.name);
    expect(names).toContain("startedAt");
    expect(names).toContain("chart");
  });

  test("no native view prop is named like a style key", () => {
    expect(nativeViewProps().filter((prop) => keys.has(prop.name))).toEqual([]);
  });
});
