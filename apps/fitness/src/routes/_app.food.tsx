import { createFileRoute } from "@tanstack/react-router";
import { FoodSkeleton } from "../components/skeletons";
import { FoodScreen } from "../components/app";
export const Route = createFileRoute("/_app/food")({
  head: () => ({ meta: [{ title: "Food · byo.fitness" }] }),
  pendingComponent: FoodSkeleton,
  component: FoodScreen,
});
