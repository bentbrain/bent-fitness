import { createFileRoute } from "@tanstack/react-router";
import { About } from "../components/about";
export const Route = createFileRoute("/_app/about")({
  head: () => ({ meta: [{ title: "About · Fitness · bent.build" }] }),
  component: About,
});
