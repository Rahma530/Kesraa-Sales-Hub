import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// Native ESLint 9 flat config, replacing the old .eslintrc.json
// ("extends": "next/core-web-vitals") — required since Next.js 16 removed
// `next lint` entirely (see package.json's "lint" script, now a plain
// `eslint .`) and eslint-config-next 16.x only ships a flat-config export.
const eslintConfig = defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // eslint-config-next 16's core-web-vitals pulls in a major-version
      // bump of eslint-plugin-react-hooks that adds four "React Compiler
      // readiness" rules (purity/immutability/static-components/
      // set-state-in-effect). Now enabled as a deliberate stricter-linting
      // pass (see PR description for the findings this surfaced and how
      // each was triaged).
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/set-state-in-effect": "warn",
      // eslint-config-next/typescript's "recommended" preset sets this to
      // "error" by default. Turning the rule on at all is new here (it was
      // deliberately left off before — see git history on this file) and
      // surfaced ~140 pre-existing `any` usages across the codebase, almost
      // entirely in two shapes: (1) API route handlers' request bodies and
      // Prisma `include`-shaped query results, and (2) event handlers
      // (`(e: any) =>`) for native DOM/React events. Fixing all ~140
      // properly means writing real types for each — a worthwhile, but
      // separate and substantial, follow-up pass of its own; rushing it
      // inside this change risks subtly wrong types that `as any`-cast
      // their way back in anyway. Kept at "warn" (not "off") so it's
      // visible in `npm run lint` output and discourages *new* `any` usage
      // going forward, without blocking CI (`npm run lint` has no
      // `--max-warnings`, so warnings don't fail the build) on a backlog
      // this size.
      "@typescript-eslint/no-explicit-any": "warn",
      // Standard convention: a leading underscore marks a variable/argument
      // as deliberately unused (a required callback/Proxy-trap parameter
      // that has to be there positionally, a destructured value kept only
      // for documentation). Recognizing it here avoids scattering one-off
      // eslint-disable comments for this specific, well-understood case.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Standalone, one-off Node/CommonJS scripts run manually from the CLI
    // (`node fix.js`, etc.) — not part of the Next.js app or its build, so
    // the app's import-style/typescript rules don't apply to them.
    // jest.config.js is CommonJS by Jest's own convention (require/module.exports),
    // which is correct as-is, not a lint violation to fix.
    "jest.config.js",
    "fix.js",
    "migrate.js",
    "update-lead.js",
    "test-presence.js",
  ]),
]);

export default eslintConfig;
