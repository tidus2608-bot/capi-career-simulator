# Capi Career Path Simulator

A React + Vite career-discovery game for Vietnamese students. Three-phase flow (self-perception scan → mission simulation → reflection) produces a 12-section certificate identifying the player's primary and secondary career roles.

- **Frontend**: React 19 + Vite 8, vanilla JS/JSX with TypeScript supported via `allowJs`. Mascot, particles, radar charts, ambient WebAudio.
- **Auth + storage**: Supabase (Google OAuth, RLS-scoped `runs` table per user).
- **Admin API**: Cloudflare Pages Functions under `/api/*` read Supabase via service-role key (no D1).
  The admin dashboard is `admin.html` (served at `/admin.html`), a second Vite entry built from `src/admin/`.
- **Deploy**: Cloudflare Pages from `main` via GitHub Actions.

## Setup

```bash
bun install
cp .env.example .env
# Edit .env with your Supabase URL + anon key
```

Apply the database schema and RLS to your Supabase project (one-off). This must
include `supabase/migrations/0002_admins.sql` so Cloudflare Functions can check
database-backed admin membership, and `supabase/migrations/0004_admin_stats.sql`
(the `/api/results` and `/api/feedback` aggregates call these RPCs, so apply it
before deploying Functions that depend on it):

```bash
# Either: paste supabase/migrations/0001_runs.sql into the Supabase SQL editor
# Or:
supabase db push
```

### OAuth Setup

Admin and player authentication use Supabase Google OAuth. You must configure this in your Supabase project under **Authentication → Providers → Google**.

1. Enable the Google provider in Supabase.
2. Enter your Google Client ID and Client Secret.
3. Add the redirect URLs to your Supabase configuration.

In the Supabase dashboard, set the Site URL to your production domain, such as `https://capi-career-simulator.pages.dev`.

Add the following Redirect URLs for local development and preview deployments:

- `https://capi-career-simulator.pages.dev/**` (exact production host, preferred)
- `http://localhost:8788/**`
- `http://localhost:5173/**`
- `https://**.capi-career-simulator.pages.dev/**` (preview wildcard)

The same Supabase login flow creates player sessions. When an admin signs in on `/admin.html`, the admin page sends the Supabase access token to `POST /api/auth/session`. After validation, the server checks the email against `public.admins` and issues an admin session cookie. `ALLOWED_EMAIL` and `ALLOWED_DOMAIN` are bootstrap-only: they grant access only while `public.admins` is empty. After any admin row exists, database membership is authoritative and deleting a row invalidates existing admin cookies on the next request.

## Develop

```bash
bun run dev          # Vite dev server (frontend only)
bun run test:watch   # Vitest watch mode
```

For end-to-end including Cloudflare Functions (admin endpoints):

```bash
bun run build && bunx wrangler pages dev dist
```

## Verify

A single command runs everything CI runs:

```bash
bun run verify   # = lint + typecheck + test + build
```

Individual checks:

- `bun run lint` — ESLint with React, hooks, jsx-a11y plugins
- `bun run typecheck` — TypeScript over `src/` and `functions/`
- `bun run test` — Vitest (jsdom for components, node for Functions)
- `bun run format` — Prettier write
- `bun run format:check` — Prettier check (no write)

## Project layout

