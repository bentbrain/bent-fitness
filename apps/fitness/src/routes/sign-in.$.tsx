import { HelpLinks, PublicPage } from "../components/ui/public-page";
import { createFileRoute } from "@tanstack/react-router";
import { SignIn } from "@clerk/tanstack-react-start";
export const Route = createFileRoute("/sign-in/$")({
  component: () => (
    <PublicPage className="justify-items-center">
      <SignIn
        routing="path"
        path="/sign-in"
        signUpUrl="/sign-up"
        forceRedirectUrl="/"
      />
      <HelpLinks />
    </PublicPage>
  ),
});
