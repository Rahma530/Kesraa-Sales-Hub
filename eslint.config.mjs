import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

// Native ESLint 9 flat config, replacing the old .eslintrc.json
// ("extends": "next/core-web-vitals") — required since Next.js 16 removed
// `next lint` entirely (see package.json's "lint" script, now a plain
// `eslint .`) and eslint-config-next 16.x only ships a flat-config export.
//
// Deliberately NOT adding eslint-config-next/typescript here: the old
// config never included it either (core-web-vitals only), and turning it
// on now would surface ~180 pre-existing `no-explicit-any`/etc. findings
// across the codebase that are out of scope for this upgrade — a real
// stricter-linting pass is a separate, deliberate decision to make later,
// not a side effect of a dependency-version bump.
const eslintConfig = defineConfig([
  ...nextCoreWebVitals,
  {
    rules: {
      // eslint-config-next 16's core-web-vitals pulls in a major-version
      // bump of eslint-plugin-react-hooks that adds four brand-new "React
      // Compiler readiness" rules (purity/immutability/static-components/
      // set-state-in-effect) — none of these existed under the old
      // eslint-config-next@14 setup. They surface ~25 real findings spread
      // across core, frequently-used components (ChatBox, LeadTable,
      // NotificationBell, MarketingPerformanceClient...), each of which
      // would need individual review/behavioral verification rather than a
      // blanket fix. Turning this on is a valuable follow-up in its own
      // right, but it's a separate decision from "upgrade Next.js to close
      // its CVEs" — so it's switched off here to keep this upgrade scoped
      // to its actual goal, matching what was actually enforced before.
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
      "react-hooks/static-components": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
