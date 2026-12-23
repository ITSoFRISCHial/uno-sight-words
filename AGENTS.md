# UNO Sight Words: agent guide

Start here, then read `app/docs/STATUS.md` (what is done, what is next).

- `app/` is the current game: Vite + React + Three.js client and a Cloudflare Worker with Durable Objects. All new work goes here.
- `packages/` is the original Railway/Render game. Keep it unchanged; it is the reference for rules and stays deployed until the owner retires it.
- **Never push or merge to `master`** until the owner retires the old hosting: Railway may auto-deploy from it (its login had expired, so this could not be checked). The production branch for Cloudflare is `cloudflare`.
- Production: https://uno.jeremyfrisch.org (Worker `uno-sight-words`).

Commands, run in `app/`: `npm run dev` (http://localhost:4310, includes the Worker), `npm test`, `npm run build`, `npm run deploy`.

## Shipping to production

Only when the owner asked to deploy. Commit the finished work on `cloudflare`, then run `cd app && npm run -s ship` (allow 10 minutes) and report the line it prints. It pushes, deploys, waits for the new version and runs the smoke test.

- `SHIP REFUSED`: fix what it names (commit your own finished files, switch to `cloudflare`, `git pull --ff-only`, or `npm ci`) and rerun. If the uncommitted files are not yours, stop and report them.
- `SHIP FAILED`, production `unchanged`: report the step and the log lines. Rerun once only if it was a network error.
- `SHIP FAILED`, production `CHANGED` or `UNKNOWN`: report it, with the rollback command it prints. Do not roll back unless the owner says so.
- A permission denial: stop and report it. Do not run the steps another way.

Docs: `app/docs/ARCHITECTURE.md`, `app/docs/DEPLOYMENT.md`, `app/docs/TESTING.md`, `app/docs/STATUS.md`.
