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

/** The website's latest answer, with `answered` false until one has been read. */
export type CheckedSetup = SetupAvailability & { answered: boolean };

/** What the app holds before the website answers, and after a request fails. */
export const unansweredSetup: CheckedSetup = { ...noSetup, answered: false };

/**
 * The connector URL assistant setup shows. The website's answer decides once
 * it arrives; until then, or when the request fails, the screen shows the URL
 * it was opened with.
 */
export function shownConnector(opened: string | null, current: CheckedSetup): string | null {
  return current.answered ? current.assistantEndpoint : opened;
}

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
