// Shared helper for the extremely common `catch (e) { ...e.message... }`
// pattern used across this codebase's API routes and client components.
//
// Before this helper existed, every one of those catch blocks typed its
// binding as `catch (e: any)` just to be able to read `e.message` — that's
// what made up the large majority of this project's `no-explicit-any`
// lint-warning backlog (see eslint.config.mjs's comment on that rule).
// TypeScript's own default for an untyped catch binding is `unknown` (this
// project has "strict": true, which implies useUnknownInCatchVariables), so
// `catch (e)` + this helper gives the exact same safety `any` gave up,
// without the `any`.
export function getErrorMessage(e: unknown, fallback = "An unexpected error occurred"): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return fallback;
}
