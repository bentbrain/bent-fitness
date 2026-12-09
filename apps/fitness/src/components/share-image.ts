import { useEffect, useState } from "react";
import {
  shareCardScale,
  shareCardSize,
  shareFontFamilies,
} from "@bent/fitness-contracts/share-card";
import displayBold from "@bent/fitness-contracts/fonts/inter/InterDisplay-Bold.woff2";
import displayExtraBold from "@bent/fitness-contracts/fonts/inter/InterDisplay-ExtraBold.woff2";
import interMedium from "@bent/fitness-contracts/fonts/inter/Inter-Medium.woff2";
import interSemiBold from "@bent/fitness-contracts/fonts/inter/Inter-SemiBold.woff2";
import interBold from "@bent/fitness-contracts/fonts/inter/Inter-Bold.woff2";

/**
 * Turns share cards into images in the browser. A card's SVG carries Inter
 * and Inter Display as embedded `@font-face` rules, because an SVG shown as
 * an image can't load anything outside itself.
 */

const faces = [
  { family: shareFontFamilies.display, url: displayBold, weight: 700 },
  { family: shareFontFamilies.display, url: displayExtraBold, weight: 800 },
  { family: shareFontFamilies.text, url: interMedium, weight: 500 },
  { family: shareFontFamilies.text, url: interSemiBold, weight: 600 },
  { family: shareFontFamilies.text, url: interBold, weight: 700 },
];

async function base64Of(url: string) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`The card font didn't load (${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

let fontCss: Promise<string> | undefined;

/** The `@font-face` rules for the cards, fetched once per page load. */
function loadFontCss() {
  fontCss ??= Promise.all(
    faces.map(
      async ({ family, url, weight }) =>
        `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${await base64Of(url)}) format("woff2")}`,
    ),
  ).then(
    (rules) => rules.join(""),
    (error: unknown) => {
      // A later attempt fetches the fonts again.
      fontCss = undefined;
      throw error;
    },
  );
  return fontCss;
}

export type FontState =
  { state: "loading" } | { state: "ready"; css: string } | { state: "failed" };

/** The cards' embedded font, loading when first asked for. */
export function useShareFontCss(attempt: number): FontState {
  const [font, setFont] = useState<FontState>({ state: "loading" });
  useEffect(() => {
    let current = true;
    setFont({ state: "loading" });
    loadFontCss().then(
      (css) => current && setFont({ state: "ready", css }),
      () => current && setFont({ state: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [attempt]);
  return font;
}

const svgBlob = (svg: string) => new Blob([svg], { type: "image/svg+xml" });

/** A Blob URL for an SVG, revoked when the SVG changes or the caller goes. */
export function useSvgUrl(svg: string | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!svg) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(svgBlob(svg));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [svg]);
  return url;
}

/** A card's SVG drawn to a 1080 by 1920 PNG. Transparent cards stay clear. */
export async function pngOf(svg: string): Promise<Blob> {
  const width = shareCardSize.width * shareCardScale;
  const height = shareCardSize.height * shareCardScale;
  const url = URL.createObjectURL(svgBlob(svg));
  try {
    const image = new Image(width, height);
    image.src = url;
    await image.decode();
    // Embedded fonts can apply a frame after the image decodes.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser has no 2D canvas.");
      context.drawImage(image, 0, 0, width, height);
      return await canvas.convertToBlob({ type: "image/png" });
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser has no 2D canvas.");
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("The PNG wasn't made.")),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Starts a download of `blob` as `name`. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started reading the URL by the next task.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Whether this browser can put a PNG on the clipboard. */
export function canCopyImage() {
  return (
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function"
  );
}

/** Whether this browser's share sheet takes a PNG file. */
export function canShareImage() {
  if (typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({
      files: [new File([], "card.png", { type: "image/png" })],
    });
  } catch {
    return false;
  }
}
