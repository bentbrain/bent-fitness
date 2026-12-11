/**
 * Draws the workout screen in the page that imports this module, with no
 * account: the synthetic Strength A workout in progress, saved to memory.
 * Browser checks load a public page, import this module through the dev
 * server and measure the real workout components at phone widths.
 */
import { memoryTransport, workout } from "./synthetic-workout";
import { renderWorkoutHarness } from "./workout-harness-view";

renderWorkoutHarness(memoryTransport(workout));
