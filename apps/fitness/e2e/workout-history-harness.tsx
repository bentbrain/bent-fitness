/**
 * Draws the workout screen like `workout-harness.tsx`, with four finished
 * Strength A workouts before it, so each exercise has earlier sessions.
 */
import { earlierWorkouts, memoryTransport, workout } from "./synthetic-workout";
import { renderWorkoutHarness } from "./workout-harness-view";

renderWorkoutHarness(memoryTransport(workout, earlierWorkouts()));
