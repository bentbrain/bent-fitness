import { HelpLinks, PublicPage } from "../components/ui/public-page";
import { createFileRoute } from "@tanstack/react-router";
import { SignUp } from "@clerk/tanstack-react-start";
export const Route = createFileRoute("/sign-up/$")({
  component: () => (
    <PublicPage className="justify-items-center">
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/sign-in"
        forceRedirectUrl="/"
      />
      <HelpLinks />
    </PublicPage>
  ),
});
