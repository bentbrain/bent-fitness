import { createFileRoute } from "@tanstack/react-router";
import { ExercisesSkeleton } from "../components/skeletons";
import { z } from "zod";
import { ExercisesScreen } from "../components/exercises";
export const Route = createFileRoute("/_app/guides")({
  head: () => ({ meta: [{ title: "Exercises · Fitness · bent.build" }] }),
  validateSearch: (search: Record<string, unknown>): { exercise?: string } => ({
    exercise: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional()
      .catch(undefined)
      .parse(search.exercise),
  }),
  pendingComponent: ExercisesSkeleton,
  component: Screen,
});
function Screen() {
  const { exercise } = Route.useSearch();
  // The screen stays mounted between guides, so the catalogue keeps its
  // filter and scroll; the How to panel remounts for each exercise.
  return <ExercisesScreen exercise={exercise} />;
}
