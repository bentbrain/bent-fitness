import { describe, expect, test } from "bun:test";
import { runShareContent } from "@bent/fitness-contracts/share";
import {
  CardImages,
  cardContentRevision,
  cardImageKey,
  nextCard,
  pngDataUrl,
} from "../src/screens/progress/cardImages";

describe("share card pictures", () => {
  test("name a picture by its card, size, figures, fields and route image", () => {
    const fields = { distance: true, pace: false };
    const key = (...args: Partial<Parameters<typeof cardImageKey>>) =>
      cardImageKey(
        args[0] ?? "splits",
        args[1] ?? "preview",
        args[2] ?? "r1",
        args[3] ?? fields,
        args[4] === undefined ? null : args[4],
      );
    expect(key()).toBe(key("splits", "preview", "r1", { pace: false, distance: true }));
    expect(key()).not.toBe(key("splits", "thumb"));
    expect(key()).not.toBe(key("splits", "preview", "r2"));
    expect(key()).not.toBe(key("splits", "preview", "r1", { ...fields, pace: true }));
    expect(key("nightMap", "preview", "r1", fields, 1)).not.toBe(key("nightMap", "preview", "r1", fields, 2));
  });

  test("draw a card again when its figures arrive after Share opens", () => {
    const run = { date: "2026-12-09", minutes: 43, distanceKm: 8.4 };
    const splits = Array.from({ length: 8 }, () => ({ seconds: 305, metres: 1000 }));
    const details = { movingSeconds: 2580, elapsedSeconds: 2600, splits, series: [] };
    // Share opens before the run's stored details load, then they arrive.
    const before = runShareContent({ name: "Easy run", run });
    const same = runShareContent({ name: "Easy run", run: { ...run } });
    const after = runShareContent({ name: "Easy run", run, details });
    expect(cardContentRevision(before)).toBe(cardContentRevision(same));
    expect(cardContentRevision(before)).not.toBe(cardContentRevision(after));
    const fields = { splits: true };
    const images = new CardImages(4);
    const drawn = cardImageKey("splits", "preview", cardContentRevision(before), fields, null);
    images.add(drawn, "splits", "preview", "data:empty");
    const wanted = [{ key: cardImageKey("splits", "preview", cardContentRevision(after), fields, null) }];
    expect(nextCard(wanted, images)).toBe(wanted[0]);
  });

  test("keep the most recently used pictures up to the limit", () => {
    const images = new CardImages(2);
    images.add("a", "volt", "preview", "data:a");
    images.add("b", "splits", "preview", "data:b");
    // Using a makes b the oldest.
    expect(images.get("a")).toBe("data:a");
    images.add("c", "bigNumbers", "preview", "data:c");
    expect(images.size).toBe(2);
    expect(images.get("b")).toBeUndefined();
    expect(images.get("a")).toBe("data:a");
    expect(images.get("c")).toBe("data:c");
  });

  test("show the newest picture of a card while its new fields are drawn", () => {
    const images = new CardImages(8);
    images.add("old", "splits", "preview", "data:old");
    images.add("thumb", "splits", "thumb", "data:thumb");
    images.add("new", "splits", "preview", "data:new");
    expect(images.latest("splits", "preview")).toBe("data:new");
    expect(images.latest("splits", "thumb")).toBe("data:thumb");
    expect(images.latest("volt", "preview")).toBeUndefined();
  });

  test("draw the first card in order that isn't drawn, and don't retry one that failed", () => {
    const images = new CardImages(8);
    const wanted = [{ key: "chosen" }, { key: "thumb" }, { key: "other" }];
    expect(nextCard(wanted, images)).toEqual({ key: "chosen" });
    images.add("chosen", "volt", "preview", "data:chosen");
    images.fail("thumb");
    expect(images.hasFailed("thumb")).toBe(true);
    expect(nextCard(wanted, images)).toEqual({ key: "other" });
    images.add("other", "splits", "preview", "data:other");
    expect(nextCard(wanted, images)).toBeUndefined();
    // A picture drawn later clears the failure.
    images.add("thumb", "volt", "thumb", "data:thumb");
    expect(images.hasFailed("thumb")).toBe(false);
  });

  test("turn the PNG iOS returns into a data URL without line breaks", () => {
    expect(pngDataUrl("iVBO\nRw0K\r\nGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
  });
});
