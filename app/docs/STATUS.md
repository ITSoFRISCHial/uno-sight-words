# Status

Update this file with every deploy.

**Live:** https://uno.jeremyfrisch.org. Everything on the `cloudflare` branch is deployed unless noted here.

| Part | State |
|---|---|
| Worker, Durable Objects, rules, tests | done |
| Home, lobby, HUD, 2D table | done |
| 3D table; Treehouse, Outer Space and Magic Castle | done |
| A friend joining ends a practice game; both ready up for a new one | done |
| Tap a player to shower them with an emoji; picker in the top bar | done |
| Gold border on cards; a setting shared by the whole room, on by default | done |
| Sound and haptics | built; nobody has listened on a device yet |
| Testing | see `TESTING.md`; real phones still to do |

## Waiting for the owner
1. On a real iPhone: ghost trails gone in 2D mode, 3D smooth, sounds play, join-code box rises above the keyboard.
2. A real multiplayer game.
3. When happy: retire the old hosting (steps in `DEPLOYMENT.md`). Do not touch `master` before that.

## Known issues
- Phone landscape: event messages briefly cover the colour and turn; the room code is not shown.
- 8 players on tablets: card fans slightly overlap neighbouring name plates.
- iOS Safari has no vibration support, so haptics work on Android only.
- `@cloudflare/vitest-pool-workers` was renamed to `@cloudflare/vitest-plugin`; move when convenient.
- `npm audit` reports issues in development tools only (via Wrangler/Miniflare), not in shipped code.

## Paused
- Underwater world: unfinished and never reviewed, on `wip/underwater-world`. Start no new worlds unless asked.

## Handy scripts (in `app/`)
- `node scripts/smoke.mjs [URL]`: full two-player game with a reconnect.
- `node scripts/idle.mjs [minutes] [URL]`: leaves a game empty, then times the return.
- `node scripts/partner.mjs URL CODE [delay ms]`: a scripted opponent for testing alone.
