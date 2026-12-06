// Browser-side Sentry initialization. Next.js auto-loads this file (it
// replaces the older sentry.client.config.ts pattern) and bundles it into
// the client JS, so this DSN value becomes publicly visible in the
// browser — that's expected and safe; a Sentry DSN is an event-submission
// address, not a secret credential.
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
  debug: false,
});

// Captures errors during client-side route transitions (App Router).
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
