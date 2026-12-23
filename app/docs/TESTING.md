# Testing

## Automated

`npm test` (53 engine and Worker tests), `npx tsc --noEmit`, `npx vite build`: all passed on 2026-12-23.

## Browser pass, 2026-12-23

Local dev server, scripted with Playwright 1.66 (Chromium and WebKit, headless, emulated phones and tablets). Not run on a real phone, in Safari itself, in the Orca browser, or against production.

| What | Engine | Result |
|---|---|---|
| Complete games in the 2D UI with 2, 3 and 4 clients, with rematch; after each move every client's turn, colour, counts, hand, highlights and top card compared. Skip, Reverse, +2/+4, wilds and UNO all occurred across the runs | Chromium (2, 3, 4), WebKit (3, 4) | pass |
| Complete 3D game, 3 and 4 clients at 390x844 (cards played through the keyboard/screen-reader buttons, not by touching the canvas) | Chromium, GPU | pass |
| No WebGL: falls back to the flat table and hides the 3D choice | Chromium, WebKit | pass |
| Reload mid-game; dropped socket; browser offline then online | Chromium, WebKit | pass |
| Leave mid-game, turn auto-played, return to the same seat; "I'm here!" | Chromium, WebKit | pass |
| Watching a game, seat and cards in the next one; 8 players, 9th waits, "Take a seat" | Chromium, WebKit | pass |
| Invite button: share sheet, clipboard, link as text; secret game not listed | Chromium, WebKit | pass (share sheet and clipboard stubbed) |
| 2D drag, flick, weak release, pointercancel, unplayable card; one copy of a held card, none left after | Chromium (CDP touch), WebKit (mouse only) | pass |
| Hands of 12 and 15 cards fit at 320x568; 24 scrolls with arrows (hand injected into the client) | Chromium, WebKit | pass |
| Screenshots at 320x568, 390x844, 844x390, 820x1180, 1180x820; three 3D worlds | Chromium, WebKit | reviewed |

## Fixed in this pass

- A player who was ready got a solo game when the only other player left. It now waits (test added).
- Event messages covered the pile; they now sit over the top bar.
- Room code unreadable over bright 3D skies.
- 3D name plates did not line up with the card fans.
- 2D seats overlapped the pile (3-4 players) and the hand (8 players, small phones).
- Watchers could not take a seat that came free; "table is full" was shown twice over the seats.
- "Reconnecting" took about 30 seconds to appear after the device went offline.
- Long hands scrolled with no sign of it.
- Quick chat buttons under 48px at 320px; confetti over "Go home".

## Not tested or still open

- **Owner: on a real iPhone, confirm that dragging a card leaves no ghost trails.**
- Touch drag, flick and cancel on the 3D canvas.
- Real devices: sound, haptics, speed, screen lock and app switching, Wi-Fi to mobile data.
- Cold start after a long idle period against production.
- WebKit touch drag (only mouse drag was possible).
- 3D with 8 players on a phone: fans and name plates crowd and overlap. At 320px the side fans sit partly behind the draw pile.
- 3D on short landscape screens: the bottom of each hand card is behind the dock (the centre word stays visible).
- If a phone loses its network without closing the connection, others may see that player as here until their turn times out.
