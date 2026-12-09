/**
 * Writes `src/share-font-metrics.ts`: how far each character advances in
 * each Inter face the share cards use, read from the font files in
 * `assets/fonts/inter`. The cards measure text with this table, so wrapping
 * and fitting come out the same on the website and the iPhone.
 *
 * Run `bun run fonts:metrics` after changing the font files.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

/** The faces the cards draw with, by the name `share-card.ts` uses. */
const faces = {
  interMedium: "Inter-Medium.ttf",
  interSemiBold: "Inter-SemiBold.ttf",
  interBold: "Inter-Bold.ttf",
  displayBold: "InterDisplay-Bold.ttf",
  displayExtraBold: "InterDisplay-ExtraBold.ttf",
} as const;

/** The highest code point checked, above every character Inter covers. */
const lastCode = 0x1ffff;

type Tables = Map<string, { offset: number; length: number }>;

function tables(font: DataView): Tables {
  const count = font.getUint16(4);
  const found: Tables = new Map();
  for (let index = 0; index < count; index += 1) {
    const at = 12 + index * 16;
    const tag = String.fromCharCode(
      font.getUint8(at),
      font.getUint8(at + 1),
      font.getUint8(at + 2),
      font.getUint8(at + 3),
    );
    found.set(tag, {
      offset: font.getUint32(at + 8),
      length: font.getUint32(at + 12),
    });
  }
  return found;
}

function table(found: Tables, tag: string) {
  const entry = found.get(tag);
  if (!entry) throw new Error(`The font has no ${tag} table.`);
  return entry.offset;
}

/** Character to glyph, from the font's Unicode cmap subtable (format 4 or 12). */
function glyphMap(font: DataView, found: Tables) {
  const cmap = table(found, "cmap");
  const count = font.getUint16(cmap + 2);
  const subtables: { format: number; offset: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = cmap + 4 + index * 8;
    const platform = font.getUint16(at);
    const encoding = font.getUint16(at + 2);
    const offset = cmap + font.getUint32(at + 4);
    if (
      platform === 0 ||
      (platform === 3 && (encoding === 1 || encoding === 10))
    )
      subtables.push({ format: font.getUint16(offset), offset });
  }
  const twelve = subtables.find((subtable) => subtable.format === 12);
  if (twelve) {
    const groups = font.getUint32(twelve.offset + 12);
    return (code: number) => {
      for (let index = 0; index < groups; index += 1) {
        const at = twelve.offset + 16 + index * 12;
        const start = font.getUint32(at);
        const end = font.getUint32(at + 4);
        if (code >= start && code <= end)
          return font.getUint32(at + 8) + code - start;
      }
      return 0;
    };
  }
  const four = subtables.find((subtable) => subtable.format === 4);
  if (!four) throw new Error("The font has no Unicode character map.");
  const at = four.offset;
  const segments = font.getUint16(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  return (code: number) => {
    for (let index = 0; index < segments; index += 1) {
      if (code > font.getUint16(ends + index * 2)) continue;
      const start = font.getUint16(starts + index * 2);
      if (code < start) return 0;
      const delta = font.getInt16(deltas + index * 2);
      const rangeAt = rangeOffsets + index * 2;
      const rangeOffset = font.getUint16(rangeAt);
      if (rangeOffset === 0) return (code + delta) & 0xffff;
      const glyph = font.getUint16(rangeAt + rangeOffset + (code - start) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
}

function read(file: string) {
  const bytes = readFileSync(join(root, "assets/fonts/inter", file));
  const font = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = tables(font);
  return { font, found, unitsPerEm: font.getUint16(table(found, "head") + 18) };
}

/** The height of capitals as a share of the font size, the same in every face. */
function capHeight() {
  const heights = new Set(
    Object.values(faces).map((file) => {
      const { font, found, unitsPerEm } = read(file);
      return font.getInt16(table(found, "OS/2") + 88) / unitsPerEm;
    }),
  );
  if (heights.size !== 1)
    throw new Error("The faces' capitals differ in height.");
  return Math.round([...heights][0]! * 10000) / 10000;
}

/** Each printing character's advance in thousandths of an em, by code point, in one face. */
function faceAdvances(file: string) {
  const { font, found, unitsPerEm } = read(file);
  const metrics = font.getUint16(table(found, "hhea") + 34);
  const hmtx = table(found, "hmtx");
  const glyphOf = glyphMap(font, found);
  const byCode = new Map<number, number>();
  for (let code = 0x20; code <= lastCode; code += 1) {
    // Control characters and surrogates draw nothing.
    if ((code >= 0x7f && code <= 0x9f) || (code >= 0xd800 && code <= 0xdfff))
      continue;
    const glyph = glyphOf(code);
    if (glyph === 0) continue;
    const units = font.getUint16(hmtx + Math.min(glyph, metrics - 1) * 4);
    byCode.set(code, Math.round((units / unitsPerEm) * 1000));
  }
  return byCode;
}

const measured = Object.fromEntries(
  Object.entries(faces).map(([face, file]) => [face, faceAdvances(file)]),
);

/** Every character any face covers, as inclusive ranges of code points. */
const ranges: [number, number][] = [];
for (const code of [
  ...new Set(
    Object.values(measured).flatMap((advances) => [...advances.keys()]),
  ),
].sort((a, b) => a - b)) {
  const last = ranges.at(-1);
  if (last && last[1] + 1 === code) last[1] = code;
  else ranges.push([code, code]);
}

/** Each covered character's advance in one face, in the order of `ranges`; -1 where the face has no glyph. */
function advances(face: string) {
  const advances = measured[face]!;
  return ranges.flatMap(([start, end]) =>
    Array.from(
      { length: end - start + 1 },
      (_, index) => advances.get(start + index) ?? -1,
    ),
  );
}

/** The widest character in one face. */
function widest(face: string) {
  return Math.max(...measured[face]!.values());
}

const hex = (code: number) => `0x${code.toString(16)}`;
const lines = [
  "// Written by scripts/share-font-metrics.ts from assets/fonts/inter. Run `bun run fonts:metrics` to update it.",
  "",
  "/** The Inter faces share cards draw with. */",
  `export type ShareFontFace = ${Object.keys(faces)
    .map((face) => JSON.stringify(face))
    .join(" | ")};`,
  "",
  "/** The height of capitals and figures, as a share of the font size. */",
  `export const shareCapHeight = ${capHeight()};`,
  "",
  "/** Every character the faces cover, as inclusive ranges of code points, in order. */",
  `export const shareGlyphRanges: readonly (readonly [number, number])[] = [${ranges
    .map(([start, end]) => `[${hex(start)}, ${hex(end)}]`)
    .join(", ")}];`,
  "",
  "/**",
  " * Each covered character's advance in thousandths of an em, in the order",
  " * of `shareGlyphRanges`; -1 where the face has no glyph.",
  " */",
  "export const shareAdvances: Record<ShareFontFace, readonly number[]> = {",
  ...Object.keys(faces).map(
    (face) => `  ${face}: [${advances(face).join(",")}],`,
  ),
  "};",
  "",
  "/** The advance of the widest character each face covers, in thousandths of an em. */",
  "export const shareWidestAdvance: Record<ShareFontFace, number> = {",
  ...Object.keys(faces).map((face) => `  ${face}: ${widest(face)},`),
  "};",
  "",
];
writeFileSync(join(root, "src/share-font-metrics.ts"), lines.join("\n"));
