import { foodRingTracks } from "@bent/fitness-contracts/food-rings";

/** The Food rings' size in points before the text size grows them. */
export const ringSize = 148;
export const ringTracks = foodRingTracks(ringSize);
// The centre total and its caption fit a box this share of the ring across, so they
// stay inside the protein ring's opening with room at the corners.
export const centreWidth = (0.8 * 2 * (ringTracks.inner.radius - ringTracks.inner.width / 2)) / ringSize;

// Menlo's digits are 0.602 em wide.
const digitWidth = 0.602;
// WCAG's large text is 14 pt bold, or 18.67 px.
const largeText = 18.67;

/**
 * Whether the centre total is still large text once it shrinks to fit the
 * centre. The centre and its text grow together with the text size, so the
 * base size decides. Totals of up to six digits stay large.
 */
export function centreTotalIsLarge(total: number) {
  return (ringSize * centreWidth) / (String(total).length * digitWidth) >= largeText;
}
