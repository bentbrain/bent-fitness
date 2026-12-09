import {
  liftStickerRows,
  shareCopy,
  shareTemplateInfo,
  templateStats,
} from "./share";
import type {
  RunShareContent,
  ShareContent,
  ShareExercise,
  ShareFields,
  ShareStat,
  ShareTemplate,
  WorkoutShareContent,
} from "./share";
import {
  shareAdvances,
  shareCapHeight,
  shareGlyphRanges,
  shareWidestAdvance,
} from "./share-font-metrics";
import type { ShareFontFace } from "./share-font-metrics";

/**
 * Draws share cards as SVG, the same on the website and the iPhone. A card
 * is 360 by 640 units, an Instagram Story's 9:16, and exports at three
 * times that: 1080 by 1920 pixels.
 *
 * Figures and names are set in Inter Display, labels and lists in Inter.
 * Every figure on a card has one size and weight. The layout measures text
 * with each face's advance widths from `share-font-metrics.ts`, read from
 * the font files both apps bundle, so it needs no renderer.
 *
 * Cards draw no SVG filters: the iPhone renders a filter as several
 * full-card bitmaps per element. Transparent cards carry one soft dark
 * gradient behind their words instead.
 *
 * Cards that draw the route take an image of it from the app, sized to the
 * card's `routeSlot`. The iPhone draws that image from Apple Health, so the
 * route's coordinates never reach this code.
 */

export const shareCardSize = { width: 360, height: 640 } as const;
/** Export pixels per card unit. */
export const shareCardScale = 3;

const ink = "#141612";
const volt = "#c8f53b";
const white = "#ffffff";
const chalk = "#f4f4f0";
/** The dark-mode pace ramp, slow to fast, as the run results map draws it. */
export const sharePaceRamp = ["#226880", "#28acd0", "#acf0fe"] as const;
export const shareColours = { ink, volt } as const;

/** The font families the cards name. The apps load them from `assets/fonts/inter`. */
export const shareFontFamilies = {
  text: "Inter",
  display: "Inter Display",
} as const;

/** A font as an SVG text element sets it. `spacing` is letter spacing in card units. */
export type ShareFont = {
  family: string;
  weight: number;
  size: number;
  spacing?: number;
};

function faceOf(font: ShareFont): ShareFontFace {
  if (font.family === shareFontFamilies.display)
    return font.weight >= 800 ? "displayExtraBold" : "displayBold";
  return font.weight >= 700
    ? "interBold"
    : font.weight >= 600
      ? "interSemiBold"
      : "interMedium";
}

/** Each covered character's position in the advance table. */
const glyphIndex = (() => {
  const index = new Map<number, number>();
  let at = 0;
  for (const [start, end] of shareGlyphRanges)
    for (let code = start; code <= end; code += 1) index.set(code, at++);
  return index;
})();

/**
 * Chinese, Japanese and Korean characters and fullwidth forms, which fallback
 * fonts draw about one em wide.
 */
const fullwidth: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff01, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3fffd],
];

/** Halfwidth katakana, Hangul and symbols, which fallback fonts draw about half an em wide. */
const halfwidth: readonly (readonly [number, number])[] = [
  [0xff61, 0xffdc],
  [0xffe8, 0xffee],
];

const within = (ranges: typeof fullwidth, code: number) =>
  ranges.some(([start, end]) => code >= start && code <= end);

/**
 * A character's advance in thousandths of an em. One the face doesn't
 * cover is drawn in another font, so it counts a little wider than that
 * font draws it: 1.1 em for a Chinese, Japanese or Korean character, 0.55 em
 * for a halfwidth one, and as wide as the face's widest character for any
 * other, such as an emoji. Text then shrinks or shortens to fit instead of
 * running off the card.
 */
function advance(face: ShareFontFace, code: number) {
  const at = glyphIndex.get(code);
  const known = at === undefined ? -1 : shareAdvances[face][at]!;
  if (known >= 0) return known;
  if (within(fullwidth, code)) return 1100;
  if (within(halfwidth, code)) return 550;
  return shareWidestAdvance[face];
}

/** The width a line of text takes, without kerning, which only narrows it. */
export function textWidth(value: string, font: ShareFont) {
  const face = faceOf(font);
  let width = 0;
  for (const char of value)
    width +=
      (advance(face, char.codePointAt(0)!) / 1000) * font.size +
      (font.spacing ?? 0);
  return width;
}

/** The height of capitals and figures above the baseline. */
function cap(font: ShareFont) {
  return Math.round(font.size * shareCapHeight * 100) / 100;
}

/** `value` cut to fit `width`, ending in an ellipsis when cut. */
function fit(value: string, font: ShareFont, width: number) {
  if (textWidth(value, font) <= width) return value;
  const chars = [...value];
  for (let count = chars.length - 1; count > 0; count -= 1) {
    const shown = `${chars.slice(0, count).join("").trimEnd()}…`;
    if (textWidth(shown, font) <= width) return shown;
  }
  return "…";
}

