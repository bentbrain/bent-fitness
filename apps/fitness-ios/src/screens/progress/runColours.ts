/**
 * The run results screen's colour ramp and scales: the map, the splits and
 * the readout colour a pace the same way, from slow to fast.
 */

function channels(hex: string) {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff] as const;
}

/** A `#rrggbb` colour `t` of the way from `from` to `to`. */
export function mixHex(from: string, to: string, t: number) {
  const a = channels(from);
  const b = channels(to);
  const k = Math.min(1, Math.max(0, t));
  return `#${a
    .map((channel, index) => Math.round(channel + (b[index]! - channel) * k))
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** A pace's colour on the slow → mid → fast ramp, as the route map draws it. */
export function paceRampColour(
  pace: number,
  range: { fast: number; slow: number },
  ramp: readonly [slow: string, mid: string, fast: string],
) {
  const position = range.slow > range.fast ? (range.slow - pace) / (range.slow - range.fast) : 0.5;
  const t = Math.min(1, Math.max(0, position));
  return t < 0.5 ? mixHex(ramp[0], ramp[1], t * 2) : mixHex(ramp[1], ramp[2], t * 2 - 1);
}

/**
 * Each split bar's length, 0.08–1, on one speed scale: the fastest split
 * nearly fills the row and a split two minutes a kilometre slower than the
 * slowest would be empty.
 */
export function splitBarShares(paces: readonly number[]) {
  if (!paces.length) return [];
  const fastest = Math.min(...paces) - 15;
  const slowest = Math.max(...paces) + 120;
  const span = 1 / fastest - 1 / slowest;
  return paces.map((pace) => Math.max(0.08, Math.min(1, (1 / pace - 1 / slowest) / span)));
}

/** Recorded paces outside 2:00–20:00 /km, such as a near-standstill recovery, don't set the track's range. */
const plausible = { fastest: 120, slowest: 1200 };

/**
 * The planned steps' shared pace track, slower on the left and faster on
 * the right, padded around every target range and every plausible recorded
 * pace, with at most four labels, a whole number of minutes apart. A
 * recorded pace inside a target's range is plausible however slow. A pace
 * outside the track sits at its end.
 */
export function stepTrackScale(recorded: readonly number[], targets: readonly number[] = []) {
  const fastest = Math.min(plausible.fastest, ...targets);
  const slowest = Math.max(plausible.slowest, ...targets);
  const known = [...targets, ...recorded.filter((pace) => pace >= fastest && pace <= slowest)];
  if (!known.length) known.push(300, 420);
  const slow = Math.ceil((Math.max(...known) + 25) / 15) * 15;
  const fast = Math.floor((Math.min(...known) - 25) / 15) * 15;
  const every = Math.max(1, Math.ceil((slow - fast) / 60 / 4)) * 60;
  const ticks: number[] = [];
  for (let pace = Math.floor(slow / every) * every; pace > fast; pace -= every) if (pace < slow) ticks.push(pace);
  return {
    slow,
    fast,
    ticks,
    /** Where a pace sits, 0 at the slow end to 1 at the fast end. */
    at: (pace: number) => Math.min(1, Math.max(0, (slow - pace) / (slow - fast))),
  };
}
