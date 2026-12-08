import { withSentryConfig } from "@sentry/nextjs/config";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Produces a trimmed, self-contained build in .next/standalone that only
  // includes the node_modules each page actually needs — instead of the
  // full node_modules folder. This is what keeps the Hostinger Archive
  // Upload zip small; see README deploy notes.
  output: "standalone",
  // Hostinger's build container has a very low OS thread/process limit.
  // Next.js runs type-checking in a parallel worker thread during
  // `next build`, and spawning it crashes the build there with
  // "OS can't spawn worker thread: Resource temporarily unavailable".
  // The code is already type-checked locally (and in CI/local
  // `npm run build`), so it's safe to skip re-checking at deploy time.
  //
  // (There used to be a matching `eslint: { ignoreDuringBuilds: true }`
  // here too, for the same reason — but Next.js 16 removed `next build`'s
  // automatic lint step entirely (and the `eslint` config key along with
  // it), so linting is now only ever run explicitly via `npm run lint`,
  // never implicitly during a build on any environment.)
  typescript: {
    ignoreBuildErrors: true,
  },
  // `unzipper` (used by our own streaming .xlsx *reader* in
  // src/lib/xlsx-stream/node-zip.ts) and `exceljs` (used by our .xlsx
  // *writer*, src/lib/xlsx-export.ts, for the real "Export Excel" feature
  // in src/app/api/leads/export/route.ts) both pull in an *optional*,
  // never-actually-used code path for reading/writing a zip straight from
  // S3 that does a plain `require('@aws-sdk/client-s3')` inside a function
  // body. That package isn't (and shouldn't be) a dependency of this
  // project — but Next's bundler statically resolves every `require()` it
  // can see while tracing the server bundle, regardless of whether that
  // branch ever runs, and fails the whole build on the missing module.
  // Marking these as external tells Next to leave them (and their own
  // dependencies) un-bundled and just `require()` them normally from
  // node_modules at runtime instead — which works fine, since this app
  // never calls the S3 branch that needs the missing package.
  serverExternalPackages: ["unzipper", "exceljs"],
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
    // Turbopack normally runs its webpack-loader/PostCSS child processes
    // (here: Sentry's valueInjectionLoader) in separate OS processes that
    // talk back to the main build over a loopback TCP socket
    // (127.0.0.1:<port>). Hostinger's build container's sandbox/firewall
    // blocks that local TCP connection outright ("ECONNREFUSED
    // 127.0.0.1:23125"), which fails the whole build — this isn't a code
    // bug, it's the same category of restriction as the OS-thread limit
    // noted above for `typescript.ignoreBuildErrors`. Switching the loader
    // runtime from child processes to worker threads avoids the TCP step
    // entirely (same process, no socket), which Next.js's own error message
    // for this points at directly.
    turbopackPluginRuntimeStrategy: "workerThreads",
  },
};

export default withSentryConfig(nextConfig, {
  // Suppresses the wrapper's own build-time logging — keeps Hostinger
  // build output readable, matching this file's existing eslint/typescript
  // ignoreBuildErrors choices above (already type-checked/linted locally).
  silent: true,

  // Identifies which Sentry org/project to upload source maps to. These two
  // are not secret (they're just slugs, visible in the Sentry project URL),
  // so they're safe to commit directly rather than needing their own env
  // vars. The actual secret is SENTRY_AUTH_TOKEN below, read from the
  // environment (never committed).
  org: "kesra",
  project: "kesraa-sales-hub",

  // Reads SENTRY_AUTH_TOKEN from the environment automatically. When this
  // var is set (locally in .env, and on Hostinger's real .env), the build
  // uploads source maps to Sentry so stack traces map back to real,
  // unminified source lines instead of compiled/minified code. When it's
  // NOT set (e.g. this sandbox has none), the plugin just skips the upload
  // step and the build still succeeds — error reporting itself still works
  // either way, only the readability of stack traces depends on this.
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Keep the automatic /monitoring tunnel route off for now — not needed
  // for basic error reporting, and avoids adding an extra API route.
  tunnelRoute: undefined,
});