/** `value` broken into at most `lines` lines that fit `width`. */
function wrap(value: string, font: ShareFont, width: number, lines = 2) {
  const out: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, font) <= width) line = next;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length <= lines) return out.map((part) => fit(part, font, width));
  const kept = out.slice(0, lines);
  kept[lines - 1] = fit(
    `${kept[lines - 1]} ${out.slice(lines).join(" ")}`,
    font,
    width,
  );
  return kept;
}

export function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const r = (value: number) => Math.round(value * 100) / 100;

/** Inter at `size` and `weight`. */
const inter = (size: number, weight: number, spacing = 0): ShareFont => ({
  family: shareFontFamilies.text,
  weight,
  size,
  spacing,
});
/** Inter Display at `size` and `weight`, tracked in a little as large type is. */
const display = (size: number, weight: number): ShareFont => ({
  family: shareFontFamilies.display,
  weight,
  size,
  spacing: r(-size * (size >= 24 ? 0.016 : 0.014)),
});
/** Small capitals over a section, such as the date or "Exercises". */
const eyebrowFont = inter(11, 600, 1.2);
const brandFont = inter(11.5, 600, 0.2);

type Anchor = "start" | "middle" | "end";

function textEl(
  value: string,
  x: number,
  baseline: number,
  font: ShareFont,
  fill: string,
  anchor: Anchor = "start",
) {
  return `<text x="${r(x)}" y="${r(baseline)}" font-family="${font.family}" font-size="${font.size}" font-weight="${font.weight}"${font.spacing ? ` letter-spacing="${font.spacing}"` : ""} fill="${fill}"${anchor === "start" ? "" : ` text-anchor="${anchor}"`}>${escapeXml(value)}</text>`;
}

/** The colours a card's words and lines take. */
type Tone = {
  /** Names and figures. */
  text: string;
  /** Labels over figures. */
  label: string;
  /** The date over the name. */
  date: string;
  /** Section headings, such as "Exercises". */
  section: string;
  rule: string;
  brand: string;
  /** List rows: names, the sets and reps beside them, the dotted leader between. */
  row: string;
  scheme: string;
  dots: string;
  /** The highlight: the fastest split, an exercise's weight. */
  accent: string;
  /** Bars other than the highlighted ones. */
  bar: string;
};
const tones = {
  dark: {
    text: white,
    label: "rgba(244,244,240,0.58)",
    date: volt,
    section: "rgba(244,244,240,0.56)",
    rule: "rgba(255,255,255,0.14)",
    brand: "rgba(244,244,240,0.64)",
    row: chalk,
    scheme: "rgba(244,244,240,0.56)",
    dots: "rgba(244,244,240,0.16)",
    accent: volt,
    bar: "rgba(255,255,255,0.88)",
  },
  photo: {
    text: white,
    label: "rgba(255,255,255,0.72)",
    date: volt,
    section: "rgba(255,255,255,0.72)",
    rule: "rgba(255,255,255,0.2)",
    brand: "rgba(255,255,255,0.8)",
    row: "rgba(255,255,255,0.8)",
    scheme: "rgba(255,255,255,0.74)",
    dots: "rgba(255,255,255,0.32)",
    accent: volt,
    bar: "rgba(255,255,255,0.88)",
  },
  volt: {
    text: ink,
    label: "rgba(20,22,18,0.62)",
    date: "rgba(20,22,18,0.64)",
    section: "rgba(20,22,18,0.62)",
    rule: "rgba(20,22,18,0.22)",
    brand: "rgba(20,22,18,0.72)",
    row: ink,
    scheme: "rgba(20,22,18,0.62)",
    dots: "rgba(20,22,18,0.3)",
    accent: ink,
    bar: "rgba(20,22,18,0.3)",
  },
} satisfies Record<string, Tone>;

/** A block of a card: its height and how to draw it with its top at `y`. */
type Block = { height: number; draw: (y: number) => string };
const empty: Block = { height: 0, draw: () => "" };

/** Blocks stacked downward, `gap` apart; empty ones take no room. */
function stack(blocks: Block[], gap: number | number[]): Block {
  const shown = blocks
    .map((block, index) => ({
      block,
      gap: Array.isArray(gap) ? (gap[index - 1] ?? 0) : gap,
    }))
    .filter(({ block }) => block.height > 0);
  const height = shown.reduce(
    (total, { block, gap: above }, index) =>
      total + block.height + (index ? above : 0),
    0,
  );
  return {
    height,
    draw: (top) => {
      let y = top;
      return shown
        .map(({ block, gap: above }, index) => {
          if (index) y += above;
          const out = block.draw(y);
          y += block.height;
          return out;
        })
        .join("");
    },
  };
}

type Frame = { x: number; width: number; align: "start" | "middle" };
const anchorX = (frame: Frame) =>
  frame.align === "start" ? frame.x : frame.x + frame.width / 2;

/** One line of text whose top is the top of its capitals. */
function line(
  value: string,
  font: ShareFont,
  frame: Frame,
  fill: string,
): Block {
  return {
    height: cap(font),
    draw: (y) =>
      textEl(
        fit(value, font, frame.width),
        anchorX(frame),
        y + cap(font),
        font,
        fill,
        frame.align,
      ),
  };
}

