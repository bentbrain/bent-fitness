/**
 * The arithmetic behind a dragged sheet. A sheet's detents are positions:
 * how far the sheet sits below its fully raised place, in points, raised
 * first. Velocities are in points per millisecond, positive downwards, as
 * PanResponder reports them.
 */

/** A drag shorter than this, released slowly, springs back to where it began. */
export const springBackDistance = 12;

/** A release at least this fast moves the sheet one detent the way it was flicked. */
export const flickVelocity = 0.35;

/** How quickly a released sheet would slow down, as UIKit's fast scroll deceleration. */
const deceleration = 0.99;

/** A finger still for longer than this before lifting has no speed left. */
const staleVelocityAfter = 50;

/** UIKit's rubber-band constant. */
const rubberBandConstant = 0.55;

/**
 * How far the sheet moves when the finger has gone `overshoot` points past
 * a limit. It moves less the further the finger goes and never reaches
 * `dimension`, as a UIScrollView does past its edge.
 */
export function rubberBand(overshoot: number, dimension: number): number {
  if (overshoot <= 0 || dimension <= 0) return 0;
  return (1 - 1 / ((overshoot * rubberBandConstant) / dimension + 1)) * dimension;
}

/**
 * Where the sheet sits while a finger drags it: it follows the finger
 * between `min` and `max` and rubber-bands past either.
 */
export function dragPosition(start: number, distance: number, min: number, max: number, dimension: number): number {
  const position = start + distance;
  if (position < min) return min - rubberBand(min - position, dimension);
  if (position > max) return max + rubberBand(position - max, dimension);
  return position;
}

/**
 * The speed to settle with. PanResponder keeps the speed of the last move,
 * so a finger that stopped before lifting would otherwise still flick.
 */
export function releaseVelocity(velocity: number, sinceLastMove: number): number {
  return sinceLastMove > staleVelocityAfter ? 0 : velocity;
}

/** How much further a sheet released at `velocity` would travel before it stopped. */
export function projectedDistance(velocity: number): number {
  return (velocity * deceleration) / (1 - deceleration);
}

/**
 * The detent a released drag settles on. A flick goes to the next detent
 * the way it points from where the sheet is. Otherwise the sheet settles
 * on the detent nearest to where it would coast, and a short drag springs
 * back. One drag moves at most one detent, so a hard flick down from the
 * tallest size stops at the next one.
 */
export function settleDetent(detents: readonly number[], from: number, position: number, velocity: number): number {
  const last = detents.length - 1;
  const start = detents[from];
  if (start === undefined || last < 0) return Math.max(0, Math.min(from, last));
  const flicked = Math.abs(velocity) >= flickVelocity;
  if (!flicked && Math.abs(position - start) < springBackDistance) return from;
  const target = flicked
    ? nextDetent(detents, position, Math.sign(velocity))
    : nearestDetent(detents, position + projectedDistance(velocity));
  const step = Math.max(from - 1, Math.min(from + 1, target));
  return Math.max(0, Math.min(last, step));
}

function nearestDetent(detents: readonly number[], position: number) {
  let nearest = 0;
  detents.forEach((detent, index) => {
    if (Math.abs(detent - position) < Math.abs((detents[nearest] ?? detent) - position)) nearest = index;
  });
  return nearest;
}

/** The first detent beyond `position` in `direction`, or the end detent when none is. */
function nextDetent(detents: readonly number[], position: number, direction: number) {
  if (direction > 0) {
    const below = detents.findIndex((detent) => detent > position);
    return below === -1 ? detents.length - 1 : below;
  }
  const above = detents.findLastIndex((detent) => detent < position);
  return above === -1 ? 0 : above;
}
