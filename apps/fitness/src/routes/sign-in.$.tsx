import { Ket } from "../components/ket";
import { PublicPage } from "../components/ui/public-page";
import { createFileRoute } from "@tanstack/react-router";
import { SignIn } from "@clerk/tanstack-react-start";
export const Route = createFileRoute("/sign-in/$")({
  component: () => (
    <PublicPage
      brand={<Ket motion size={28} className="me-[7px]" />}
      className="justify-items-center"
    >
      <SignIn
        routing="path"
        path="/sign-in"
        signUpUrl="/sign-up"
        forceRedirectUrl="/"
      />
    </PublicPage>
  ),
});
