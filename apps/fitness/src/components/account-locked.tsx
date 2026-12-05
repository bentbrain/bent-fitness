import { Button } from "@bent/ui/sdk/button";
import { accountSwitchedMessage } from "../account-guard";
import { Alert, AlertDescription } from "./ui/alert";
import { ActionRow, PublicPage } from "./ui/public-page";

/**
 * The page once another tab signed in another account. It shows no
 * account's data and stays until it reloads: see account-guard.
 */
export function AccountLocked() {
  return (
    <PublicPage>
      <Alert variant="missed" role="alert">
        <AlertDescription>
          <p>{accountSwitchedMessage}</p>
        </AlertDescription>
      </Alert>
      <ActionRow>
        <Button appearance="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </ActionRow>
    </PublicPage>
  );
}
