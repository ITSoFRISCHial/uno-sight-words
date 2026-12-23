# UNO Sight Words: agent guide

Start here, then read `app/docs/STATUS.md` (what is done, what is next).

- `app/` is the current game: Vite + React + Three.js client and a Cloudflare Worker with Durable Objects. All new work goes here.
- `packages/` is the original Railway/Render game. Keep it unchanged; it is the reference for rules and stays deployed until the owner retires it.
- **Never push or merge to `master`** until the owner retires the old hosting: Railway may auto-deploy from it (its login had expired, so this could not be checked). The production branch for Cloudflare is `cloudflare`.
- Production: https://uno.jeremyfrisch.org (Worker `uno-sight-words`).

Commands, run in `app/`: `npm run dev` (http://localhost:4310, includes the Worker), `npm test`, `npm run build`, `npm run deploy`.

Docs: `app/docs/ARCHITECTURE.md`, `app/docs/DEPLOYMENT.md`, `app/docs/TESTING.md`, `app/docs/STATUS.md`.