const section = (tone: Tone, value: string, frame: Frame) =>
  line(value.toUpperCase(), eyebrowFont, frame, tone.section);

/** The date over the name, either left out when switched off. */
function header(
  tone: Tone,
  content: ShareContent,
  fields: ShareFields,
  frame: Frame,
  font: ShareFont,
): Block {
  const lines =
    fields.name !== false ? wrap(content.name, font, frame.width) : [];
  const leading = Math.round(font.size * 1.2);
  const title: Block = lines.length
    ? {
        height: cap(font) + (lines.length - 1) * leading,
        draw: (y) =>
          lines
            .map((part, index) =>
              textEl(
                part,
                anchorX(frame),
                y + cap(font) + index * leading,
                font,
                tone.text,
                frame.align,
              ),
            )
            .join(""),
      }
    : empty;
  return stack(
    [
      fields.date !== false
        ? line(content.date.toUpperCase(), eyebrowFont, frame, tone.date)
        : empty,
      title,
    ],
    // The name's baseline sits 30 below the date's.
    30 - cap(font),
  );
}

/** A figure as the card writes it, such as `5:02 /km`. */
const statText = (stat: ShareStat) =>
  stat.unit ? `${stat.value} ${stat.unit}` : stat.value;

type Grid = {
  columns: number;
  label: ShareFont;
  /** The size figures start at; all of them step down together when one doesn't fit. */
  value: number;
  columnGap: number;
  rowGap: number;
};

/** The size at which every figure fits its column, at most `size`. */
function figureSize(values: string[], size: number, room: number) {
  let at = size;
  while (
    at > 10 &&
    values.some((value) => textWidth(value, display(at, 800)) > room)
  )
    at -= 0.5;
  return at;
}

/** Figures with their labels above, in rows of `columns`, every figure the same size. */
function statGrid(
  tone: Tone,
  stats: ShareStat[],
  frame: Frame,
  grid: Grid,
): Block {
  if (!stats.length) return empty;
  const columns = Math.min(grid.columns, stats.length);
  const width = (frame.width - grid.columnGap * (columns - 1)) / columns;
  const values = stats.map(statText);
  const font = display(figureSize(values, grid.value, width), 800);
  // Label baseline to figure baseline, from the figures' starting size so the rows keep their rhythm.
  const drop = Math.round(grid.value * 0.96) + 5;
  const rowHeight = cap(grid.label) + drop;
  const pitch = grid.label.size + drop + grid.rowGap;
  const rows = Math.ceil(stats.length / columns);
  return {
    height: (rows - 1) * pitch + rowHeight,
    draw: (y) =>
      stats
        .map((stat, index) => {
          const cell: Frame = {
            x: frame.x + (index % columns) * (width + grid.columnGap),
            width,
            align: frame.align,
          };
          const top = y + Math.floor(index / columns) * pitch;
          const labelBaseline = top + cap(grid.label);
          return (
            textEl(
              fit(stat.label, grid.label, width),
              anchorX(cell),
              labelBaseline,
              grid.label,
              tone.label,
              frame.align,
            ) +
            textEl(
              values[index]!,
              anchorX(cell),
              labelBaseline + drop,
              font,
              tone.text,
              frame.align,
            )
          );
        })
        .join(""),
  };
}

function rule(tone: Tone, frame: Frame): Block {
  return {
    height: 1,
    draw: (y) =>
      `<rect x="${frame.x}" y="${r(y)}" width="${frame.width}" height="1" fill="${tone.rule}"/>`,
  };
}

/** A part on a row's right, such as `4 × 8` or `80 kg`. */
type Part = { value: string; font: ShareFont; fill: string };

/**
 * Rows of a name on the left and parts on the right, joined by a dotted
 * leader, `step` apart.
 */
function dottedRows(
  tone: Tone,
  rows: { name: string; nameFill?: string; parts: Part[] }[],
  frame: Frame,
  nameFont: ShareFont,
  step: number,
): Block {
  if (!rows.length) return empty;
  const tallest = Math.max(
    cap(nameFont),
    ...rows.flatMap((row) => row.parts.map((part) => cap(part.font))),
  );
  return {
    height: (rows.length - 1) * step + tallest,
    draw: (y) =>
      rows
        .map((row, index) => {
          const baseline = y + tallest + index * step;
          let right = frame.x + frame.width;
          const parts = [...row.parts]
            .reverse()
            .map((part, at) => {
              if (at) right -= 9;
              const out = textEl(
                part.value,
                right,
                baseline,
                part.font,
                part.fill,
                "end",
              );
              right -= textWidth(part.value, part.font);
              return out;
            })
            .join("");
          const name = fit(
            row.name,
            nameFont,
            right - frame.x - (row.parts.length ? 12 : 0),
          );
          const start = frame.x + textWidth(name, nameFont) + 10;
          const end = right - 10;
          return (
            textEl(
              name,
              frame.x,
              baseline,
              nameFont,
              row.nameFill ?? tone.row,
            ) +
            (row.parts.length && end - start > 10
              ? `<line x1="${r(start)}" y1="${r(baseline - 3.5)}" x2="${r(end)}" y2="${r(baseline - 3.5)}" stroke="${tone.dots}" stroke-width="1.5" stroke-dasharray="1.4 5.2" stroke-linecap="round"/>`
              : "") +
            parts
          );
        })
        .join(""),
  };
}

