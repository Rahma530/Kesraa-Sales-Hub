// Jest config for this Next.js 14 App Router project.
//
// next/jest wires up Jest to use the same SWC compiler Next.js itself uses
// (so TypeScript/JSX/the "@/..." path alias all just work, matching
// tsconfig.json) without us hand-maintaining a separate ts-jest/babel setup.
const nextJest = require("next/jest");

const createJestConfig = nextJest({
  // Points next/jest at the Next.js app so it can load next.config.mjs and
  // .env files the same way `next build`/`next dev` do.
  dir: "./",
});

/** @type {import('jest').Config} */
const customJestConfig = {
  testEnvironment: "node",
  testPathIgnorePatterns: ["<rootDir>/node_modules/", "<rootDir>/.next/"],
  // Only match our own test files — avoids Jest trying to run anything
  // under node_modules or .next as a test suite.
  testMatch: ["<rootDir>/src/**/*.test.ts", "<rootDir>/src/**/*.test.tsx"],
};

module.exports = createJestConfig(customJestConfig);
