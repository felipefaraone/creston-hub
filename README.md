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

## Secrets

None in this repository, ever. `.env.example` lists the variable names; values live in the password manager, Cloudflare and GitHub settings. The secret scan fails the build if a key or database password appears. If one is ever committed, rotate it the same day and record it in the credentials register (document 14).

## Where things are

| Folder            | What it holds                                                              |
| ----------------- | -------------------------------------------------------------------------- |
| `src/styles/`     | Design tokens and base styles. This is the design system                   |
| `src/components/` | The app's own components. Each arrives with the first screen that needs it |
| `src/dev/`        | Disposable pages used during the build. Deleted before launch              |
| `e2e/`            | Browser tests (Playwright)                                                 |
| `scripts/`        | Repository checks, such as the secret scan                                 |
| `docs/`           | Backlog, release notes, and a frozen copy of the prototype tokens          |
