import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

/** CSS and Web Animations can also move a still via a wrapping element. */
export async function expectRigMotion(page: Page) {
  const figures = page.locator(
    '[data-slot="bounce"], [data-slot="bounce-rig"], [data-slot="ket"]',
  );
  expect(await figures.count()).toBeGreaterThan(0);
  const violations = await figures.evaluateAll((figures) => {
    const issues: string[] = [];
    for (const figure of figures) {
      const effects = figure.getAnimations({ subtree: true });
      for (let node = figure.parentElement; node; node = node.parentElement) {
        effects.push(...node.getAnimations());
        if (
          node.querySelector(
            ":scope > animateTransform, :scope > animateMotion",
          )
        )
          issues.push("Moving the SVG around Bounce");
      }
      for (const { effect } of effects) {
        if (!(effect instanceof KeyframeEffect)) continue;
        if (
          effect
            .getKeyframes()
            .some((frame) =>
              ["transform", "translate", "rotate", "scale", "offsetPath"].some(
                (key) => key in frame,
              ),
            )
        )
          issues.push("Moving Bounce with CSS or Web Animations");
      }
      for (const animation of figure.querySelectorAll(
        "animate, animateTransform, animateMotion",
      ))
        if (!animation.closest('[data-slot="bounce-rig"]'))
          issues.push("Moving a still drawing of Bounce");
    }
    return issues;
  });
  expect(violations).toEqual([]);
}
