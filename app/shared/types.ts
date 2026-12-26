/** Shared contract between the Worker (authoritative) and the browser client. */

export type Color = "red" | "yellow" | "green" | "blue"
export type CardColor = Color | "black"
export type NumberType = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
/** Names are inherited from the original game: block = Skip, buy-2 = +2, buy-4 = Wild +4, change-color = Wild. */
export type CardType = NumberType | "block" | "reverse" | "buy-2" | "buy-4" | "change-color"

export type Card = {
	id: string
	type: CardType
	color: CardColor
	/** Sight word; present on number cards only. */
	word?: string
	/** Colour picked when a black card was played; only set while on the discard pile. */
	chosenColor?: Color
}

/** A card in YOUR hand, annotated by the server. */
export type HandCard = Card & { playable: boolean }

export type PlayerStatus = "online" | "offline" | "afk"
export type RoomStatus = "waiting" | "playing" | "ended"
export type Direction = 1 | -1

export type PublicPlayer = {
	id: string
	name: string
	avatar: string
	ready: boolean
	status: PlayerStatus
	cardCount: number
}

/** Personalised snapshot. Other players' cards are never sent, only counts. */
export type RoomView = {
	code: string
	title: string
	isPublic: boolean
	status: RoomStatus
	/** Increases by one with every state change. */
	version: number
	/** Your public player id, or null if you are watching. */
	you: string | null
	players: PublicPlayer[]
	maxPlayers: number
	hand: HandCard[]
	/** You may draw now (it is your turn and nothing in your hand is playable). */
	canDraw: boolean
	currentPlayerId: string | null
	direction: Direction
	/** Most recent first, at most 10. Empty before the first play of a game. */
	discard: Card[]
	drawCount: number
	/** Colour in force; null before the first play. */
	activeColor: Color | null
	/** Cards accumulated by a running +2/+4 combo; 0 when none. */
	pendingDraw: number
	/** Epoch ms (server clock) when the current turn is auto-played; null when no timer runs. */
	turnEndsAt: number | null
	turnSeconds: number
	/** Server clock when this view was produced; use to correct client clock skew. */
	serverNow: number
	winnerId: string | null
	/** The ten words in this room. */
	words: string[]
	/** Gold line around the middle of each card. One setting for the whole room. */
	goldBorder: boolean
}

/**
 * Ordered description of what happened, for animation and sound only.
 * State always comes from RoomView; dropping every event must still leave a correct UI.
 */
export type GameEvent =
	| { type: "player_joined"; playerId: string }
	| { type: "player_left"; playerId: string }
	| { type: "player_ready"; playerId: string; ready: boolean }
	| { type: "player_status"; playerId: string; status: PlayerStatus }
	| { type: "game_started"; handSize: number }
	| { type: "played"; playerId: string; cards: Card[]; auto: boolean; throw?: ThrowInfo }
	| { type: "color_chosen"; playerId: string; color: Color }
	/** `cards` is present only in the copy sent to the player who drew. */
	| { type: "drew"; playerId: string; count: number; cards?: Card[]; reason: "turn" | "penalty" }
	| { type: "skipped"; playerId: string }
	| { type: "reversed"; direction: Direction }
	| { type: "combo"; amount: number }
	| { type: "uno"; playerId: string }
	| { type: "reshuffled"; count: number }
	| { type: "won"; playerId: string }

/** Cosmetic hint so other players see a similar throw. Each number is clamped to -1..1 by the server. */
export type ThrowInfo = { vx: number; vy: number; spin: number }

export type ChatMessage = { id: string; playerId: string; name: string; text: string; at: number }

/** Somebody tapped a player at the table: emojis rain over that player. Never stored or replayed. */
export type Shower = { from: string; to: string; emoji: ShowerEmoji }

export type ErrorCode =
	| "room_not_found" | "room_full" | "bad_token" | "bad_message" | "not_your_turn"
	| "not_playable" | "cannot_draw" | "not_in_game" | "rate_limited"

