import { clerkBackend, syntheticUserIds } from "./clerk-backend";

/**
 * The synthetic accounts the provider checks sign in with. Clerk treats
 * `+clerk_test` addresses as test addresses and sends them no mail.
 * FITNESS_ALLOWED_EMAILS lists the first two; the last one has no access.
 */
const providerAccounts = [
  "fitness-a+clerk_test@example.com",
  "fitness-b+clerk_test@example.com",
  "fitness-denied+clerk_test@example.com",
];

/**
 * Creates each synthetic account in the Clerk development application
 * when it's missing, so a new application needs no setup by hand. The
 * accounts have no password: the checks sign in with sign-in tokens.
 */
export default async function createProviderAccounts() {
  const secret = process.env.CLERK_SECRET_KEY ?? "";
  if (!secret.startsWith("sk_test_"))
    throw Error("Provider checks require a Clerk development application.");
  const exists = async (email: string) =>
    (await syntheticUserIds(email)).length > 0;
  for (const email of providerAccounts) {
    if (await exists(email)) continue;
    const created = await clerkBackend("/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email_address: [email],
        skip_password_requirement: true,
      }),
    });
    // Another run may have created it at the same time.
    if (!created.ok && !(await exists(email)))
      throw Error(
        `Clerk answered ${created.status} when creating a synthetic account. Turn on sign-in with email address in the Clerk development application.`,
      );
  }
}
