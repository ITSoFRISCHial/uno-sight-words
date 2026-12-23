# Status

Update this file with every deploy.

| Phase | State |
|---|---|
| 1. Worker, Durable Objects, engine, tests | done, live since 2026-12-23 |
| 2. New UI with 2D table, deploy to uno.jeremyfrisch.org | in progress |
| 3. 3D table, first world (Treehouse) | in progress |
| 4. Sound, haptics, celebrations | not started |
| 5. More worlds (space, underwater, castle) | not started |
| 6. Multi-client, reconnect, idle-start and device testing | not started |

## File ownership while agents work in parallel
- `worker/`, `shared/engine.ts`, `test/`: server agent
- `src/App.tsx`, `src/main.tsx`, `src/net/`, `src/ui/`, `src/styles*`, `index.html`, `public/`: UI agent
- `src/three/`: 3D agent
- `shared/types.ts`, `src/cards/`, `src/ui/tableContract.ts`, config, docs: coordinator

## Next steps (coordinator)
1. UI agent finishes: commit, `npm run deploy`, `node scripts/smoke.mjs`, then a separate QA agent plays it in the Orca browser.
2. 3D agent finishes: same again, with 3D on by default where supported.
3. QA agent: phones, tablets, 2-4 clients, reconnect, start after a long idle period. Results go in `docs/TESTING.md` (not written yet).
4. One agent per extra world: space, underwater, castle.
5. Leave the dev server running at http://localhost:4310 for the owner. Don't touch `master` or the old hosting.

Keep the coordinator's context small: delegate reading, building and testing, and ask for short reports.