const pace = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Each kilometre's pace as a bar from the left, its number before it and
 * its pace after, the fastest in the accent. Rows get closer for long runs;
 * when they're too close for words, the bars stand alone.
 */
function splitRows(
  tone: Tone,
  splits: number[],
  frame: Frame,
  step: number,
): Block {
  if (splits.length < 2) return empty;
  const quickest = Math.min(...splits);
  const slowest = Math.max(...splits);
  const span = slowest - quickest || 1;
  const words = step >= 14;
  const number = (fast: boolean) => inter(12, fast ? 700 : 600);
  const paceFont = (fast: boolean) => inter(13, fast ? 700 : 600);
  const top = words ? cap(paceFont(true)) : 0;
  const barHeight = words ? 10 : Math.max(1, Math.min(10, step * 0.55));
  const barLeft = words ? frame.x + 24 : frame.x;
  const barRoom = words
    ? frame.width - 24 - (textWidth("00:00", paceFont(true)) + 12)
    : frame.width;
  return {
    height: (splits.length - 1) * step + (words ? top : barHeight),
    draw: (y) =>
      splits
        .map((seconds, index) => {
          const fast = seconds === quickest;
          const share = 0.62 + 0.38 * ((slowest - seconds) / span);
          const baseline = y + top + index * step;
          const barTop = words ? baseline - 9 : y + index * step;
          return (
            (words
              ? textEl(
                  String(index + 1),
                  frame.x,
                  baseline,
                  number(fast),
                  fast ? tone.accent : tone.label,
                )
              : "") +
            `<rect x="${r(barLeft)}" y="${r(barTop)}" width="${r(barRoom * share)}" height="${r(barHeight)}" rx="${r(barHeight / 2)}" fill="${fast ? tone.accent : tone.bar}"/>` +
            (words
              ? textEl(
                  pace(seconds),
                  frame.x + frame.width,
                  baseline,
                  paceFont(fast),
                  fast ? tone.accent : tone.text,
                  "end",
                )
              : "")
          );
        })
        .join(""),
  };
}

/** Pace by kilometre as a small chart of columns under a heading, the fastest in the accent. */
function splitChart(tone: Tone, splits: number[], frame: Frame): Block {
  if (splits.length < 2) return empty;
  const quickest = Math.min(...splits);
  const slowest = Math.max(...splits);
  const span = slowest - quickest || 1;
  // Narrower gaps for long runs, so every kilometre keeps a column.
  const gap = Math.min(5, (frame.width / splits.length) * 0.3);
  const width = (frame.width - gap * (splits.length - 1)) / splits.length;
  const height = 48;
  const bars: Block = {
    height,
    draw: (y) =>
      splits
        .map((seconds, index) => {
          const h = Math.round(
            height * (0.3 + 0.7 * ((slowest - seconds) / span)),
          );
          return `<rect x="${r(frame.x + index * (width + gap))}" y="${r(y + height - h)}" width="${r(width)}" height="${h}" rx="${r(Math.min(3, width / 2))}" fill="${seconds === quickest ? tone.accent : tone.bar}"/>`;
        })
        .join(""),
  };
  return stack([section(tone, "Km splits", frame), bars], 14);
}

/** The volt square and the name, on the card's one alignment. */
function brand(tone: Tone, frame: Frame, stroke = ink): Block {
  const words = "bent fitness";
  const width = 12 + 7 + textWidth(words, brandFont);
  return {
    height: 12,
    draw: (y) => {
      const left =
        frame.align === "start" ? frame.x : frame.x + (frame.width - width) / 2;
      return (
        `<rect x="${r(left)}" y="${r(y)}" width="12" height="12" rx="3" fill="${volt}" stroke="${stroke}" stroke-width="1.5"/>` +
        textEl(words, left + 19, y + 9.5, brandFont, tone.brand)
      );
    },
  };
}

const margin = 28;
const full: Frame = {
  x: margin,
  width: shareCardSize.width - margin * 2,
  align: "start",
};
const centred: Frame = { ...full, align: "middle" };

/** Where every card's first line starts and its brand sits. */
const headerTop = 36;
const brandTop = 596.5;
/** Room between a card's last words and the brand under them. */
const brandGap = 34;
/** Room around a rule, and between sections. */
const gap = 18;

/** Where a card draws the route, in card units. Null when the card draws none. */
export type RouteSlot = {
  /**
   * How to draw it: `nightMap` is dark map tiles with a volt line, `paceMap`
   * dark tiles with the line coloured by pace, `sticker` a volt line on a
   * clear background, `inkLine` an ink line on a clear background.
   */
  art: "nightMap" | "paceMap" | "sticker" | "inkLine";
  x: number;
  y: number;
  width: number;
  height: number;
  /** Space to keep the route clear of, from each edge of the slot. */
  insets: { top: number; right: number; bottom: number; left: number };
  /** Corner radius to clip the image to. */
  radius: number;
};

