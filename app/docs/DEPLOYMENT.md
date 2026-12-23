# Deployment

| | |
|---|---|
| Production | https://uno.jeremyfrisch.org |
| Worker | `uno-sight-words` (custom domain declared in `wrangler.jsonc`) |
| Production branch | `cloudflare` (not `master`, see `AGENTS.md`) |
| Durable Objects | `Room` (one per room code), `Lobby` (one) |
| Live commit | https://uno.jeremyfrisch.org/deployment.json |

## Deploy
```sh
cd app
npm ci                     # first time
npm run -s ship            # push, deploy, wait for the new version, smoke test; prints one line
```
Commit first. `ship` refuses a dirty tree, a branch other than `cloudflare`, or one behind origin; `AGENTS.md`, "Shipping to production", says what to do then. The parts also run alone: `npm run deploy` (tests, builds and deploys the current commit from a clean checkout) and `node scripts/smoke.mjs`.

Needs Wrangler logged in (`npx wrangler whoami`) with Workers, routes and certificate access. There are no secrets or environment variables.

## Roll back
`npx wrangler rollback --name uno-sight-words`. Rooms keep their state. A rollback cannot cross a Durable Object migration (only `v1` exists so far).

## Notes
- `@cloudflare/vite-plugin` is pinned to 1.x: 2.x no longer reads `wrangler.jsonc`.
- For about a minute after the very first deploy, `/api` returned error 1104 and WebSockets returned 500. It then cleared without changes.
- Deploying restarts Durable Objects. Clients reconnect and resume from storage.
- Room creation is limited to 10 per minute per address (`CREATE_LIMIT`).

## Old hosting, still running
- `unowords.jeremyfrisch.org` points to Render (`uno-frontend-u3jr.onrender.com`).
- Railway: the CLI login had expired on 2026-12-23, so its project and auto-deploy settings were not checked.
- To retire them after the owner agrees: turn off both services, repoint or remove `unowords`, then merge `cloudflare` into `master`.
