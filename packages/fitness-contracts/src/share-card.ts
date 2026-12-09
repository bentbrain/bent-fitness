import {
  liftStickerRows,
  shareCopy,
  shareTemplateInfo,
  templateStats,
} from "./share";
import type {
  RunShareContent,
  ShareContent,
  ShareFields,
  ShareStat,
  ShareTemplate,
  WorkoutShareContent,
} from "./share";

/**
 * Draws share cards as SVG, the same on the website and the iPhone. A card
 * is 360 by 640 units, an Instagram Story's 9:16, and exports at three
 * times that: 1080 by 1920 pixels.
 *
 * All text is Geist Mono on Tailwind's type scale. A monospaced font lets
 * the layout measure text without a renderer: each character advances
 * 0.6 of the font size.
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
/** The dark-mode pace ramp, slow to fast, as the run results map draws it. */
export const sharePaceRamp = ["#226880", "#28acd0", "#acf0fe"] as const;
export const shareColours = { ink, volt } as const;

/** Tailwind's font sizes in px. */
const text = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  "5xl": 48,
  "6xl": 60,
  "7xl": 72,
  "8xl": 96,
} as const;
type TextSize = keyof typeof text;
/** Tailwind's letter spacing in em. */
const tracking = {
  tighter: -0.05,
  tight: -0.025,
  normal: 0,
  wide: 0.025,
  wider: 0.05,
  widest: 0.1,
} as const;
type Tracking = keyof typeof tracking;
const weight = { medium: 500, semibold: 600, bold: 700 } as const;
type Weight = keyof typeof weight;
/** The unit beside a hero number, four steps down the scale. */
const unitFor: Partial<Record<TextSize, TextSize>> = {
  "8xl": "2xl",
  "7xl": "xl",
  "6xl": "lg",
  "5xl": "base",
  "3xl": "sm",
};

type Style = {
  size: TextSize;
  weight: Weight;
  tracking: Tracking;
  upper?: boolean;
};
const styles = {
  label: { size: "xs", weight: "medium", tracking: "widest", upper: true },
  title: { size: "2xl", weight: "semibold", tracking: "tight" },
  stat: { size: "2xl", weight: "semibold", tracking: "tight" },
  statUnit: { size: "xs", weight: "medium", tracking: "normal" },
  body: { size: "sm", weight: "medium", tracking: "normal" },
} satisfies Record<string, Style>;
const hero = (size: TextSize): Style => ({
  size,
  weight: "bold",
  tracking: "tighter",
});
const sizes = Object.keys(text) as TextSize[];
/** `size`, or the largest smaller size at which `width(size)` is at most `room`. */
function fitSize(
  size: TextSize,
  room: number,
  width: (size: TextSize) => number,
): TextSize {
  for (let index = sizes.indexOf(size); index > 0; index -= 1)
    if (width(sizes[index]!) <= room) return sizes[index]!;
  return sizes[0]!;
}

const advance = 0.6;
/** The height of capitals and figures, as a share of the font size. */
const capHeight = 0.72;