```
src/
  App.jsx              # Top-level layout, route guards, restart flow
  main.tsx             # Entry point
  data.js              # UI data: roles, themes, missions index, helpers
  audio.js             # CapiAudio (WebAudio engine)
  types.ts             # Domain types (Role, ScoringResult, etc.)
  contexts/
    WizardContext.jsx  # Game state (persisted to localStorage), auth session, run save flow
  lib/
    supabase.js        # Browser Supabase client (anon key)
    format.js          # Date/number formatting helpers
    i18n/              # i18next setup + vi/en locale files
    scoring.js         # Pure scoring engine (3-phase model)
    scoring.test.js    # Profile-classification tests
  components/
    Capi.jsx           # Mascot avatar component
    Button.jsx         # Accessible button primitive
    Modal.jsx          # Accessible modal dialog primitive
    SummaryRadar.jsx   # Pentagon radar chart component
    HeaderControls.jsx # Responsive navbar & mobile menu drawer
    LanguageSwitch.jsx # Canonical language switcher
    ErrorBoundary.jsx  # Async-failure fallback
    scenes/            # Modular scene views (Intro, Play, Report, History, Credits...)
    history/           # History page parts (card, answers modal, login prompt, helpers)
    report/            # Report breakdown & certificate sub-components
  data/
    assessment_matrix.json # Source of truth for question/mission/role data
  admin/               # Admin dashboard (entry: admin.html)
    main.js            # Entry: wires Supabase into the dashboard
    session.js         # Google sign-in -> /api/auth/session cookie bridge
    dashboard.js       # Runs, feedback and admin-account views
    admin.css          # Admin styles

functions/             # Cloudflare Pages Functions (admin only)
  _auth.ts             # HMAC-signed session cookies + admin allowlist
  _admins.ts           # Service-role admin membership helper
  _supabase.ts         # Service-role REST helper
  _http.ts             # Shared JSON response + query-param helpers
  api/
    admins.ts          # GET/POST/DELETE /api/admins (admin management)
    results.ts         # GET /api/results  (admin: aggregates + paginated rows)
    export.ts          # GET /api/export   (admin: CSV dump)
    feedback.ts        # GET /api/feedback (admin: feedback aggregates + paginated rows)
    export-feedback.ts # GET /api/export-feedback (admin: feedback CSV dump)
    auth/
      session.ts       # POST /api/auth/session (validate token + set session cookie)
      status.ts        # GET /api/auth/status   (check session status)
      logout.ts        # POST /api/auth/logout  (clear cookie)

supabase/
  migrations/
    0001_runs.sql      # `runs` schema + RLS policies
    0002_admins.sql    # `admins` schema + RLS lock-down
    0003_feedback.sql  # `feedback_responses` schema + insert-only RLS
    0004_admin_stats.sql # service-role-only aggregate RPCs for admin stats
```

## Deploy

CI deploys `main` → `https://capi-career-simulator.pages.dev/`. The deploy
workflow runs `lint → typecheck → test → build → wrangler deploy`; failure at
any step blocks the deploy.

### Required secrets

**GitHub repository secrets** (Settings → Secrets and variables → Actions):

- `CLOUDFLARE_API_TOKEN` — Cloudflare API token with Pages:Edit
- `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID
- `VITE_SUPABASE_URL` — public Supabase URL (used at build time)
- `VITE_SUPABASE_ANON_KEY` — public anon JWT (used at build time)

**Cloudflare Pages → Settings → Environment Variables** (Production + Preview):

| Name                        | Type      | Used by                    |
| --------------------------- | --------- | -------------------------- |
| `VITE_SUPABASE_URL`         | plaintext | frontend build             |
| `VITE_SUPABASE_ANON_KEY`    | plaintext | frontend build             |
| `SUPABASE_URL`              | plaintext | `/api/*`                   |
| `SUPABASE_ANON_KEY`         | plaintext | `/api/*`                   |
| `SUPABASE_SERVICE_ROLE_KEY` | encrypted | `/api/*`                   |
| `SESSION_SECRET`            | encrypted | `/api/auth`                |
| `ALLOWED_DOMAIN`            | plaintext | `/api/auth` bootstrap only |
| `ALLOWED_EMAIL`             | plaintext | `/api/auth` bootstrap only |

For local development, frontend variables starting with `VITE_` remain in `.env`.
Server-side environment variables for Cloudflare Functions (such as `SUPABASE_URL`,
`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
and the bootstrap allowlist variables `ALLOWED_EMAIL` or `ALLOWED_DOMAIN`) must be placed in a
`.dev.vars` file in the project root. This file is gitignored.

In production, these server variables belong in the Cloudflare Pages dashboard under
**Settings → Environment Variables**. You need to redeploy the project after changing
Pages variables for them to take effect.

### Branch protection

To require the verify job before merging, enable in **Settings → Branches → main**:

- Require status checks to pass: `verify`
- Require branches to be up to date

## Architecture notes

- **Frontend writes directly to Supabase** via the SDK with anon key. RLS policies in `supabase/migrations/0001_runs.sql` scope every row to `auth.uid()`.
- **Admin reads Supabase via Cloudflare Functions** using the service-role key. The service-role key is never shipped to the browser.
- **Admin authorization is database-backed** via `public.admins`. The `admins` table grants no direct anon/authenticated table access; all list/create/delete operations go through protected Cloudflare Functions.
- **No `/api/submit` D1 endpoint** — that path was retired in PR 2 of the overhaul. The old D1 binding was dropped from `wrangler.toml`.
- **Scoring** lives in `src/lib/scoring.js` — pure functions, fully unit-tested, easy to port to TypeScript. The single source of truth for all question/mission/role data is `src/data/assessment_matrix.json`.
