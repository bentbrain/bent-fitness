import { createFileRoute, notFound } from "@tanstack/react-router";
import { docTopics } from "../doc-topics";
import { GuidePage } from "../components/docs";

export const Route = createFileRoute("/docs/$topic")({
  loader: ({ params }) => {
    const topic = docTopics.find(({ slug }) => slug === params.topic);
    if (!topic) throw notFound();
    return topic;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.title ?? "Guides"} · bent Fitness` },
      { name: "description", content: loaderData?.summary },
    ],
  }),
  component: TopicPage,
});

function TopicPage() {
  return <GuidePage topic={Route.useLoaderData()} />;
}