function px(style: Style) {
  return text[style.size];
}
function cap(style: Style) {
  return Math.round(px(style) * capHeight * 10) / 10;
}
/** The width a line of text takes. */
export function textWidth(value: string, style: Style) {
  const size = px(style);
  return [...value].length * size * (advance + tracking[style.tracking]);
}
/** `value` cut to fit `width`, ending in an ellipsis when cut. */
function fit(value: string, style: Style, width: number) {
  const chars = [...value];
  const each = px(style) * (advance + tracking[style.tracking]);
  const room = Math.max(1, Math.floor(width / each));
  return chars.length <= room
    ? value
    : `${chars
        .slice(0, room - 1)
        .join("")
        .trimEnd()}…`;
}
/** `value` broken into at most `lines` lines that fit `width`. */
function wrap(value: string, style: Style, width: number, lines = 2) {
  const each = px(style) * (advance + tracking[style.tracking]);
  const room = Math.max(1, Math.floor(width / each));
  const out: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if ([...next].length <= room) line = next;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length <= lines) return out.map((part) => fit(part, style, width));
  const kept = out.slice(0, lines);
  kept[lines - 1] = fit(
    `${kept[lines - 1]} ${out.slice(lines).join(" ")}`,
    style,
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

type Tone = {
  text: string;
  soft: string;
  accent: string;
  rule: string;
  shadow: boolean;
};
const tones = {
  dark: {
    text: white,
    soft: "rgba(255,255,255,0.58)",
    accent: volt,
    rule: "rgba(255,255,255,0.16)",
    shadow: false,
  },
  photo: {
    text: white,
    soft: "rgba(255,255,255,0.86)",
    accent: volt,
    rule: "rgba(255,255,255,0.4)",
    shadow: true,
  },
  volt: {
    text: ink,
    soft: "rgba(20,22,18,0.62)",
    accent: ink,
    rule: ink,
    shadow: false,
  },
} satisfies Record<string, Tone>;

type Anchor = "start" | "middle" | "end";

/** Everything a card needs to know while drawing. */
type Draw = { family: string; tone: Tone };

function textEl(
  draw: Draw,
  value: string,
  x: number,
  baseline: number,
  style: Style,
  fill: string,
  anchor: Anchor = "start",
) {
  const shown = style.upper ? value.toUpperCase() : value;
  const spacing = Math.round(px(style) * tracking[style.tracking] * 100) / 100;
  return `<text x="${r(x)}" y="${r(baseline)}" font-family="${draw.family}" font-size="${px(style)}" font-weight="${weight[style.weight]}"${spacing ? ` letter-spacing="${spacing}"` : ""} fill="${fill}"${anchor === "start" ? "" : ` text-anchor="${anchor}"`}${draw.tone.shadow ? ' filter="url(#textShadow)"' : ""}>${escapeXml(shown)}</text>`;
}
const r = (value: number) => Math.round(value * 100) / 100;

/** A block of a card: its height and how to draw it with its top at `y`. */
type Block = { height: number; draw: (y: number) => string };
const empty: Block = { height: 0, draw: () => "" };

/** Blocks stacked downward from `top`, `gap` apart; empty ones take no room. */
function stack(blocks: Block[], gap: number | number[]): Block {
  const shown = blocks.filter((block) => block.height > 0);
  const gaps = shown.map((_, index) =>
    Array.isArray(gap) ? (gap[index] ?? 0) : gap,
  );
  const height = shown.reduce(
    (total, block, index) =>
      total + block.height + (index ? gaps[index - 1]! : 0),
    0,
  );
  return {
    height,
    draw: (top) => {
      let y = top;
      return shown
        .map((block, index) => {
          if (index) y += gaps[index - 1]!;
          const out = block.draw(y);
          y += block.height;
          return out;
        })
        .join("");
    },
  };
}
/** A block's gap above, kept only when the block shows. */
function spaced(block: Block, above: number): Block {
  return block.height
    ? { height: block.height + above, draw: (y) => block.draw(y + above) }
    : empty;
}

type Frame = { x: number; width: number; align: Anchor };
const anchorX = (frame: Frame) =>
  frame.align === "start"
    ? frame.x
    : frame.align === "middle"
      ? frame.x + frame.width / 2
      : frame.x + frame.width;

function label(
  draw: Draw,
  value: string,
  frame: Frame,
  fill = draw.tone.soft,
): Block {
  const style = styles.label;
  return {
    height: cap(style),
    draw: (y) =>
      textEl(
        draw,
        fit(value, style, frame.width),
        anchorX(frame),
        y + cap(style),
        style,
        fill,
        frame.align,
      ),
  };
}

function header(
  draw: Draw,
  content: ShareContent,
  fields: ShareFields,
  frame: Frame,
): Block {
  const style = styles.title;
  const lines =
    fields.name !== false ? wrap(content.name, style, frame.width) : [];
  const title: Block = lines.length
    ? {
        height: cap(style) + (lines.length - 1) * 30,
        draw: (y) =>
          lines
            .map((line, index) =>
              textEl(
                draw,
                line,
                anchorX(frame),
                y + cap(style) + index * 30,
                style,
                draw.tone.text,
                frame.align,
              ),
            )
            .join(""),
      }
    : empty;
  return stack(
    [fields.date !== false ? label(draw, content.date, frame) : empty, title],
    12,
  );
}

function heroBlock(
  draw: Draw,
  stat: ShareStat | undefined,
  frame: Frame,
  size: TextSize,
  colour = draw.tone.accent,
  labelColour?: string,
): Block {
  if (!stat) return empty;
  const unitStyleFor = (at: TextSize): Style => ({
    size: unitFor[at] ?? "base",
    weight: "medium",
    tracking: "normal",
  });
  // A long figure, such as a workout over an hour, steps down a size until it fits.
  const fitted = fitSize(
    size,
    frame.width,
    (at) =>
      textWidth(stat.value, hero(at)) +
      (stat.unit ? 6 + textWidth(stat.unit, unitStyleFor(at)) : 0),
  );
  const style = hero(fitted);
  const unitStyle = unitStyleFor(fitted);
  const valueWidth = textWidth(stat.value, style);
  const unitWidth = stat.unit ? 6 + textWidth(stat.unit, unitStyle) : 0;
  const number: Block = {
    height: cap(style),
    draw: (y) => {
      const total = valueWidth + unitWidth;
      const left =
        frame.align === "start"
          ? frame.x
          : frame.align === "middle"
            ? frame.x + (frame.width - total) / 2
            : frame.x + frame.width - total;
      const baseline = y + cap(style);
      return (
        textEl(draw, stat.value, left, baseline, style, colour) +
        (stat.unit
          ? textEl(
              draw,
              stat.unit,
              left + valueWidth + 6,
              baseline,
              unitStyle,
              draw.tone.text,
            )
          : "")
      );
    },
  };
  return stack([label(draw, stat.label, frame, labelColour), number], 14);
}

function statGrid(
  draw: Draw,
  stats: ShareStat[],
  frame: Frame,
  columns = 3,
): Block {
  if (!stats.length) return empty;
  const cols = Math.min(columns, stats.length);
  const colWidth = (frame.width - (cols - 1) * 12) / cols;
  const rows = Math.ceil(stats.length / cols);
  const labelCap = cap(styles.label);
  const valueCap = cap(styles.stat);
  const rowHeight = labelCap + 9 + valueCap;
  return {
    height: rows * rowHeight + (rows - 1) * 18,
    draw: (y) =>
      stats
        .map((stat, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const top = y + row * (rowHeight + 18);
          const cell: Frame = {
            x: frame.x + col * (colWidth + 12),
            width: colWidth,
            align: frame.align,
          };
          const unitWidth = stat.unit
            ? 3 + textWidth(stat.unit, styles.statUnit)
            : 0;
          // A long figure, such as a run over an hour, steps down a size to stay in its column.
          const style: Style = {
            ...styles.stat,
            size: fitSize(
              styles.stat.size,
              colWidth,
              (at) =>
                textWidth(stat.value, { ...styles.stat, size: at }) + unitWidth,
            ),
          };
          const valueWidth = textWidth(stat.value, style);
          const total = valueWidth + unitWidth;
          const left =
            cell.align === "start"
              ? cell.x
              : cell.align === "middle"
                ? cell.x + (cell.width - total) / 2
                : cell.x + cell.width - total;
          const baseline = top + labelCap + 9 + valueCap;
          return (
            label(draw, stat.label, cell).draw(top) +
            textEl(draw, stat.value, left, baseline, style, draw.tone.text) +
            (stat.unit
              ? textEl(
                  draw,
                  stat.unit,
                  left + valueWidth + 3,
                  baseline,
                  styles.statUnit,
                  draw.tone.soft,
                )
              : "")
          );
        })
        .join(""),
  };
}

function rule(draw: Draw, frame: Frame): Block {
  return {
    height: 1,
    draw: (y) =>
      `<rect x="${frame.x}" y="${r(y)}" width="${frame.width}" height="1" fill="${draw.tone.rule}"/>`,
  };
}

/** Pace by kilometre as bars, the fastest in `fast`. */
function splitBars(
  draw: Draw,
  splits: number[],
  frame: Frame,
  fast: string,
  slow: string,
): Block {
  if (splits.length < 2) return empty;
  const quickest = Math.min(...splits);
  const slowest = Math.max(...splits);
  const span = slowest - quickest || 1;
  // Narrower gaps for long runs, so every kilometre keeps a bar.
  const gap = Math.min(5, (frame.width / splits.length) * 0.3);
  const barWidth = (frame.width - gap * (splits.length - 1)) / splits.length;
  const height = 56;
  return {
    height: height + 10 + cap(styles.label),
    draw: (y) =>
      splits
        .map((seconds, index) => {
          const share = 0.3 + 0.7 * ((slowest - seconds) / span);
          const h = Math.round(height * share);
          return `<rect x="${r(frame.x + index * (barWidth + gap))}" y="${r(y + height - h)}" width="${r(barWidth)}" height="${h}" rx="3" fill="${seconds === quickest ? fast : slow}"/>`;
        })
        .join("") +
      label(draw, "Km 1", { ...frame, align: "start" }).draw(y + height + 10) +
      label(draw, "Splits", { ...frame, align: "middle" }).draw(
        y + height + 10,
      ) +
      label(draw, `Km ${splits.length}`, { ...frame, align: "end" }).draw(
        y + height + 10,
      ),
  };
}

function brand(draw: Draw, frame: Frame): Block {
  const style = styles.label;
  const words = "bent fitness";
  const width = 12 + 8 + textWidth(words.toUpperCase(), style);
  return {
    height: 12,
    draw: (y) => {
      const left =
        frame.align === "start"
          ? frame.x
          : frame.align === "middle"
            ? frame.x + (frame.width - width) / 2
            : frame.x + frame.width - width;
      return (
        `<rect x="${r(left)}" y="${r(y)}" width="12" height="12" rx="3" fill="${volt}" stroke="${ink}" stroke-width="2"/>` +
        textEl(
          draw,
          words,
          left + 20,
          y + 6 + cap(style) / 2,
          style,
          draw.tone.soft,
        )
      );
    },
  };
}

const margin = 24;
const full: Frame = {
  x: margin,
  width: shareCardSize.width - margin * 2,
  align: "start",
};
const centred: Frame = { ...full, align: "middle" };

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

type Layout = { body: string; route: RouteSlot | null; background?: string };

/** The card's layout for this content and these fields. */
function layout(
  template: ShareTemplate,
  content: ShareContent,
  fields: ShareFields,
  family: string,
): Layout {
  return content.kind === "run"
    ? runLayout(template, content, fields, family)
    : workoutLayout(template, content, fields, family);
}

const bottom = shareCardSize.height - 26;
/** The standard frame: header from the top, the rest stacked up from the bottom over the brand. */
function framed(draw: Draw, top: Block, lower: Block, frame: Frame = full) {
  const base = stack([lower, brand(draw, frame)], 24);
  return top.draw(30) + base.draw(bottom - base.height);
}
/** Whether `framed` can place these blocks with at least 20 points between them. */
function fitsFrame(draw: Draw, top: Block, lower: Block, frame: Frame = full) {
  const base = stack([lower, brand(draw, frame)], 24);
  return 30 + top.height + 20 <= bottom - base.height;
}

function runLayout(
  template: ShareTemplate,
  content: RunShareContent,
  fields: ShareFields,
  family: string,
): Layout {
  const stats = templateStats(content, template, fields);
  const lead = stats[0];
  const rest = stats.slice(1);
  const splits = fields.splits ? content.splits : [];
  const hasHeader = fields.name !== false || fields.date !== false;
  switch (template) {
    case "nightMap": {
      const draw = { family, tone: tones.dark };
      const lower = stack(
        [
          heroBlock(draw, lead, full, "8xl"),
          rest.length ? rule(draw, full) : empty,
          statGrid(draw, rest, full),
          spaced(
            splitBars(draw, splits, full, volt, "rgba(255,255,255,0.22)"),
            4,
          ),
        ],
        [22, 20, 20],
      );
      return {
        background: ink,
        route: {
          art: "nightMap",
          x: 0,
          y: 0,
          width: 360,
          height: 640,
          insets: {
            top: hasHeader ? 128 : 60,
            right: 40,
            bottom: 640 - (bottom - 24 - 12 - lower.height) + 24,
            left: 40,
          },
          radius: 0,
        },
        body:
          `<rect width="360" height="640" fill="url(#nightFade)"/>` +
          framed(draw, header(draw, content, fields, full), lower),
      };
    }
    case "mapCard": {
      const draw = { family, tone: tones.dark };
      const inner: Frame = { x: 24 + 20, width: 312 - 40, align: "start" };
      const body = stack(
        [
          header(draw, content, fields, inner),
          heroBlock(draw, lead, inner, "6xl"),
          rest.length ? rule(draw, inner) : empty,
          statGrid(draw, rest, inner),
          splitBars(draw, splits, inner, volt, "rgba(255,255,255,0.22)"),
          brand(draw, inner),
        ],
        [22, 20, 18, 20, 22],
      );
      // The map gives up height, down to 120 points, so a long name and every figure still fit.
      const mapHeight = Math.max(
        120,
        Math.min(236, shareCardSize.height - 32 - 22 - body.height - 22),
      );
      const height = mapHeight + 22 + body.height + 22;
      const top = Math.max(16, Math.round((640 - height) / 2));
      return {
        route: {
          art: "paceMap",
          x: 24,
          y: top,
          width: 312,
          height: mapHeight,
          insets: { top: 26, right: 26, bottom: 34, left: 26 },
          radius: 0,
        },
        body:
          `<clipPath id="cardClip"><rect x="24" y="${top}" width="312" height="${height}" rx="28"/></clipPath>` +
          `<rect x="24" y="${top}" width="312" height="${height}" rx="28" fill="${ink}"/>` +
          `<g clip-path="url(#cardClip)"><rect x="24" y="${top}" width="312" height="${mapHeight}" fill="#1a1c18"/>{route}</g>` +
          paceKey(draw, 24 + 312 - 14, top + mapHeight - 14) +
          body.draw(top + mapHeight + 22),
        background: undefined,
      };
    }
    case "routeSticker": {
      const draw = { family, tone: tones.photo };
      const lower = stack(
        [
          header(draw, content, fields, centred),
          heroBlock(draw, lead, centred, "7xl", white),
          statGrid(draw, rest, centred),
          spaced(
            splitBars(draw, splits, full, volt, "rgba(255,255,255,0.6)"),
            2,
          ),
        ],
        [24, 24, 22],
      );
      const base = stack([lower, brand(draw, centred)], 24);
      const lowerTop = bottom - base.height;
      return {
        route: {
          art: "sticker",
          x: 0,
          y: 40,
          width: 360,
          height: Math.max(160, lowerTop - 40 - 16),
          insets: { top: 24, right: 48, bottom: 24, left: 48 },
          radius: 0,
        },
        body: base.draw(lowerTop),
      };
    }
    case "bigNumbers": {
      const draw = { family, tone: tones.photo };
      const lines = stats.map((stat, index) =>
        heroBlock(draw, stat, full, index ? "5xl" : "7xl", white, volt),
      );
      const lower = stack(
        [
          hasHeader ? header(draw, content, fields, full) : empty,
          stack(lines, 22),
          spaced(
            splitBars(draw, splits, full, volt, "rgba(255,255,255,0.6)"),
            2,
          ),
        ],
        [30, 24],
      );
      return { route: null, body: framed(draw, empty, lower) };
    }
    case "splits": {
      const draw = { family, tone: tones.photo };
      const lower = stack(
        [
          header(draw, content, fields, full),
          heroBlock(draw, lead, full, "6xl", white),
          splitColumns(draw, content.splits, full),
          rest.length ? rule(draw, full) : empty,
          statGrid(draw, rest, full),
        ],
        [24, 28, 20, 20],
      );
      return { route: null, body: framed(draw, empty, lower) };
    }
    case "volt":
    default: {
      const draw = { family, tone: tones.volt };
      const top = header(draw, content, fields, full);
      const lower = stack(
        [
          heroBlock(draw, lead, full, "8xl", ink),
          rest.length ? rule(draw, full) : empty,
          statGrid(draw, rest, full),
          spaced(splitBars(draw, splits, full, ink, "rgba(20,22,18,0.25)"), 4),
        ],
        [22, 20, 20],
      );
      const lowerTop = bottom - 12 - 24 - lower.height;
      const routeTop = 30 + top.height + 20;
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
              insets: { top: 20, right: 44, bottom: 20, left: 44 },
              radius: 0,
            }
          : null,
        body: framed(draw, top, lower),
      };
    }
  }
}

