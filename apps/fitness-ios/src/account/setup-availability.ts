import { z } from "zod";
import { assistantConnector } from "@bent/fitness-contracts/onboarding";

const availability = z.object({
  publicSignup: z.boolean(),
  assistantSetup: z.boolean(),
  assistantEndpoint: z.unknown().optional(),
});

/** What the website can set up now. */
export type SetupAvailability = { publicSignup: boolean; assistantEndpoint: string | null };

/** What the app offers before the website's answer arrives or when it can't be read. */
export const noSetup: SetupAvailability = { publicSignup: false, assistantEndpoint: null };

/**
 * Reads the website's `/api/setup` answer. Assistant setup is offered only
 * with a connector URL to show, so a website that doesn't send one offers none.
 */
export function setupAvailability(data: unknown): SetupAvailability | null {
  const parsed = availability.safeParse(data);
  if (!parsed.success) return null;
  return {
    publicSignup: parsed.data.publicSignup,
    assistantEndpoint: parsed.data.assistantSetup ? assistantConnector(parsed.data.assistantEndpoint) : null,
  };
}
