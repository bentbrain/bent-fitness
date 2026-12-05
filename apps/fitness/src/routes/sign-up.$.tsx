import { Ket } from "../components/ket";
import { PublicPage } from "../components/ui/public-page";
import { createFileRoute } from "@tanstack/react-router";
import { SignUp } from "@clerk/tanstack-react-start";
export const Route = createFileRoute("/sign-up/$")({
  component: () => (
    <PublicPage
      brand={<Ket expression="nudge" motion size={28} className="me-[7px]" />}
      className="justify-items-center"
    >
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/sign-in"
        forceRedirectUrl="/"
      />
    </PublicPage>
  ),
});