type Layout = {
  body: string;
  route: RouteSlot | null;
  background?: string;
  /** Gradients the body fills with, by id. */
  defs?: string;
};

/** The card's layout for this content and these fields. */
function layout(
  template: ShareTemplate,
  content: ShareContent,
  fields: ShareFields,
): Layout {
  return content.kind === "run"
    ? runLayout(template, content, fields)
    : workoutLayout(template, content, fields);
}

/**
 * The standard card: `top` from the top, `lower` stacked up from the brand
 * at the bottom. Returns the drawing and where `lower` starts.
 */
function framed(tone: Tone, top: Block, lower: Block, frame: Frame = full) {
  const lowerTop = brandTop - brandGap - lower.height;
  return {
    body:
      top.draw(headerTop) +
      lower.draw(lowerTop) +
      brand(tone, frame).draw(brandTop),
    lowerTop: lower.height ? lowerTop : brandTop,
  };
}
/** Whether `framed` can place these blocks with at least 20 units between them. */
function fitsFrame(top: Block, lower: Block) {
  return headerTop + top.height + 20 <= brandTop - brandGap - lower.height;
}

/**
 * The soft dark gradient behind a transparent card's words, so they read on
 * any photo: clear above `from`, darkening down to the card's foot.
 */
function scrim(id: string, from: number): Layout["defs"] {
  const stops: [number, number][] = [
    [from - 70, 0],
    [from + 60, 0.46],
    [Math.max(from + 61, 486), 0.72],
    [640, 0.82],
  ];
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops
    .map(
      ([y, opacity]) =>
        `<stop offset="${r(Math.min(1, Math.max(0, y / 640)))}" stop-color="${ink}" stop-opacity="${opacity}"/>`,
    )
    .join("")}</linearGradient>`;
}
const scrimRect = (id: string) =>
  `<rect width="360" height="640" fill="url(#${id})"/>`;

/** Run cards' figures in two columns. */
const runGrid: Grid = {
  columns: 2,
  label: inter(11.5, 500),
  value: 25,
  columnGap: 18,
  rowGap: 18,
};
const nameFont = display(25, 800);

function runLayout(
  template: ShareTemplate,
  content: RunShareContent,
  fields: ShareFields,
): Layout {
  const stats = templateStats(content, template, fields);
  const splits = fields.splits ? content.splits : [];
  const hasHeader = fields.name !== false || fields.date !== false;
  switch (template) {
    case "nightMap": {
      const tone = tones.dark;
      const top = header(tone, content, fields, full, nameFont);
      const lower = stack(
        [
          stats.length ? rule(tone, full) : empty,
          statGrid(tone, stats, full, runGrid),
          splitChart(tone, splits, full),
        ],
        [gap, 22],
      );
      const { body, lowerTop } = framed(tone, top, lower);
      return {
        background: ink,
        route: {
          art: "nightMap",
          x: 0,
          y: 0,
          width: 360,
          height: 640,
          insets: {
            top: hasHeader ? headerTop + top.height + 40 : 60,
            right: 40,
            bottom: 640 - lowerTop + 24,
            left: 40,
          },
          radius: 0,
        },
        defs: `<linearGradient id="nightFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ink}" stop-opacity="0.88"/><stop offset="0.22" stop-color="${ink}" stop-opacity="0"/><stop offset="${r(Math.min(0.48, Math.max(0.22, (lowerTop - 80) / 640)))}" stop-color="${ink}" stop-opacity="0"/><stop offset="${r(Math.min(0.68, Math.max(0.3, lowerTop / 640)))}" stop-color="${ink}" stop-opacity="0.96"/><stop offset="1" stop-color="${ink}" stop-opacity="0.98"/></linearGradient>`,
        body: `<rect width="360" height="640" fill="url(#nightFade)"/>` + body,
      };
    }
    case "mapCard": {
      const tone = tones.dark;
      const inner: Frame = { x: 46, width: 268, align: "start" };
      const body = stack(
        [
          header(tone, content, fields, inner, display(22, 800)),
          stats.length ? rule(tone, inner) : empty,
          statGrid(tone, stats, inner, {
            columns: 2,
            label: inter(11, 500),
            value: 22,
            columnGap: 14,
            rowGap: 16,
          }),
          splitChart(tone, splits, inner),
          brand(tone, inner),
        ],
        [gap, gap, 22, brandGap],
      );
      // The map gives up height, down to 120 units, so a long name and every figure still fit.
      const mapHeight = Math.max(
        120,
        Math.min(232, shareCardSize.height - 32 - 20 - body.height - 22),
      );
      const height = mapHeight + 20 + body.height + 22;
      const top = Math.max(16, Math.round((640 - height) / 2));
      return {
        route: {
          art: "paceMap",
          x: 24,
          y: top,
          width: 312,
          height: mapHeight,
          insets: { top: 26, right: 26, bottom: 40, left: 26 },
          radius: 0,
        },
        defs: `<clipPath id="cardClip"><rect x="24" y="${top}" width="312" height="${height}" rx="28"/></clipPath>`,
        body:
          `<rect x="24" y="${top}" width="312" height="${height}" rx="28" fill="${ink}"/>` +
          `<g clip-path="url(#cardClip)"><rect x="24" y="${top}" width="312" height="${mapHeight}" fill="#1b1e19"/>{route}</g>` +
          paceKey(336 - 12, top + mapHeight - 10) +
          body.draw(top + mapHeight + 20),
      };
    }
    case "routeSticker": {
      const tone = tones.photo;
      const rows = dottedRows(
        tone,
        stats.map((stat) => ({
          name: stat.label,
          parts: [
            { value: statText(stat), font: display(16, 700), fill: white },
          ],
        })),
        full,
        inter(13.5, 500),
        26,
      );
      const lower = stack(
        [
          header(tone, content, fields, full, display(22, 700)),
          stats.length ? rule(tone, full) : empty,
          rows,
          splitChart(tone, splits, full),
        ],
        [gap, gap, 22],
      );
      const { body, lowerTop } = framed(tone, empty, lower);
      return {
        route: {
          art: "sticker",
          x: 0,
          y: 40,
          width: 360,
          height: Math.max(160, lowerTop - 40 - 16),
          insets: { top: 12, right: 64, bottom: 24, left: 64 },
          radius: 0,
        },
        defs: scrim("scrim", lowerTop),
        body: scrimRect("scrim") + body,
      };
    }
    case "bigNumbers": {
      const tone = tones.photo;
      const block = stack(
        [
          hasHeader
            ? header(tone, content, fields, centred, display(20, 700))
            : empty,
          statGrid(
            { ...tone, label: "rgba(255,255,255,0.8)" },
            stats,
            centred,
            {
              columns: 1,
              label: inter(13, 500),
              value: 38,
              columnGap: 0,
              rowGap: 34,
            },
          ),
          splitChart(tone, splits, centred),
        ],
        [40, 34],
      );
      // The words sit a little above the middle of the room over the brand.
      const top = Math.max(40, Math.round((570 - block.height) / 2));
      return {
        route: null,
        defs: `<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset="0.12" stop-color="${ink}" stop-opacity="0.4"/><stop offset="0.46" stop-color="${ink}" stop-opacity="0.54"/><stop offset="0.82" stop-color="${ink}" stop-opacity="0.56"/><stop offset="1" stop-color="${ink}" stop-opacity="0.36"/></linearGradient>`,
        body:
          scrimRect("scrim") +
          block.draw(top) +
          brand(tone, centred).draw(brandTop - 2),
      };
    }
    case "splits": {
      const tone = tones.photo;
      const head = header(tone, content, fields, full, display(21, 700));
      const grid = statGrid(tone, stats, full, {
        columns: 3,
        label: inter(11, 500),
        value: 19,
        columnGap: 12,
        rowGap: 16,
      });
      const lowerWith = (step: number) =>
        stack(
          [
            head,
            section(tone, "Km splits", full),
            splitRows(tone, content.splits, full, step),
            stats.length ? rule(tone, full) : empty,
            grid,
          ],
          [20, gap, gap, gap],
        );
      // Rows 23 apart, closer for a long run, so every kilometre fits above the figures.
      let step = 23;
      while (step > 1 && !fitsFrame(empty, lowerWith(step))) step -= 0.5;
      const { body, lowerTop } = framed(tone, empty, lowerWith(step));
      return {
        route: null,
        defs: scrim("scrim", lowerTop),
        body: scrimRect("scrim") + body,
      };
    }
    case "volt":
    default: {
      const tone = tones.volt;
      const top = header(tone, content, fields, full, nameFont);
      const lower = stack(
        [
          stats.length ? rule(tone, full) : empty,
          statGrid(tone, stats, full, runGrid),
          splitChart(tone, splits, full),
        ],
        [gap, 22],
      );
      const { body, lowerTop } = framed(tone, top, lower);
      const routeTop = headerTop + top.height + 20;
      const showRoute = content.hasRoute && fields.map !== false;
      return {
        background: volt,
        route: showRoute
          ? {
              art: "inkLine",
              x: 0,
              y: routeTop,
              width: 360,
              height: Math.max(120, lowerTop - routeTop - 20),
              insets: { top: 20, right: 72, bottom: 20, left: 72 },
              radius: 0,
            }
          : null,
        body,
      };
    }
  }
}

/** The pace colour key in a map card's corner, its right edge at `right` and its foot at `bottom`. */
function paceKey(right: number, bottom: number) {
  const font = inter(9, 600);
  const fill = "rgba(255,255,255,0.76)";
  const slow = "SLOW";
  const fast = "FAST";
  const width =
    10 + textWidth(slow, font) + 8 + 38 + 6 + textWidth(fast, font) + 10;
  const left = right - width;
  const top = bottom - 18;
  const baseline = top + 9 + cap(font) / 2;
  const rampLeft = left + 10 + textWidth(slow, font) + 8;
  return (
    `<rect x="${r(left)}" y="${r(top)}" width="${r(width)}" height="18" rx="9" fill="rgba(20,22,18,0.72)"/>` +
    textEl(slow, left + 10, baseline, font, fill) +
    `<rect x="${r(rampLeft)}" y="${r(top + 6.5)}" width="38" height="5" rx="2.5" fill="url(#paceRamp)"/>` +
    textEl(fast, right - 10, baseline, font, fill, "end")
  );
}

/** Workout cards' figures in two columns. */
const workoutGrid: Grid = { ...runGrid, value: 26 };

/** Exercise rows: the name, then sets and reps, then the heaviest weight in the accent. */
function exerciseRows(
  tone: Tone,
  exercises: ShareExercise[],
  loads: boolean,
  more: number,
  size: number,
  nameFill?: string,
): Block {
  const rows = exercises.map((exercise) => ({
    name: exercise.name,
    nameFill,
    parts: [
      { value: exercise.scheme, font: inter(size, 500), fill: tone.scheme },
      ...(loads && exercise.load
        ? [{ value: exercise.load, font: inter(size, 700), fill: tone.accent }]
        : []),
    ],
  }));
  if (more > 0)
    rows.push({
      name: shareCopy.moreExercises(more),
      nameFill: tone.scheme,
      parts: [],
    });
  return dottedRows(tone, rows, full, inter(size, 500), 28);
}

function workoutLayout(
  template: ShareTemplate,
  content: WorkoutShareContent,
  fields: ShareFields,
): Layout {
  const exercises = fields.exercises !== false ? content.exercises : [];
  const loads = fields.weights !== false;
  const stats = templateStats(content, template, fields);
  switch (template) {
    case "liftSticker": {
      const tone = tones.photo;
      const listed = exercises.slice(0, liftStickerRows);
      const lower = stack(
        [
          header(tone, content, fields, full, nameFont),
          statGrid(tone, stats, full, {
            columns: 3,
            label: inter(11.5, 500),
            value: 19.5,
            columnGap: 14,
            rowGap: 16,
          }),
          listed.length ? rule(tone, full) : empty,
          listed.length ? section(tone, "Exercises", full) : empty,
          exerciseRows(tone, listed, loads, 0, 13.5, white),
        ],
        [20, 24, gap, gap],
      );
      const { body, lowerTop } = framed(tone, empty, lower);
      return {
        route: null,
        defs: scrim("scrim", lowerTop),
        body: scrimRect("scrim") + body,
      };
    }
    case "voltTotal": {
      const tone = tones.volt;
      const most = Math.max(
        ...content.exercises.map((exercise) => exercise.volume),
        0,
      );
      // Bars of each exercise's volume, as tall as the card has room for.
      const bars = (height: number): Block =>
        most > 0
          ? {
              height,
              draw: (y) => {
                const shown = content.exercises;
                // Narrower gaps for long workouts, so every bar keeps a positive width.
                const between = Math.min(8, (full.width / shown.length) * 0.3);
                const width = Math.max(
                  0.5,
                  (full.width - between * (shown.length - 1)) / shown.length,
                );
                return shown
                  .map((exercise, index) => {
                    const h = Math.max(
                      4,
                      Math.round((exercise.volume / most) * height),
                    );
                    return `<rect x="${r(full.x + index * (width + between))}" y="${r(y + height - h)}" width="${r(width)}" height="${h}" rx="${r(Math.min(7, width / 2))}" fill="${ink}"/>`;
                  })
                  .join("");
              },
            }
          : empty;
      const names = exercises.map((exercise) => exercise.name);
      // The first `count` exercise names, then how many more there are.
      const lowerWith = (count: number) =>
        stack(
          [
            stats.length ? rule(tone, full) : empty,
            statGrid(tone, stats, full, workoutGrid),
            names.length ? rule(tone, full) : empty,
            pills(
              count < names.length
                ? [
                    ...names.slice(0, count),
                    shareCopy.moreExercises(names.length - count),
                  ]
                : names,
              full,
            ),
          ],
          [gap, 22, 22],
        );
      const head = header(tone, content, fields, full, nameFont);
      const topWith = (height: number) => stack([head, bars(height)], 30);
      // Shorter bars first, then fewer named exercises, until the card fits.
      let height = 112;
      let count = names.length;
      while (!fitsFrame(topWith(height), lowerWith(count))) {
        if (height > 50) height -= 10;
        else if (count > 0) count -= 1;
        else break;
      }
      return {
        background: volt,
        route: null,
        body: framed(tone, topWith(height), lowerWith(count)).body,
      };
    }
    case "sessionCard":
    default: {
      const tone = tones.dark;
      // One row of squares per exercise, one square per set, as large as the card has room for.
      const square = (pitch: number) => r(pitch * 0.74);
      const grid = (pitch: number): Block =>
        content.exercises.length
          ? {
              height:
                content.exercises.length * pitch - (pitch - square(pitch)),
              draw: (y) =>
                content.exercises
                  .map((exercise, row) =>
                    Array.from(
                      { length: exercise.sets },
                      (_, col) =>
                        `<rect x="${r(full.x + col * pitch)}" y="${r(y + row * pitch)}" width="${square(pitch)}" height="${square(pitch)}" rx="4" fill="${volt}"/>`,
                    ).join(""),
                  )
                  .join(""),
            }
          : empty;
      // The first `count` exercises, then how many more there are.
      const lowerWith = (count: number) =>
        stack(
          [
            stats.length ? rule(tone, full) : empty,
            statGrid(tone, stats, full, workoutGrid),
            exercises.length ? rule(tone, full) : empty,
            exercises.length ? section(tone, "Exercises", full) : empty,
            exerciseRows(
              tone,
              exercises.slice(0, count),
              loads,
              exercises.length - count,
              13,
            ),
          ],
          [gap, 22, gap, gap],
        );
      // Smaller squares first, then fewer listed exercises down to three,
      // then smaller squares again and no list, until the card fits.
      let pitch = 21;
      let count = exercises.length;
      const head = header(tone, content, fields, full, nameFont);
      const topWith = (size: number) => stack([head, grid(size)], 24);
      while (!fitsFrame(topWith(pitch), lowerWith(count))) {
        if (pitch > 11) pitch -= 2;
        else if (count > 3) count -= 1;
        else if (pitch > 4) pitch -= 1;
        else if (count > 0) count -= 1;
        else break;
      }
      return {
        background: ink,
        route: null,
        body: framed(tone, topWith(pitch), lowerWith(count)).body,
      };
    }
  }
}

/** Names as ink pills that wrap onto new lines. */
function pills(names: string[], frame: Frame): Block {
  if (!names.length) return empty;
  const font = inter(11.5, 600);
  const height = 26;
  const placed: { name: string; x: number; row: number; width: number }[] = [];
  let x = frame.x;
  let row = 0;
  for (const name of names) {
    const shown = fit(name, font, frame.width - 22);
    const width = Math.ceil(textWidth(shown, font) + 22);
    if (x + width > frame.x + frame.width && x > frame.x) {
      row += 1;
      x = frame.x;
    }
    placed.push({ name: shown, x, row, width });
    x += width + 7;
  }
  const rows = row + 1;
  return {
    height: rows * height + (rows - 1) * 7,
    draw: (y) =>
      placed
        .map(
          (pill) =>
            `<rect x="${r(pill.x)}" y="${r(y + pill.row * (height + 7))}" width="${r(pill.width)}" height="${height}" rx="13" fill="${ink}"/>` +
            textEl(
              pill.name,
              pill.x + 11,
              y + pill.row * (height + 7) + height / 2 + cap(font) / 2,
              font,
              volt,
            ),
        )
        .join(""),
  };
}

/** Where `template` draws the route for this content and these fields, or null. */
export function routeSlot(
  template: ShareTemplate,
  content: ShareContent,
  fields: ShareFields,
): RouteSlot | null {
  if (content.kind !== "run" || !content.hasRoute) return null;
  return layout(template, content, fields).route;
}

export type ShareCardOptions = {
  template: ShareTemplate;
  content: ShareContent;
  fields: ShareFields;
  /** An image of the route drawn to the card's `routeSlot`, as a URL or data URL. */
  routeImage?: string;
  /** CSS placed in the SVG, such as `@font-face` rules with Inter embedded. */
  fontCss?: string;
  /** Output size in pixels; 1080 by 1920 unless set. */
  width?: number;
  height?: number;
  /** Leaves the background out, so the card's words sit over a Flyover video. */
  overlay?: boolean;
};

/** The card as an SVG document. Transparent templates leave the background clear. */
export function shareCardSvg(options: ShareCardOptions) {
  const { body, route, background, defs } = layout(
    options.template,
    options.content,
    options.fields,
  );
  const width = options.width ?? shareCardSize.width * shareCardScale;
  const height = options.height ?? shareCardSize.height * shareCardScale;
  const routeImage =
    route && options.routeImage
      ? `<image href="${escapeXml(options.routeImage)}" x="${route.x}" y="${route.y}" width="${route.width}" height="${route.height}" preserveAspectRatio="none"/>`
      : "";
  const placed = body.includes("{route}")
    ? body.replace("{route}", routeImage)
    : routeImage + body;
  const transparent = shareTemplateInfo[options.template].transparent;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 360 640">`,
    "<defs>",
    options.fontCss ? `<style>${options.fontCss}</style>` : "",
    `<linearGradient id="paceRamp" x1="0" y1="0" x2="1" y2="0">${sharePaceRamp
      .map(
        (colour, index) =>
          `<stop offset="${index / 2}" stop-color="${colour}"/>`,
      )
      .join("")}</linearGradient>`,
    defs ?? "",
    "</defs>",
    !transparent && !options.overlay && background
      ? `<rect width="360" height="640" fill="${background}"/>`
      : "",
    placed,
    "</svg>",
  ].join("");
}
