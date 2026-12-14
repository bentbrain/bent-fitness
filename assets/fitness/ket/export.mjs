/**
 * Export Bounce, the byo.fitness runner, from the approved ink rig.
 *
 * From the repository root: bun assets/fitness/ket/export.mjs
 * Requires Playwright Chromium.
 *
 * Source/ink.json holds the rig's 19 flat ink drawings and twelve authored
 * actions sampled at 30 fps: an exit from each pose to a shared planted
 * stance and an entry from that stance into each pose. Rebuild it with
 * `python3 Source/score.py` run from this folder; Source/ink.py traces the
 * drawings from Source/Original.svg and Source/moves.py stages each action.
 *
 * This script writes:
 * - packages/fitness-contracts/assets/ket/bounce.json, the compact drawings
 *   and actions the website and iPhone app play;
 * - ket-<expression>.png and -cyan.png, transparent stills for light and dark surfaces;
 * - ket-<expression>-template.png, 128 px black silhouettes with the eyes cut
 *   out, for tinted system images;
 * - ket-<expression>-watch.png, 8 × 4 sheets of transparent 104 px frames
 *   for the dark Watch screen: the held pose with one blink at frames 25 and 26, played at 16 fps
 *   forwards or in reverse;
 * - apps/fitness/src/components/ket-wink.png, the guides header's 592 px wink.
 */
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { format } from "prettier";

const root = new URL("../../../", import.meta.url);
const contracts = new URL("packages/fitness-contracts/", root);
const source = JSON.parse(
  await readFile(new URL("Source/ink.json", import.meta.url), "utf8"),
);

const expressions = ["default", "nudge", "focus", "rest", "wink", "celebrate"];
// The rig's pose names, in the order its actions are numbered.
const rigNames = ["Default", "Nudge", "Focus", "Rest", "Wink", "Celebrate"];
if (JSON.stringify(source.names) !== JSON.stringify(rigNames))
  throw Error("The rig's poses changed. Update the expression mapping.");

const number = (value, digits) => String(Number(value.toFixed(digits)) || 0);
const path = (points) =>
  "M" +
  points.map(([x, y]) => number(x, 1) + " " + number(y, 1)).join("L") +
  "Z";

const slots = source.actions.in0[0].map(([id]) => id);
const frame = (parts) => {
  let shut = 0;
  const values = parts.flatMap(([id, x, y, angle], slot) => {
    if (id !== slots[slot]) {
      if (id !== slots[slot] + ".shut")
        throw Error(`Unexpected drawing ${id} in slot ${slots[slot]}.`);
      shut |= slot === slots.indexOf("eye.R") ? 1 : 2;
    }
    return [number(x, 1), number(y, 1), number(angle, 2)];
  });
  return [shut, ...values].join(" ");
};

const bounce = {
  slots,
  art: Object.fromEntries(
    Object.entries(source.art).map(([id, points]) => [id, path(points)]),
  ),
  // One string per pose, in expression order. Frames are separated by commas;
  // each lists the closed-eye flags, then X, Y and angle for every slot.
  enter: expressions.map((_, i) =>
    source.actions["in" + i].map(frame).join(","),
  ),
  exit: expressions.map((_, i) =>
    source.actions["out" + i].map(frame).join(","),
  ),
};
await writeFile(
  new URL("assets/ket/bounce.json", contracts),
  await format(JSON.stringify(bounce), { parser: "json" }),
);

const { ketHeldFrame, ketParts, ketView } = await import(
  new URL("src/ket-live.ts", contracts).href
);

/** The scene as SVG markup, as the components draw it. */
function markup(
  frame,
  size,
  { template = false, shut = 0, cyan = false } = {},
) {
  const parts = ketParts(frame, shut);
  const shape = (part, fill) =>
    `<path d="${part.d}" transform="${part.transform}" fill="${fill}"/>`;
  const body = parts.filter((part) => !part.eye);
  const eyes = parts.filter((part) => part.eye);
  const ink = cyan ? "#50E7F5" : "#10151A";
  const accent = cyan ? "#10151A" : "#50E7F5";
  const content = template
    ? `<mask id="m"><rect x="-1000" y="-1000" width="3000" height="3000" fill="#fff"/><g transform="${ketView.origin}">${eyes.map((part) => shape(part, "#000")).join("")}</g></mask>` +
      `<g mask="url(#m)"><g transform="${ketView.origin}">${body.map((part) => shape(part, "#000")).join("")}</g></g>`
    : `<g transform="${ketView.origin}">${parts.map((part) => shape(part, part.eye ? accent : ink)).join("")}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${ketView.size} ${ketView.size}">${content}</svg>`;
}

const jobs = [];
for (const expression of expressions) {
  const held = ketHeldFrame(expression);
  const asset = (name) => new URL(`assets/ket/${name}.png`, contracts);
  jobs.push({
    file: asset(`ket-${expression}`),
    size: 128,
    frames: [markup(held, 128)],
  });
  jobs.push({
    file: asset(`ket-${expression}-cyan`),
    size: 128,
    frames: [markup(held, 128, { cyan: true })],
  });
  jobs.push({
    file: asset(`ket-${expression}-template`),
    size: 128,
    frames: [markup(held, 128, { template: true })],
  });
  jobs.push({
    file: asset(`ket-${expression}-watch`),
    size: 104,
    columns: 8,
    rows: 4,
    frames: Array.from({ length: 32 }, (_, index) =>
      markup(held, 104, {
        cyan: true,
        shut: index === 25 || index === 26 ? 3 : 0,
      }),
    ),
  });
}
jobs.push({
  file: new URL("apps/fitness/src/components/ket-wink.png", root),
  // The guides header shows the wink at 148 CSS pixels, up to 4× density.
  size: 148 * 4,
  frames: [markup(ketHeldFrame("wink"), 148 * 4, { cyan: true })],
});

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const job of jobs) {
    const png = await page.evaluate(
      async ({ frames, size, columns = 1, rows = 1 }) => {
        const sheet = Object.assign(document.createElement("canvas"), {
          width: columns * size,
          height: rows * size,
        });
        const context = sheet.getContext("2d");
        if (!context) throw Error("Bounce needs Canvas to render.");
        for (const [index, svg] of frames.entries()) {
          const image = new Image();
          image.src = "data:image/svg+xml;base64," + btoa(svg);
          await image.decode();
          context.drawImage(
            image,
            (index % columns) * size,
            Math.floor(index / columns) * size,
            size,
            size,
          );
        }
        return sheet.toDataURL("image/png").split(",")[1];
      },
      { ...job, file: undefined },
    );
    await writeFile(job.file, Buffer.from(png, "base64"));
  }
} finally {
  await browser.close();
}
