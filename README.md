# Kesra Sales CRM (TeleSales CRM)

An internal sales operations platform for Kesraa: lead intake (manual, Excel/CSV bulk upload, and
automated ad-platform sheet sync), a Tele-Sales → Sales handoff pipeline, real meeting scheduling
with AI-assisted transcription and follow-up recommendations, team chat, notifications, and
marketing performance/payment tracking — all on one Next.js + PostgreSQL (Prisma) application.

> **Status:** actively developed, internal line-of-business system. This README documents what is
> verifiably implemented in this repository today, confirmed by reading the code rather than
> assumed.

---

## Table of contents

- [Why this exists](#why-this-exists)
- [Roles](#roles)
- [Key features](#key-features)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Environment variables](#environment-variables)
- [Local development](#local-development)
- [Database setup](#database-setup)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Security and privacy notes](#security-and-privacy-notes)
- [Contributing](#contributing)
- [License](#license)

---

## Why this exists

Kesraa's sales organization is split into a Tele-Sales team (first contact: calls/chats with
leads, no in-person meetings) and a Sales team (holds the actual customer meetings and closes
deals). Leads arrive from several places — manual entry, bulk Excel/CSV upload, and an
ads-platform Google Sheet synced automatically — and need one shared system to track lead status,
who owns each lead, when a meeting was booked and what came out of it, and whether marketing
renewal/upsell targets are being hit. This system replaces spreadsheets and ad-hoc chat threads
with a single role-scoped application backed by PostgreSQL via Prisma.

## Roles

Defined in `src/lib/enums.ts` (`Role` enum) and enforced in `src/lib/permissions.ts` /
`src/lib/lead-scope.ts`:

| Role | Scope |
|---|---|
| `ADMIN` | Full system access and configuration |
| `HEAD_OF_SALES` | Oversees the Sales team; client/meeting visibility across Sales |
| `HEAD_OF_TELE_SALES` | Oversees the Tele-Sales team; reviews and assigns incoming ads-sheet leads |
| `TELE_SALES` | First-contact lead work: calls leads, qualifies, books handoff to Sales |
| `SALES` | Holds customer meetings, closes deals, manages its own client relationships |

## Key features

- **Lead lifecycle** — `Lead` records move through a detailed status set (`LeadStatus`:
  `NEW → CONTACTED → ... → TRANSFERRED_TO_SALES → CLOSED_WON/CLOSED_LOST`, plus tiering as
  `HOT`/`WARM`/`COLD`), with every change recorded as an `Activity` entry for audit history.
- **Three lead sources** (`LeadSource` enum) — manual entry, bulk Excel/CSV upload
  (`src/lib/tele-sales-data-upload.ts`, `src/lib/workbook-utils.ts`, a custom streaming XLSX
  reader for large files), and an automated **ads-platform Google Sheet sync**
  (`AdsSheetConfig`, `src/lib/google-sheets.ts`, `/api/ads-sheet/sync`) that lands new leads in a
  review queue for `HEAD_OF_TELE_SALES` to assign and classify before they become normal leads.
- **Follow-ups** — `FollowUp` records with due-date tracking and an automated check
  (`src/lib/notification-events.ts`, `/api/follow-ups/check-due`) that fires reminders.
- **Real meeting scheduling** — a "Create Meeting" action for Sales that creates an actual Google
  Meet link via the Google Calendar API (`src/lib/googleCalendar.ts`, using a free Gmail account,
  not paid Workspace) or a Microsoft Teams link (`src/lib/microsoftTeams.ts`), opened with "open
  access" (no host-approval "knock" screen) when the calendar scope allows it.
- **AI-assisted meeting intelligence** — Fireflies.ai (`src/lib/fireflies.ts`) is invited into the
  live meeting to record and transcribe; its webhook delivery (`/api/webhooks/meeting`) is verified
  with Fireflies' own HMAC signature (`FIREFLIES_WEBHOOK_SECRET`) before anything is trusted, then
  Gemini (`src/lib/gemini.ts`) cleans up the transcript, translates the summary to Arabic, and
  generates follow-up recommendations attached to the `Meeting` record.
- **Team chat** — `ChatMessage`/`ChatGroup`/`ChatGroupMember` with group messaging, plus presence
  (`/api/users/online`, `/api/user/heartbeat`) and a live notification stream (`/api/notifications/stream`).
- **Marketing performance tracking** — `MarketingCycle`/`MarketingPayment` records and a dashboard
  (`src/lib/marketing-performance.ts`, `admin/marketing`) for renewal/payment cycles, decoupled
  from the core lead/client record the same way a renewal event stream would be.
  and export (`src/lib/xlsx-export.ts`).
- **Admin console** — user management with bulk invite/upload (`/api/users/bulk-upload`,
  `accept-invite/[token]`), full activity log, lead data browser/export, and system self-checks
  (`src/lib/system-checks.ts`, `SystemCheckState`) surfaced to `ADMIN`/`HEAD_OF_SALES`/
  `HEAD_OF_TELE_SALES`.
- **Scheduled checks** — a secret-guarded cron endpoint (`/api/cron/run-checks`, `CRON_SECRET`)
  meant to be hit by Hostinger's own hPanel Cron Jobs feature on a timer, running follow-up and
  stale-lead/meeting checks without anyone needing a dashboard open.

## Technology stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS 3 |
| Database / ORM | PostgreSQL via Prisma 5 |
| Auth | NextAuth 4 (credentials-based) |
| AI | Google Gemini (transcript cleanup, Arabic translation, follow-up recommendations) |
| Meeting recording/transcription | Fireflies.ai |
| Meeting links | Google Calendar API (Google Meet) and Microsoft Graph API (Teams) |
| Email | Resend (password-reset emails) |
| Error monitoring | Sentry |
| Spreadsheet import/export | ExcelJS, a custom streaming XLSX reader (large-file import), PapaParse (CSV) |
| Charts | Recharts |
| Hosting | Hostinger (Node.js app hosting) |

## Architecture

The app is a single Next.js deployment: the App Router serves both the UI (role-gated route
groups under `src/app/(dashboard)/`) and the API (`src/app/api/`) from the same process, talking
to one PostgreSQL database through Prisma. There is no separate backend service.

```mermaid
flowchart LR
    UI["Next.js App Router UI\n(dashboard)/{admin,sales,tele-sales,leads,account}"]
    API["Next.js API routes\napi/*"]
    DB[("PostgreSQL\nvia Prisma")]
    Cron["Hostinger hPanel\nCron Jobs"]
    Fireflies["Fireflies.ai"]
    GCal["Google Calendar API"]
    Teams["Microsoft Graph API"]
    Gemini["Gemini"]
    Sheets["Google Sheets\n(ads leads)"]
    Resend["Resend"]

    UI --> API
    API --> DB
    Cron -- "CRON_SECRET" --> API
    API -- invite bot / fetch transcript --> Fireflies
    Fireflies -- "webhook (HMAC-signed)" --> API
    API --> GCal
    API --> Teams
    API --> Gemini
    API -- sync --> Sheets
    API --> Resend
```

## Repository structure

```
.
├── prisma/
│   ├── schema.prisma        # Single source of truth for the data model
│   ├── migrations/          # Prisma migration history
│   ├── seed.ts               # Seed script (npm run db:seed)
│   └── seed-admin.ts          # First-admin seed (npm run db:seed-admin)
├── src/
│   ├── app/
│   │   ├── (dashboard)/      # Role-gated UI: admin, sales, tele-sales, leads, account
│   │   ├── api/               # All API routes (auth, leads, meetings, chat, webhooks, cron, ...)
│   │   ├── login/, forgot-password/, reset-password/, accept-invite/[token]/
│   │   └── unauthorized/
│   ├── components/            # Shared React components
│   ├── lib/                   # Business logic: permissions, lead scope/distribution, meeting
│   │                            integrations (Fireflies/Google Calendar/Teams/Gemini), xlsx
│   │                            import/export, notifications, marketing performance, etc.
│   ├── workers/                # Background worker code (e.g. xlsx streaming)
│   └── types/                  # Shared TypeScript types
├── scripts/                    # One-off/admin scripts (migrate.js, etc.)
├── public/                     # Static assets
├── .github/workflows/ci.yml    # Typecheck + lint + test + build on every push/PR to main
├── .env.example                 # Documented environment variables (placeholders only)
├── jest.config.js
├── next.config.mjs
└── package.json
```

## Prerequisites

- **Node.js 20+** (`engines.node` in `package.json`).
- **npm**.
- A **PostgreSQL** database (Supabase, Neon, RDS, or any managed/self-hosted Postgres).

## Environment variables

Copy `.env.example` to `.env` and fill in real values — **never commit real secrets**:

```bash
cp .env.example .env
```

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Pooled connection string the running app uses |
| `DIRECT_URL` | Non-pooled connection, required for `prisma migrate` (e.g. on Supabase) |
| `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | NextAuth session signing and canonical app URL |
| `FIREFLIES_API_KEY`, `FIREFLIES_WEBHOOK_SECRET` | Meeting recording/transcription + webhook signature verification |
| `GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN` | Google Calendar API — creates the real Google Meet link |
| `MS_TEAMS_TENANT_ID/CLIENT_ID/CLIENT_SECRET/ORGANIZER_ID` | Microsoft Teams meeting links |
| `GEMINI_API_KEY`, `GEMINI_MODEL` (optional) | AI transcript cleanup/translation/recommendations |
| `RESEND_API_KEY`, `EMAIL_FROM` | Password-reset emails |
| `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | Error monitoring (DSN is public by design; auth token is a real secret) |
| `CRON_SECRET` | Shared secret so Hostinger's Cron Jobs feature can call `/api/cron/run-checks` |

Full setup notes for each integration (including required OAuth scopes and known gotchas) are
documented inline in `.env.example` and at the top of the relevant `src/lib/*.ts` file.

## Local development

```bash
npm install
cp .env.example .env   # fill in your own values
npm run db:push        # or: npm run db:migrate
npm run db:seed-admin   # creates the first admin user
npm run dev
```

Other scripts:

```bash
npm run build      # production build
npm run start       # run the production build
npm run lint        # ESLint
npm run test         # Jest
npm run db:studio    # Prisma Studio (DB browser)
```

## Database setup

The schema lives entirely in `prisma/schema.prisma`, with history in `prisma/migrations/`. On a
new database:

```bash
npm run db:migrate     # applies all migrations
npm run db:seed-admin   # creates the first ADMIN user
```

> **Important:** merging a pull request only redeploys the application on Hostinger — it does
> **not** apply pending Prisma migrations. Run `npx prisma migrate deploy` against the production
> database as its own explicit step.

## Testing and CI

There is a Jest test suite (unit tests for permissions, lead scope, keyset pagination, login
rate-limiting, marketing performance math, tele-sales upload parsing, xlsx export, notification
events — roughly 70 test cases across the `src/lib/*.test.ts` files). `.github/workflows/ci.yml`
runs on every push/PR to `main`: TypeScript typecheck, ESLint, `npm run test`, and a full
`next build` (the build step alone has caught real issues, such as a dependency pulled in
transitively by `exceljs` that broke production but not the typecheck/lint/test steps).

```bash
npm run lint
npm run test
npm run build
```

## Deployment

Production is deployed to **Hostinger** (Node.js app hosting), domain `salescrm.kesraa.com`.
Hostinger's Node.js hosting currently deploys from an uploaded source archive rather than a
connected git repository, so deploys are a manual build-and-upload step, not automatic on push.
Hostinger's Business Web Hosting plan does **not** support persistent background processes
(so a Puppeteer/headless-Chrome style feature would need a separate VPS), but it does support
**Cron Jobs** (hPanel → Advanced), which is how the scheduled follow-up/stale-lead checks run
(`CRON_SECRET` protects `/api/cron/run-checks`).

## Security and privacy notes

- `.env` and any file with real secrets must never be committed; `.env.example` documents variable
  names only, with placeholder values.
- The Fireflies webhook (`/api/webhooks/meeting`) verifies Fireflies' own HMAC signature
  (`FIREFLIES_WEBHOOK_SECRET`) before trusting any payload — the older shared-secret scheme
  (`AI_WEBHOOK_SECRET`) is deprecated and safe to remove once the new integration is confirmed.
- `SENTRY_AUTH_TOKEN` is a real secret (build-time source-map upload); `NEXT_PUBLIC_SENTRY_DSN` is
  not — it is an event-submission address bundled into the browser JS by design.
- `CRON_SECRET` is the only thing standing between `/api/cron/run-checks` and an unauthenticated
  caller — treat it like a password.

## Contributing

This is an internal project. If you have access to contribute:

1. Create a branch and open a pull request against `main`.
2. `npm run lint` and `npm run test` must pass before merge; CI enforces this automatically.
3. If your change adds a new Prisma migration, call out the exact migration command needed in the
   PR description — merging only redeploys the app, it never applies migrations.
4. Never commit real secrets, even temporarily, even in a work-in-progress commit.

## License

Proprietary and confidential — internal to Kesra. No license file is present at this time; treat
this codebase as all-rights-reserved unless an explicit license is added.
