import { shareCardSize, shareColours, sharePaceRamp } from "@bent/fitness-contracts/share-card";
import type { RouteSlot } from "@bent/fitness-contracts/share-card";
import { Directory, File, Paths } from "expo-file-system";
import { PixelRatio } from "react-native";
import type Svg from "react-native-svg";
import type { ShareRouteSlot } from "../../../modules/fitness-health";

/**
 * The size, in points, of the hidden card `cardPng` exports, so the PNG is 1080 by 1920 pixels
 * on any screen. `toDataURL` draws a view at its own size without scaling it, so the view it
 * exports must be laid out at this size.
 */
export function cardExportSize() {
  const scale = PixelRatio.get();
  return { width: (shareCardSize.width * 3) / scale, height: (shareCardSize.height * 3) / scale };
}

/**
 * What an `Svg` view laid out at `size` points shows, as base64 PNG at the
 * screen's scale. At `cardExportSize` that's 1080 by 1920 pixels.
 */
export function cardPng(svg: Svg | null, size = cardExportSize()): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!svg) {
      reject(new Error("The card isn't on screen."));
      return;
    }
    svg.toDataURL((base64) => (base64 ? resolve(base64) : reject(new Error("The card couldn't be drawn."))), size);
  });
}

/**
 * Writes base64 PNG to its own folder in the app's caches, under the folder
 * `clearExports` empties when a sign-in ends.
 */
export function writeCardFile(name: string, base64: string) {
  const folder = new Directory(Paths.cache, "Exports", crypto.randomUUID());
  const file = new File(folder, name);
  file.create({ intermediates: true });
  file.write(base64, { encoding: "base64" });
  return { file, remove: () => folder.exists && folder.delete() };
}

/** What the native route drawing needs for a card's route slot. */
export function nativeRouteSlot(slot: RouteSlot, pace: { fast: number; slow: number } | null): ShareRouteSlot {
  return {
    art: slot.art,
    width: slot.width,
    height: slot.height,
    ...slot.insets,
    scale: 3,
    volt: shareColours.volt,
    ink: shareColours.ink,
    slow: sharePaceRamp[0],
    mid: sharePaceRamp[1],
    fast: sharePaceRamp[2],
    paceFast: pace?.fast ?? 240,
    paceSlow: pace?.slow ?? 420,
  };
}

/** The route PNG the native code drew, as a data URL the card's SVG can hold. */
export async function routeDataUrl(fileUrl: string) {
  const file = new File(fileUrl);
  try {
    return `data:image/png;base64,${await file.base64()}`;
  } finally {
    if (file.exists) file.delete();
  }
}
