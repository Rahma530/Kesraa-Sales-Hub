import * as Sentry from "@sentry/nextjs";

// Next.js instrumentation hook (stable since Next.js 14.0.4 — no
// experimental flag needed on this project's 14.2.35).
// Registers the right Sentry init for whichever runtime this process is.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Lets Sentry capture errors thrown in Server Components, Route Handlers,
// and middleware that Next.js's own error handling would otherwise swallow.
export const onRequestError = Sentry.captureRequestError;
