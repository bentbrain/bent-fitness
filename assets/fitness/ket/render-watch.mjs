/**
 * Render the Watch animation or the web and iPhone stills from the live renderer.
 * From the repository root: bun assets/fitness/ket/render-watch.mjs [--stills | --web-wink]
 * Requires Playwright Chromium.
 */
import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const meshDirectory = new URL(
  "../../../packages/fitness-contracts/",
  import.meta.url,
);
const webWink = process.argv.includes("--web-wink");
const bundle = await Bun.build({
  entrypoints: [fileURLToPath(new URL("src/ket-live.ts", meshDirectory))],
  target: "browser",
  minify: true,
});
if (!bundle.success || !bundle.outputs[0])
  throw Error("Ket could not be bundled.");

const browser = await chromium.launch({
  channel: "chromium",
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const page = await browser.newPage();
  const images = await page.evaluate(
    async ({ moduleSource, stills, webWink }) => {
      const url = URL.createObjectURL(
        new Blob([moduleSource], { type: "text/javascript" }),
      );
      const { createKetRenderer } = await import(url);
      URL.revokeObjectURL(url);

      // Watch strips have 32 frames, ready for forward and reverse playback.
      const columns = 8;
      const rows = 4;
      const framesPerSecond = 16;
      // The guides header displays Ket at 148 CSS pixels, up to 4× density.
      const size = webWink ? 148 * 4 : stills ? 128 : 104;
      const frame = Object.assign(document.createElement("canvas"), {
        width: size,
        height: size,
      });
      const gl = frame.getContext("webgl", {
        alpha: true,
        preserveDrawingBuffer: true,
      });
      const sheet = Object.assign(document.createElement("canvas"), {
        width: stills ? size : columns * size,
        height: stills ? size : rows * size,
      });
      const canvas = sheet.getContext("2d");
      if (!gl || !canvas) throw Error("Ket needs WebGL and Canvas to render.");

      const images = [];
      for (const expression of [
        "default",
        "nudge",
        "focus",
        "rest",
        "wink",
        "celebrate",
      ]) {
        if (webWink && expression !== "wink") continue;
        const model = createKetRenderer(gl, expression, {
          random: () => 0.3,
        });
        try {
          const suffix = stills ? "" : "-watch";
          if (stills) {
            model.draw(0, { x: 0, y: 0 });
          } else {
            canvas.clearRect(0, 0, sheet.width, sheet.height);
            for (let index = 0; index < columns * rows; index++) {
              model.draw(index / framesPerSecond, { x: 0, y: 0 });
              canvas.drawImage(
                frame,
                (index % columns) * size,
                Math.floor(index / columns) * size,
              );
            }
          }
          if (gl.getError() !== gl.NO_ERROR)
            throw Error("Ket failed to render.");
          images.push([
            expression + suffix,
            (stills ? frame : sheet).toDataURL("image/png").split(",")[1],
          ]);
          if (stills && !webWink) {
            // Monochrome templates use transparent holes for the face.
            const mask = canvas.createImageData(size, size);
            canvas.clearRect(0, 0, size, size);
            canvas.drawImage(frame, 0, 0);
            const pixels = canvas.getImageData(0, 0, size, size).data;
            for (let i = 0; i < pixels.length; i += 4) {
              const coverage = Math.max(
                0,
                Math.min(1, (pixels[i + 1] - 22) / (223 - 22)),
              );
              mask.data[i + 3] = pixels[i + 3] * coverage;
            }
            canvas.putImageData(mask, 0, 0);
            images.push([
              expression + "-template",
              sheet.toDataURL("image/png").split(",")[1],
            ]);
          }
        } finally {
          model.dispose();
        }
      }
      return images;
    },
    {
      moduleSource: await bundle.outputs[0].text(),
      stills: webWink || process.argv.includes("--stills"),
      webWink,
    },
  );

  for (const [expression, png] of images) {
    await writeFile(
      webWink
        ? new URL(
            "../../../apps/fitness/src/components/ket-wink.png",
            import.meta.url,
          )
        : new URL(`assets/ket/ket-${expression}.png`, meshDirectory),
      Buffer.from(png, "base64"),
    );
  }
} finally {
  await browser.close();
}
