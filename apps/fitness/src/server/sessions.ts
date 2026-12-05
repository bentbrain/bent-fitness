/** Whether browser sessions are configured. */
export const sessionsConfigured = () =>
  Boolean(
    process.env.CLERK_SECRET_KEY && process.env.VITE_CLERK_PUBLISHABLE_KEY,
  );
