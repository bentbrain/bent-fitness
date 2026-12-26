/**
 * Waits for a request Playwright sends for a page. When it gets no answer,
 * Playwright's error lists the request's details, so this throws a fixed
 * message that points to the caller instead.
 */
export async function withoutDetails<T>(sent: Promise<T>) {
  const failure = new Error("A request to Fitness got no answer.");
  Error.captureStackTrace(failure, withoutDetails);
  return sent.catch((): never => {
    throw failure;
  });
}
