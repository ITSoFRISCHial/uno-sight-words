# Status

Update this file with every deploy.

| Phase | State |
|---|---|
| 1. Worker, Durable Objects, engine, tests | done, live since 2026-12-23 |
| 2. New UI with 2D table, deploy to uno.jeremyfrisch.org | done, live; iPhone drag-trail fix awaiting owner check |
| 3. 3D table, first world (Treehouse) | done, live; speed on real phones not measured |
| 4. Sound, haptics, celebrations | built; not yet listened to on a device |
| 5. More worlds | space and castle live; underwater stopped at the owner's request, unfinished on branch `wip/underwater-world`. Start no new worlds unless asked |
| 6. Multi-client, reconnect, idle-start and device testing | in progress |

## File ownership while agents work in parallel
- `worker/`, `shared/engine.ts`, `test/`: server agent
- `src/App.tsx`, `src/main.tsx`, `src/net/`, `src/ui/`, `src/styles*`, `index.html`, `public/`: UI agent
- `src/three/`: 3D agent
- `shared/types.ts`, `src/cards/`, `src/ui/tableContract.ts`, config, docs: coordinator

## Next steps (coordinator)
1. UI agent: done and deployed. QA agent is testing it.
2. 3D agent: done and deployed.
3. QA agent: phones, tablets, 2-4 clients, reconnect, start after a long idle period. Results go in `docs/TESTING.md` (not written yet).
4. Space and castle are deployed. No other worlds for now.
4a. `fix/mobile-join-keyboard` (another session, checkout ~/Code/uno-join-fix) is waiting for the owner's approval; do not merge it before that.
5. Leave the dev server running at http://localhost:4310 for the owner. Don't touch `master` or the old hosting.

Keep the coordinator's context small: delegate reading, building and testing, and ask for short reports.