/** The pace colour key in a map card's corner, right-aligned at `right`. */
function paceKey(draw: Draw, right: number, baseline: number) {
  const style = styles.label;
  const fast = "Fast";
  const fastWidth = textWidth(fast.toUpperCase(), style);
  const barRight = right - fastWidth - 6;
  const barLeft = barRight - 56;
  const slowRight = barLeft - 6;
  return (
    textEl(
      draw,
      "Slow",
      slowRight,
      baseline,
      style,
      "rgba(255,255,255,0.75)",
      "end",
    ) +
    `<rect x="${r(barLeft)}" y="${r(baseline - 7)}" width="56" height="5" rx="2.5" fill="url(#paceRamp)"/>` +
    textEl(draw, fast, right, baseline, style, "rgba(255,255,255,0.75)", "end")
  );
}

/** The splits card's columns: each kilometre's pace over its bar, the fastest in volt. */
function splitColumns(draw: Draw, splits: number[], frame: Frame): Block {
  if (splits.length < 2) return empty;
  const quickest = Math.min(...splits);
  const slowest = Math.max(...splits);
  const span = slowest - quickest || 1;
  const gap = Math.min(6, (frame.width / splits.length) * 0.3);
  const width = (frame.width - gap * (splits.length - 1)) / splits.length;
  const tall = 150;
  const small: Style = { size: "xs", weight: "semibold", tracking: "tight" };
  const showPace = width >= textWidth("0:00", small);
  const showNumbers = width >= textWidth(String(splits.length), styles.label);
  return {
    height: cap(small) + 8 + tall + 10 + cap(styles.label),
    draw: (y) =>
      splits
        .map((seconds, index) => {
          const h = Math.round(44 + (tall - 44) * ((slowest - seconds) / span));
          const x = frame.x + index * (width + gap);
          const mid = x + width / 2;
          const barTop = y + cap(small) + 8 + tall - h;
          const pace = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
          return (
            (showPace
              ? textEl(draw, pace, mid, barTop - 8, small, white, "middle")
              : "") +
            `<rect x="${r(x)}" y="${r(barTop)}" width="${r(width)}" height="${h}" rx="6" fill="${seconds === quickest ? volt : "rgba(255,255,255,0.9)"}"/>` +
            (showNumbers
              ? label(draw, String(index + 1), {
                  x,
                  width,
                  align: "middle",
                }).draw(y + cap(small) + 8 + tall + 10)
              : "")
          );
        })
        .join(""),
  };
}

