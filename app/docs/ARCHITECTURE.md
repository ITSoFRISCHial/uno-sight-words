# Architecture

```
Browser ── static files ──> Workers Static Assets (no Worker code runs)
   ├── /api/lobby/ws ─────> Lobby Durable Object (one)      list of open rooms
   └── /api/rooms/CODE/ws > Room Durable Object (one per room) rules, state, chat, turn timer
```

- `shared/types.ts` is the contract. Change it first, then both sides.
- **Server-authoritative.** The client sends intents (`play`, `draw`, `ready`). The room validates, saves to SQLite, then sends each player their own `RoomView` plus the `GameEvent`s that led to it. Opponents' cards are never sent, only counts.
- **State vs events.** `RoomView` is the truth. Events only drive animation and sound, so a dropped event or a reconnect never breaks the game.
- **Emoji showers.** Tapping an opponent sends `shower`. The room checks it against `SHOWER_EMOJIS`, limits it per sender (bucket in the socket attachment) and passes it to the other sockets. It is never stored or replayed and does not touch the game. The sender draws it at once; `src/ui/game/Showers.tsx` draws it above both tables, and the tap targets are buttons in `Seats.tsx`.
- **Gold border.** `goldBorder` belongs to the room, not the device: anyone, watchers included, sends `gold_border` and every socket gets a new view. Rooms stored without the field count as on. `paintCard.ts` draws it, and both renderers cache faces separately with and without it.
- **Hibernation.** Sockets use the WebSocket Hibernation API. Keep-alive uses `setWebSocketAutoResponse("ping","pong")`. No `setInterval` or `setTimeout` in a Durable Object; the turn timer is an alarm, and the browser counts down locally from `turnEndsAt`.
- **Nobody connected = nothing runs.** With no sockets, the turn timer pauses and only a cleanup alarm remains.
- **Identity.** Each browser has a secret token in localStorage. The room maps it to a public player id. Sending `join` again with the same token resumes the seat.
- **Rendering.** `src/ui/tableContract.ts` defines the props shared by the 3D and 2D tables. `src/cards/paintCard.ts` paints every card face for both and measures each word so it always fits.

## Rules (inherited from `packages/unapy/src/Services/GameService.ts`)

- 112 cards: two copies of 0-9, Skip, +2, Reverse in four colours, plus 4 Wild and 4 Wild +4.
- Ten random Dolch Kindergarten words replace 0-9. The mapping stays the same across rematches in a room.
- 7 cards each. The game starts when every player in the room is ready (a lone player may start, as practice). Joining after the start means watching, except that a new person joining a practice game ends it: both sit in the lobby and ready up for a new game.
- The discard pile starts empty, so the first player may play anything.
- A card is playable if it matches the active colour or the top card's word (action cards: type), or is wild.
- Several cards of the same type can be played together if the first is playable; the last one played ends up on top.
- Skip: each one skips one more player. Reverse: an odd number flips direction; an even number gives the same player another turn. With two players a single Reverse passes the turn to the other player.
- +2/+4 stack. During a combo, only these are playable: any +4; +2 on a +2; +2 on a +4 if it has the active colour. If the next player cannot continue the combo, they draw the whole amount and lose their turn.
- You may draw only when nothing is playable. Draw one card; if it cannot be played, the turn passes. Otherwise play it.
- 30 seconds per turn. On timeout the player becomes `afk` and the server plays for them (first playable card, drawing at most one if needed, random colour for wilds), about 1 second per turn until they send `back`.
- Leaving or disconnecting mid-game marks the player `offline`; their turns are auto-played after the normal timeout. Before the start, leaving removes them; if only one player is left, the game does not start by itself (they press "Practise by myself").
- First to empty their hand wins, and starts the next game. Ready resets; everyone readies up for a rematch.
- Cards below the top 10 of the discard pile are shuffled back into the draw pile.
