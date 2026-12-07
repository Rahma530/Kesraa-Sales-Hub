#!/usr/bin/env node
// Entry point for Hostinger's "Node.js" Cron Job type (hPanel → Websites →
// Cron Jobs). Hostinger runs this file directly with its own Node binary,
// passing in the site's real environment variables via --env-file — it
// does NOT visit a URL itself. So instead of duplicating the Prisma/DB
// logic here (which would mean maintaining it twice), this script just
// makes the same HTTP request a browser-based "visit a URL" cron would
// have made: it calls the app's own /api/cron/run-checks endpoint (see
// src/app/api/cron/run-checks/route.ts), using the app's own running
// instance to do the actual work.
//
// Required env vars (already present if --env-file points at the site's
// real .env):
//   CRON_SECRET  — must match the same value the API route checks.
//   NEXTAUTH_URL — the site's own base URL (e.g. https://salescrm.kesraa.com),
//                  already set for NextAuth; reused here so there's no new
//                  "what's my own domain" env var to keep in sync.

const secret = process.env.CRON_SECRET;
const baseUrl = process.env.NEXTAUTH_URL;

if (!secret) {
  console.error("[cron] CRON_SECRET is not set — refusing to run.");
  process.exit(1);
}
if (!baseUrl) {
  console.error("[cron] NEXTAUTH_URL is not set — don't know this site's own URL.");
  process.exit(1);
}

const url = `${baseUrl.replace(/\/$/, "")}/api/cron/run-checks?secret=${encodeURIComponent(secret)}`;

fetch(url, { method: "POST" })
  .then(async (res) => {
    const body = await res.text();
    console.log(`[cron] ${new Date().toISOString()} status=${res.status} body=${body}`);
    if (!res.ok) process.exit(1);
  })
  .catch((err) => {
    console.error("[cron] request failed:", err);
    process.exit(1);
  });