/** Browser -> room. `join` must be first; re-sending it after a reconnect resumes the seat. */
export type ClientMessage =
	/** `token` is a secret stored in localStorage; it proves ownership of the seat. */
	| { t: "join"; token: string; name: string; avatar: string }
	| { t: "ready"; ready: boolean }
	| { t: "play"; cardIds: string[]; color?: Color; throw?: ThrowInfo }
	| { t: "draw" }
	/** Clears afk ("I'm here!"). */
	| { t: "back" }
	| { t: "chat"; text: string }
	/** `to` is the public id of another seated player. */
	| { t: "shower"; to: string; emoji: ShowerEmoji }
	/** Changes the look of the cards for everybody. Watchers may do it too. */
	| { t: "gold_border"; on: boolean }
	| { t: "leave" }

/** Room -> browser. The literal strings "ping"/"pong" are used for keep-alive without waking the object. */
export type ServerMessage =
	| { t: "state"; view: RoomView; events: GameEvent[] }
	/** Full history, sent once after join. */
	| { t: "chat_history"; messages: ChatMessage[] }
	| { t: "chat"; message: ChatMessage }
	/** Sent to everyone but the sender, who has already seen it. */
	| ({ t: "shower" } & Shower)
	| { t: "error"; code: ErrorCode; message: string }

/** Lobby */
export type RoomSummary = {
	code: string
	title: string
	status: RoomStatus
	players: { name: string; avatar: string }[]
	maxPlayers: number
	createdAt: number
}
export type LobbyMessage = { t: "rooms"; rooms: RoomSummary[] }

/*
 * HTTP
 *   POST /api/rooms            {name, isPublic} -> 201 {code}
 *   GET  /api/rooms/:code      -> 200 RoomSummary | 404
 *   GET  /api/rooms/:code/ws   -> WebSocket (ClientMessage / ServerMessage)
 *   GET  /api/lobby/ws         -> WebSocket (LobbyMessage; sent on connect and on each change)
 *   GET  /api/health           -> 200 {ok: true}
 */

export const COLORS: readonly Color[] = ["red", "yellow", "green", "blue"]
export const NUMBER_TYPES: readonly NumberType[] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]
export const HAND_SIZE = 7
export const MAX_PLAYERS = 8
export const TURN_SECONDS = 30
export const MAX_NAME_LENGTH = 14
export const MAX_CHAT_LENGTH = 200
/** 4 letters, no vowels or look-alikes, so codes are easy to read aloud and never spell words. */
export const CODE_ALPHABET = "BCDFGHJKMNPQRTVWXY"
export const CODE_LENGTH = 4
export const AVATARS = ["🦊", "🐼", "🦁", "🐸", "🐵", "🦄", "🐯", "🐙", "🐧", "🐰", "🐲", "🦉"] as const
/** The red heart needs its variation selector (U+FE0F), which is easy to lose when editing, so it is spelled out. */
const HEART = "\u2764\uFE0F"
/** What players can shower each other with. The first is the default. */
export const SHOWER_EMOJIS = [HEART, "🎉", "😂", "👏", "⭐", "🌈", "🎈", "🌸", "🦋", "🍕", "🍦", "💩"] as const
export type ShowerEmoji = (typeof SHOWER_EMOJIS)[number]
export const isShowerEmoji = (value: unknown): value is ShowerEmoji => (SHOWER_EMOJIS as readonly unknown[]).includes(value)
/** Per sender: this many at once, then this many per second. The room drops the rest. */
export const SHOWER_BURST = 8
export const SHOWER_PER_SECOND = 4

/** One person playing alone. Dealing drops absent players, so a real game always has two or more seats. */
export const isPractice = (room: { status: RoomStatus; players: readonly unknown[] }): boolean =>
	room.status === "playing" && room.players.length === 1

export const isWild = (card: Pick<Card, "type">): boolean =>
	card.type === "buy-4" || card.type === "change-color"
