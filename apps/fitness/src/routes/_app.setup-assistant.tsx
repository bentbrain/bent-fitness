import { createFileRoute, Link, useLoaderData } from "@tanstack/react-router";
import { DetailSkeleton } from "../components/skeletons";
import { Button } from "@bent/ui/sdk/button";
import {
  assistantClients,
  assistantSetupCopy,
  setupCopy,
} from "@bent/fitness-contracts/onboarding";
import type { AssistantClient } from "@bent/fitness-contracts/onboarding";
import { useState } from "react";
import { planChosen } from "@bent/fitness-contracts/domain";
import { useAccount } from "../components/account-context";
import { ChoiceField } from "../components/fields";
import { Page } from "../components/ui/page";
import { plainLinkClass } from "../components/ui/public-page";
import { textLinkVariants } from "../components/ui/text-link";

export const Route = createFileRoute("/_app/setup-assistant")({
  head: () => ({
    meta: [{ title: "Set up with an assistant · bent Fitness" }],
  }),
  pendingComponent: DetailSkeleton,
  component: AssistantSetup,
});

function AssistantSetup() {
  const { assistantEndpoint } = useLoaderData({ from: "__root__" });
  const { sync, settings } = useAccount();
  const planned = planChosen(settings);
  const [client, setClient] = useState<AssistantClient>("claude");
  const [status, setStatus] = useState("");
  const selected = assistantClients.find((item) => item.value === client);
  const { connect, conversation, review } = assistantSetupCopy;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(assistantSetupCopy.copied);
    } catch {
      setStatus(assistantSetupCopy.copyFailed);
    }
  }

  return (
    <Page className="mb-4 block rounded-lg border border-border bg-card p-6 shadow-card">
      <h1 className="mb-1.5">{setupCopy.assistant}</h1>
      {assistantEndpoint ? (
        <>
          <p className="mb-4">{setupCopy.assistantDescription}</p>

          <ChoiceField
            label={assistantSetupCopy.client}
            value={client}
            items={assistantClients}
            onValueChange={(value) => {
              const next = assistantClients.find(
                (item) => item.value === value,
              );
              if (next) setClient(next.value);
            }}
          />
          <ol className="my-4 grid list-decimal gap-4 ps-6">
            <li>
              <h2 className="m-0">{connect.title}</h2>
              <p className="mb-4">{connect.body}</p>
              {selected?.instructions && (
                <p className="mb-4">
                  <a
                    href={selected.instructions}
                    className={textLinkVariants()}
                  >
                    {connect.instructions(selected.label)}
                  </a>
                </p>
              )}
              <p className="mb-4 wrap-anywhere">
                <code>{assistantEndpoint}</code>
              </p>
              <Button
                appearance="outline"
                onClick={() => void copy(assistantEndpoint)}
              >
                {connect.copy}
              </Button>
              <p className="mb-3.5 text-[0.875rem] text-muted-foreground">
                {connect.access}
              </p>
            </li>
            <li>
              <h2 className="m-0">{conversation.title}</h2>
              {sync.profilePending ? (
                <p className="mb-4" role="status">
                  {setupCopy.sync}
                </p>
              ) : (
                <>
                  <p className="mb-4">{conversation.body}</p>
                  <blockquote className="mx-0 mb-4 border-s-2 border-current ps-3">
                    {conversation.prompt}
                  </blockquote>
                  <Button
                    appearance="outline"
                    onClick={() => void copy(conversation.prompt)}
                  >
                    {conversation.copy}
                  </Button>
                </>
              )}
            </li>
            <li>
              <h2 className="m-0">{review.title}</h2>
              <p className="mb-4">{planned ? review.body : review.empty}</p>
              <Button
                appearance="primary"
                render={<Link to="/proposal" search={{}} />}
              >
                {review.action}
              </Button>
            </li>
          </ol>
          <p className="mb-4" role="status">
            {status}
          </p>
        </>
      ) : (
        <p className="mb-4">{assistantSetupCopy.unavailable}</p>
      )}
      <Button className={plainLinkClass} render={<Link to="/" search={{}} />}>
        {planned ? assistantSetupCopy.back : assistantSetupCopy.choose}
      </Button>
    </Page>
  );
}
