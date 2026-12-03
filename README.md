# Creston Hub

Internal app for Creston College residents and staff. Installable web app (PWA): React, Vite, TypeScript and Tailwind on the front, Supabase (Sydney) behind it, hosted on Cloudflare.

The project documents (scope, decisions, architecture, credentials register) live in the Creston College App project, not in this repository. Start with documents 10 to 14.

## Run it locally

You need Node 24 (the version is pinned in `.nvmrc`).

```
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173.

## Check everything before pushing

```
npm run check
```

This runs, in order: typecheck, lint, the secret scan, unit tests, a production build and the browser tests. CI runs the same on every push. The first time, install the test browsers with `npx playwright install chromium webkit`.

To run the browser tests against staging instead of a local build:

```
BASE_URL=https://<staging address> npm run test:e2e
```

## Deploy

Cloudflare builds and deploys from GitHub on its own. Nothing is deployed by hand.

- `main` deploys to staging.
- Any other branch gets a preview address of its own.

Cloudflare settings (build command `npm run build`, deploy command `npx wrangler deploy`) live in the Cloudflare dashboard. The hosting configuration is `wrangler.jsonc`.

## Home screen install

Creston Hub is installed from the browser, not from an app store. On iPhone, push notifications only reach an app added to the home screen, so the install card is part of the product.

- `src/pwa/manifest.ts` is the web app manifest (name, colours, icons). The icons in `public/icons` are the prototype crest at its own size on a white square; replace them when Creston sends the crest in high quality (source kept in `docs/reference/crest-prototype-157x160.png`).
- `src/sw/sw.ts` is the service worker. It keeps the app shell on the phone so the app opens offline, and never caches anything from Supabase. Push is added to it in M5.
- `src/pwa/` holds the install card: steps on iPhone (shown before sign in in Safari), one Install button on Android, nothing on laptops or once opened from the home screen.

Browser tests block service workers except in `e2e/install.spec.ts`, which tests them in Chromium.

## Database

Supabase (Postgres) in Sydney. The schema lives in `supabase/migrations/`, one numbered SQL file per change. Applied migrations are never edited; a change is always a new file. The schema tests (pgTAP) live in `supabase/tests/database/`, one file per area, each test named as the behaviour it protects.

Every table has Row Level Security switched on. Access is granted table by table, each grant arriving with its policies and its tests (document 15). A table with no grant is closed to the browser.

### Who can read and write what

The access table lives in `supabase/access/matrix.json`: one row per table, one cell per account kind (resident, admin, housekeeping, cook, committee) for read, add, change and remove. Tests are generated from it, one per cell, so the table and the database cannot drift apart:

```
npm run gen:access
```

That writes:

- `supabase/tests/database/10_access_matrix.test.sql`, one test per cell
- `supabase/tests/database/1x_*_rules.test.sql`, from the templates in `supabase/access/rules/`, for rules that depend on the row (drafts, deadlines, inboxes, offboarding)
- `supabase/access/matrix.md`, the readable table for document 15

All three use the invented rows in `supabase/access/fixture.sql`. A unit test fails if any generated file is out of date. To change who can do what: change the policy in a new migration, change the matrix or the rule template, run `npm run gen:access`, and commit all of it together.

Run it locally (needs Docker and the Supabase CLI, version pinned in `.github/workflows/ci.yml`):

```
supabase db start
supabase test db
```

CI does the same on every push, on a throwaway database. Only when that and the other checks pass, and only for pushes to `m1-foundations` or `main`, CI applies new migrations to the staging project.

The staging address is built inside the workflow from these repository settings (GitHub, Settings, Secrets and variables, Actions). No connection string is ever written in the repository.

| Kind     | Name                  | Holds                                          |
| -------- | --------------------- | ---------------------------------------------- |
| Secret   | `STAGING_DB_PASSWORD` | Staging database password                      |
| Variable | `STAGING_DB_HOST`     | Session pooler host, from Supabase, Connect    |
| Variable | `STAGING_DB_PORT`     | `5432` (session pooler)                        |
| Variable | `STAGING_DB_USER`     | `postgres.` followed by the staging project id |
| Variable | `STAGING_DB_NAME`     | `postgres`                                     |

The session pooler is used because GitHub's machines connect over IPv4 only.

## Secrets

None in this repository, ever. `.env.example` lists the variable names; values live in the password manager, Cloudflare and GitHub settings. The secret scan fails the build if a key or database password appears. If one is ever committed, rotate it the same day and record it in the credentials register (document 14).

## Where things are

| Folder            | What it holds                                                              |
| ----------------- | -------------------------------------------------------------------------- |
| `src/styles/`     | Design tokens and base styles. This is the design system                   |
| `src/components/` | The app's own components. Each arrives with the first screen that needs it |
| `src/shell/`      | The frame around every screen: side bar, tabs, account menu                |
| `src/screens/`    | One folder per account kind, one file per tab; `registry.ts` lists them    |
| `e2e/`            | Browser tests (Playwright)                                                 |
| `scripts/`        | Repository checks, such as the secret scan                                 |
| `supabase/`       | Database migrations, schema tests and the Supabase CLI configuration       |
| `docs/`           | Backlog, release notes, and a frozen copy of the prototype tokens          |
