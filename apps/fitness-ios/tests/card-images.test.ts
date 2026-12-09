import { describe, expect, test } from "bun:test";
import { CardImages, cardImageKey, nextCard, pngDataUrl } from "../src/screens/progress/cardImages";

describe("share card pictures", () => {
  test("name a picture by its card, size, fields and route image", () => {
    const fields = { distance: true, pace: false };
    expect(cardImageKey("splits", "preview", fields, null)).toBe(
      cardImageKey("splits", "preview", { pace: false, distance: true }, null),
    );
    expect(cardImageKey("splits", "preview", fields, null)).not.toBe(cardImageKey("splits", "thumb", fields, null));
    expect(cardImageKey("splits", "preview", fields, null)).not.toBe(
      cardImageKey("splits", "preview", { ...fields, pace: true }, null),
    );
    expect(cardImageKey("nightMap", "preview", fields, 1)).not.toBe(cardImageKey("nightMap", "preview", fields, 2));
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