function workoutLayout(
  template: ShareTemplate,
  content: WorkoutShareContent,
  fields: ShareFields,
  family: string,
): Layout {
  const exercises = fields.exercises !== false ? content.exercises : [];
  const loads = fields.weights !== false;
  switch (template) {
    case "liftSticker": {
      const draw = { family, tone: tones.photo };
      const stats = templateStats(content, template, fields);
      const rows = exercises
        .slice(0, liftStickerRows)
        .map((exercise): Block => {
          const scheme = exercise.scheme;
          const loadText = loads && exercise.load ? exercise.load : "";
          // A long row, such as each side of a one-arm row with its weight, steps down a size.
          const rowStyle = hero(
            fitSize(
              "3xl",
              full.width,
              (at) =>
                textWidth(scheme, hero(at)) +
                (loadText ? 14 + textWidth(loadText, hero(at)) : 0),
            ),
          );
          return {
            height: cap(styles.label) + 10 + cap(rowStyle),
            draw: (y) => {
              const baseline = y + cap(styles.label) + 10 + cap(rowStyle);
              return (
                label(draw, exercise.name, full).draw(y) +
                textEl(draw, scheme, full.x, baseline, rowStyle, white) +
                (loadText
                  ? textEl(
                      draw,
                      loadText,
                      full.x + textWidth(scheme, rowStyle) + 14,
                      baseline,
                      rowStyle,
                      volt,
                    )
                  : "")
              );
            },
          };
        });
      const lower = stack(
        [
          header(draw, content, fields, full),
          stack(rows, 18),
          rows.length && stats.length ? rule(draw, full) : empty,
          statGrid(draw, stats, full),
        ],
        [26, 22, 20],
      );
      return { route: null, body: framed(draw, empty, lower) };
    }
    case "voltTotal": {
      const draw = { family, tone: tones.volt };
      const stats = templateStats(content, template, fields);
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
                const gap = 8;
                const width =
                  (full.width - gap * (shown.length - 1)) / shown.length;
                return shown
                  .map((exercise, index) => {
                    const h = Math.max(
                      4,
                      Math.round((exercise.volume / most) * height),
                    );
                    return `<rect x="${r(full.x + index * (width + gap))}" y="${r(y + height - h)}" width="${r(width)}" height="${h}" rx="8" fill="${ink}"/>`;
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
            heroBlock(draw, stats[0], full, "8xl", ink),
            stats.length > 1 ? rule(draw, full) : empty,
            statGrid(draw, stats.slice(1), full),
            pills(
              draw,
              count < names.length
                ? [
                    ...names.slice(0, count),
                    shareCopy.moreExercises(names.length - count),
                  ]
                : names,
              full,
            ),
          ],
          [22, 20, 20],
        );
      const head = header(draw, content, fields, full);
      const topWith = (height: number) => stack([head, bars(height)], 30);
      // Shorter bars first, then fewer named exercises, until the card fits.
      let height = 130;
      let count = names.length;
      while (!fitsFrame(draw, topWith(height), lowerWith(count))) {
        if (height > 50) height -= 10;
        else if (count > 0) count -= 1;
        else break;
      }
      return {
        background: volt,
        route: null,
        body: framed(draw, topWith(height), lowerWith(count)),
      };
    }
    case "sessionCard":
    default: {
      const draw = { family, tone: tones.dark };
      const stats = templateStats(content, template, fields);
      // One row of squares per exercise, one square per set, as large as the card has room for.
      const grid = (pitch: number): Block =>
        content.exercises.length
          ? {
              height: content.exercises.length * pitch - 5,
              draw: (y) =>
                content.exercises
                  .map((exercise, row) =>
                    Array.from(
                      { length: exercise.sets },
                      (_, col) =>
                        `<rect x="${full.x + col * pitch}" y="${y + row * pitch}" width="${pitch - 5}" height="${pitch - 5}" rx="4" fill="${volt}"/>`,
                    ).join(""),
                  )
                  .join(""),
            }
          : empty;
      // The first `count` exercises, then how many more there are.
      const list = (count: number): Block => {
        const lines = exercises.slice(0, count).map((exercise) => {
          const right =
            loads && exercise.load
              ? `${exercise.scheme} · ${exercise.load}`
              : exercise.scheme;
          const rightWidth = textWidth(right, styles.body);
          return {
            name: fit(exercise.name, styles.body, full.width - rightWidth - 12),
            right,
          };
        });
        const more = exercises.length - count;
        if (more > 0)
          lines.push({ name: shareCopy.moreExercises(more), right: "" });
        if (!lines.length) return empty;
        return {
          height: lines.length * 20 - 6,
          draw: (y) =>
            lines
              .map((line, index) => {
                const baseline = y + index * 20 + cap(styles.body);
                const extra = index >= count;
                return (
                  textEl(
                    draw,
                    line.name,
                    full.x,
                    baseline,
                    styles.body,
                    extra ? draw.tone.soft : white,
                  ) +
                  (line.right
                    ? textEl(
                        draw,
                        line.right,
                        full.x + full.width,
                        baseline,
                        styles.body,
                        draw.tone.soft,
                        "end",
                      )
                    : "")
                );
              })
              .join(""),
        };
      };
      const head = header(draw, content, fields, full);
      const lowerWith = (count: number) =>
        stack(
          [
            heroBlock(draw, stats[0], full, "8xl"),
            stats.length > 1 ? rule(draw, full) : empty,
            statGrid(draw, stats.slice(1), full),
            list(count),
          ],
          [22, 20, 22],
        );
      // Smaller squares first, then fewer listed exercises, until the card fits.
      let pitch = 21;
      let count = exercises.length;
      const topWith = (size: number) => stack([head, grid(size)], 26);
      while (!fitsFrame(draw, topWith(pitch), lowerWith(count))) {
        if (pitch > 11) pitch -= 2;
        else if (count > 0) count -= 1;
        else break;
      }
      return {
        background: ink,
        route: null,
        body: framed(draw, topWith(pitch), lowerWith(count)),
      };
    }
  }
}

