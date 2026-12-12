import { createFileRoute } from "@tanstack/react-router";
import { GuidesHome } from "../components/docs";

export const Route = createFileRoute("/docs/")({
  head: () => ({
    meta: [
      { title: "Fitness guides · bent Fitness" },
      {
        name: "description",
        content:
          "Learn how to plan training, record workouts and meals, use Apple Watch and connect an assistant to bent Fitness.",
      },
    ],
  }),
  component: GuidesHome,
});
