import type { ShareContent, ShareFields, ShareTemplate } from "@bent/fitness-contracts/share";

/**
 * Pictures of share cards, drawn once each and kept while the share screen
 * is open, so choosing a card shows a finished picture instead of drawing
 * its SVG again. A card is drawn again only when what it shows changes.
 */

export type CardImageSize = "preview" | "thumb";

/**
 * A short fingerprint of the figures a card shows, the same for the same
 * figures. It changes when, say, a run's splits arrive after Share opens.
 */
export function cardContentRevision(content: ShareContent) {
  // FNV-1a over the content's JSON.
  const text = JSON.stringify(content);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(36)}.${text.length.toString(36)}`;
}

/**
 * What a picture shows: the card, its size, the figures (by
 * `cardContentRevision`), the switched-on fields and the route image drawn into it.
 */
export function cardImageKey(
  template: ShareTemplate,
  size: CardImageSize,
  revision: string,
  fields: ShareFields,
  route: number | null,
) {
  const switched = Object.entries(fields)
    .filter(([, on]) => on !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([template, size, revision, switched, route]);
}

type Entry = { template: ShareTemplate; size: CardImageSize; uri: string };

/** Card pictures by key, the least recently used dropped once there are more than `limit`. */
export class CardImages {
  private readonly entries = new Map<string, Entry>();
  private readonly failed = new Set<string>();

  constructor(private readonly limit: number) {}

  /** The picture for `key`, now the most recently used. */
  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.uri;
  }

  /** Whether `key` is drawn, or failed to draw and won't be tried again. */
  settled(key: string) {
    return this.entries.has(key) || this.failed.has(key);
  }

  hasFailed(key: string) {
    return this.failed.has(key);
  }

  add(key: string, template: ShareTemplate, size: CardImageSize, uri: string) {
    this.failed.delete(key);
    this.entries.delete(key);
    this.entries.set(key, { template, size, uri });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break;
      this.entries.delete(oldest);
    }
  }

  fail(key: string) {
    this.failed.add(key);
  }

  /** The newest picture of `template` at `size`, whatever its fields: shown while the current one is drawn. */
  latest(template: ShareTemplate, size: CardImageSize) {
    let found: string | undefined;
    for (const entry of this.entries.values())
      if (entry.template === template && entry.size === size) found = entry.uri;
    return found;
  }

  get size() {
    return this.entries.size;
  }
}

/** The first card in `wanted`, in priority order, that isn't drawn yet. */
export function nextCard<T extends { key: string }>(wanted: readonly T[], images: CardImages) {
  return wanted.find((card) => !images.settled(card.key));
}

/** A base64 PNG from `toDataURL` as a data URL an image view can show. */
export function pngDataUrl(base64: string) {
  return `data:image/png;base64,${base64.replace(/\s/g, "")}`;
}