/** Names as ink pills that wrap onto new lines. */
function pills(draw: Draw, names: string[], frame: Frame): Block {
  if (!names.length) return empty;
  const style: Style = { size: "xs", weight: "medium", tracking: "normal" };
  const height = 24;
  const placed: { name: string; x: number; row: number; width: number }[] = [];
  let x = frame.x;
  let row = 0;
  for (const name of names) {
    const shown = fit(name, style, frame.width - 20);
    const width = textWidth(shown, style) + 20;
    if (x + width > frame.x + frame.width && x > frame.x) {
      row += 1;
      x = frame.x;
    }
    placed.push({ name: shown, x, row, width });
    x += width + 6;
  }
  const rows = row + 1;
  return {
    height: rows * height + (rows - 1) * 6,
    draw: (y) =>
      placed
        .map(
          (pill) =>
            `<rect x="${r(pill.x)}" y="${r(y + pill.row * (height + 6))}" width="${r(pill.width)}" height="${height}" rx="12" fill="${ink}"/>` +
            textEl(
              draw,
              pill.name,
              pill.x + 10,
              y + pill.row * (height + 6) + height / 2 + cap(style) / 2,
              style,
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
  return layout(template, content, fields, "Geist Mono").route;
}

export type ShareCardOptions = {
  template: ShareTemplate;
  content: ShareContent;
  fields: ShareFields;
  /** An image of the route drawn to the card's `routeSlot`, as a URL or data URL. */
  routeImage?: string;
  /** The font family to name; the website embeds Geist Mono with `fontCss`. */
  fontFamily?: string;
  /** CSS placed in the SVG, such as an `@font-face` rule with the font embedded. */
  fontCss?: string;
  /** Output size in pixels; 1080 by 1920 unless set. */
  width?: number;
  height?: number;
  /** Leaves the background out, so the card's words sit over a Flyover video. */
  overlay?: boolean;
};

/** The card as an SVG document. Transparent templates leave the background clear. */
export function shareCardSvg(options: ShareCardOptions) {
  const family = options.fontFamily ?? "Geist Mono";
  const { body, route, background } = layout(
    options.template,
    options.content,
    options.fields,
    family,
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
    `<linearGradient id="nightFade" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0" stop-color="${ink}" stop-opacity="0.8"/><stop offset="0.24" stop-color="${ink}" stop-opacity="0"/>`,
    `<stop offset="0.46" stop-color="${ink}" stop-opacity="0"/><stop offset="0.7" stop-color="${ink}" stop-opacity="0.97"/>`,
    `<stop offset="1" stop-color="${ink}" stop-opacity="0.97"/></linearGradient>`,
    `<linearGradient id="paceRamp" x1="0" y1="0" x2="1" y2="0">${sharePaceRamp
      .map(
        (colour, index) =>
          `<stop offset="${index / 2}" stop-color="${colour}"/>`,
      )
      .join("")}</linearGradient>`,
    `<filter id="textShadow" x="-20%" y="-60%" width="140%" height="220%"><feDropShadow dx="0" dy="1" stdDeviation="6" flood-color="#000000" flood-opacity="0.4"/></filter>`,
    "</defs>",
    !transparent && !options.overlay && background
      ? `<rect width="360" height="640" fill="${background}"/>`
      : "",
    placed,
    "</svg>",
  ].join("");
}
