import { createFileRoute } from "@tanstack/react-router";
import { DetailSkeleton } from "../components/skeletons";
import { ProposalScreen } from "../components/plan-proposal";
export const Route = createFileRoute("/_app/proposal")({
  head: () => ({ meta: [{ title: "Plan proposal · Fitness · bent.build" }] }),
  pendingComponent: DetailSkeleton,
  component: ProposalScreen,
});
