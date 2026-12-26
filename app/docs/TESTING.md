# Testing

## Automated

`npm test` (59 engine and Worker tests), `npx tsc --noEmit`, `npx vite build`: all passed on 2026-12-26.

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

## Friend joins a practice game, 2026-12-23

agent-browser (Chromium, headless) against the dev server: Home shows "Join" for a practice game; a friend joining by code moves both to the lobby, also with the colour chooser open; both ready deals 7 each; a third person watches; reload keeps practice; notice checked at 390x844, 320x568, 844x390. Not tried on a real device.

## Emoji showers, 2026-12-26

Playwright (Chromium with GPU and WebKit, headless) against the dev server on 4312. Not tried on a real device; the sound was not listened to.

- Two real players, 3D and 2D, 1280x800 and 390x844 (Chromium): fresh device starts on ❤️; tap showers on both screens; 💩 picked, survives a reload, showers on both; Escape and outside tap close the picker; dragging over a player does nothing; a card dragged and released over a player is played; 14 fast taps send 8.
- Three real players with 3D, 2D and "Less movement" mixed (Chromium, WebKit).
- Mock with 2, 4 and 8 players at eight sizes from 320x568 to 1280x800: tap targets at least 44px, off the deck and hand, nothing overlapping in the top bar.

## 3D small-screen and touch pass, 2026-12-23

Playwright 1.66 with an iPhone profile, against the dev server on 4312 (Vite allows one per project). "Scripted" means the real UI with a scripted server view.

| What | Engine | Result |
|---|---|---|
| Treehouse at 320x568, 390x844, 667x375, 844x390, 820x1180, 1440x900 with 2, 4, 8 players and hands of 7 and 15 (scripted): screenshots and a check for overlapping boxes | Chromium; phone sizes with 4 and 8 players also WebKit | pass on phones; tablet notes below |
| Castle and space at 390x844 with 2, 4, 8 players; 844x390 with 8 | Chromium | pass |
| Notch insets (844x390, 932x430, 390x844), Safari-like heights (390x664, 844x340, 667x331) | Chromium | pass |
| Old and new layout maths where fans still show above the pile, 350 cases | Node | identical |
| Tap playable, unplayable, low on a card, and the deck (scripted, 390x844 and 844x390) | Chromium, WebKit (trusted touch) | pass |
| Drag to pile, flick, weak release, flick down, unplayable drag, second finger, pointercancel, 900 ms freeze mid-drag | Chromium (CDP touch), WebKit (**synthetic pointer events only**) | pass |
| Swipe, pinch and double tap do not scroll or zoom | Chromium (CDP); WebKit: only `touch-action: none` checked | pass |
| Real Worker games by touching the canvas: 8 players 844x390, 3 at 320x568 (taps and drags); 4 at 390x844 castle, 2 at 667x375 space (WebKit, taps) | Chromium, WebKit | pass; three finished, the 667x375 game was stopped after 80 s |

Fixed: in landscape the 3D dock is now part of the top bar, so whole cards show; players without room for a fan are plates with a count; a frame gap over 0.7 s no longer drops a held card.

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
- Real devices: sound, haptics, speed, screen lock and app switching, Wi-Fi to mobile data.
- Cold start after a long idle period against production.
- WebKit trusted multi-step touch: drag, flick, second finger, cancel, pinch (Playwright only offers taps). Check on an iPhone.
- 3D with 8 players on tablets (768 to 1180 wide): a fan slightly overlaps a neighbour's plate, as before.
- 3D in landscape: event messages cover the colour and turn in the top bar for 1 to 2 seconds, and the room code is not shown.
- If a phone loses its network without closing the connection, others may see that player as here until their turn times out.

## Production start after inactivity (2026-12-23)
`node scripts/idle.mjs 25`: a mid-game room on uno.jeremyfrisch.org with nobody connected.

```
after 25 min idle: page 200 in 318 ms
rejoined room NVBG in 186 ms; same hand: true; game still playing; same turn: true; seconds on the clock: 30
second player same hand: true

[exited with code 0]
```
