// Server-side (Node.js runtime) Sentry initialization.
// Loaded by src/instrumentation.ts when NEXT_RUNTIME === "nodejs".
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  // Fraction of requests to trace for performance monitoring. 100% in dev
  // (low traffic, useful while testing), a light sample in production to
  // stay well within the free-tier event quota.
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,

  // Sentry's own debug logging — keep off outside of active troubleshooting.
  debug: false,
});
