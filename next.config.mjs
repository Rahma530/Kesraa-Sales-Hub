import { withSentryConfig } from "@sentry/nextjs/config";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Produces a trimmed, self-contained build in .next/standalone that only
  // includes the node_modules each page actually needs — instead of the
  // full node_modules folder. This is what keeps the Hostinger Archive
  // Upload zip small; see README deploy notes.
  output: "standalone",
  // Hostinger's build container has a very low OS thread/process limit.
  // Next.js runs type-checking and ESLint in parallel worker threads during
  // `next build`, and spawning those workers crashes the build there with
  // "OS can't spawn worker thread: Resource temporarily unavailable".
  // The code is already type-checked and linted locally (and in CI/local
  // `npm run build`), so it's safe to skip re-checking at deploy time.
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  webpack: (config, { isServer }) => {
    // Prevent webpack from bundling Node.js-only packages on any side
    config.externals = [
      ...(config.externals || []),
      "@aws-sdk/client-s3",
      "fluent-ffmpeg",
    ];
    return config;
  },
};

export default withSentryConfig(nextConfig, {
  // Suppresses the wrapper's own build-time logging — keeps Hostinger
  // build output readable, matching this file's existing eslint/typescript
  // ignoreBuildErrors choices above (already type-checked/linted locally).
  silent: true,

  // Skip auto source-map upload: that needs a Sentry auth token wired into
  // the build environment, which isn't set up yet. Error stack traces will
  // still work, just without mapping back to original (unminified) source
  // lines until this is turned on later.
  sourcemaps: {
    disable: true,
  },

  // Keep the automatic /monitoring tunnel route off for now — not needed
  // for basic error reporting, and avoids adding an extra API route.
  tunnelRoute: undefined,
});
