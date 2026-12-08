/**
 * Next.js startup hook (V5, Phase 2): validate the environment when the
 * server starts. NOTE (proven by the V5 failure tests): Next.js logs an
 * instrumentation error and KEEPS SERVING — throwing here does not stop
 * `next start`. This hook is therefore defense in depth for the dev path;
 * the hard fail-loud enforcement for the production serving path lives
 * in server.mjs, which validates before opening a port.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertAppEnvAtStartup } = await import("./server/env");
  assertAppEnvAtStartup();
}
