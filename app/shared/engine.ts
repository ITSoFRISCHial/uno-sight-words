/**
 * Pure game rules. No I/O, no timers: randomness and the clock are injected.
 * Every operation returns a new state plus the events that led to it; invalid intents throw.
 * Rules follow packages/unapy/src/Services/GameService.ts (see docs/ARCHITECTURE.md).
 */
import {
	COLORS, HAND_SIZE, MAX_PLAYERS, NUMBER_TYPES, TURN_SECONDS, isPractice, isWild,
	type Card, type CardType, type Color, type Direction, type ErrorCode, type GameEvent,
	type PlayerStatus, type RoomStatus, type RoomView, type ThrowInfo,
} from "./types.ts"
import { SIGHT_WORDS } from "./words.ts"

export const AFK_TURN_MS = 1000
export const TURN_MS = TURN_SECONDS * 1000
/** Cards kept on the discard pile; anything below is shuffled back into the draw pile. */
export const DISCARD_KEPT = 10

export type Rng = () => number
export type Ctx = { now: number; rng: Rng }

export type Player = {
	id: string
	name: string
	avatar: string
	ready: boolean
	status: PlayerStatus
	hand: Card[]
}

export type GameState = {
	code: string
	title: string
	isPublic: boolean
	status: RoomStatus
	version: number
	players: Player[]
	words: string[]
	/** Next card to be drawn is first. */
	drawPile: Card[]
	/** Top of the pile is first. */
	discard: Card[]
	/** Index into players of whose turn it is. */
	turn: number
	direction: Direction
	activeColor: Color | null
	/** Types in the running +2/+4 combo, in the order played. */
	combo: CardType[]
	turnEndsAt: number | null
	/** Winner of the last game; starts the next one. */
	winnerId: string | null
	/** Missing in rooms stored before this setting existed, which means on. */
	goldBorder?: boolean
}

export type Result = { state: GameState; events: GameEvent[] }

export class GameError extends Error {
	code: ErrorCode
	constructor(code: ErrorCode, message: string) {
		super(message)
		this.code = code
	}
}

export const shuffle = <T>(items: T[], rng: Rng): T[] => {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1))
		;[items[i], items[j]] = [items[j]!, items[i]!]
	}
	return items
}

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789"
export const randomId = (rng: Rng, length = 8): string =>
	Array.from({ length }, () => ID_CHARS[Math.floor(rng() * ID_CHARS.length)]).join("")

/** 112 shuffled cards: two copies of 0-9, Skip, +2, Reverse in four colours, plus 4 Wild and 4 Wild +4. */
export const buildDeck = (words: string[], rng: Rng): Card[] => {
	const faces: Omit<Card, "id">[] = []
	for (let copy = 0; copy < 2; copy++) {
		for (const color of COLORS) {
			NUMBER_TYPES.forEach((type, i) => faces.push({ type, color, word: words[i]! }))
			for (const type of ["block", "buy-2", "reverse"] as const) faces.push({ type, color })
		}
		for (let i = 0; i < 2; i++) {
			faces.push({ type: "buy-4", color: "black" }, { type: "change-color", color: "black" })
		}
	}
	const ids = new Set<string>()
	while (ids.size < faces.length) ids.add(randomId(rng))
	const list = [...ids]
	return shuffle(faces.map((face, i) => ({ id: list[i]!, ...face })), rng)
}

export const create = (
	options: { code: string; title: string; isPublic: boolean },
	ctx: Ctx,
): GameState => ({
	...options,
	status: "waiting",
	version: 1,
	players: [],
	words: shuffle([...SIGHT_WORDS] as string[], ctx.rng).slice(0, 10),
	drawPile: [],
	discard: [],
	turn: 0,
	direction: 1,
	activeColor: null,
	combo: [],
	turnEndsAt: null,
	winnerId: null,
})

/* ---------- queries ---------- */

const canContinueCombo = (state: GameState, card: Card): boolean => {
	const first = state.combo[0]
	return (
		card.type === "buy-4" ||
		(card.type === "buy-2" && first === "buy-2") ||
		(card.type === "buy-2" && first === "buy-4" && card.color === state.activeColor)
	)
}

/** Whether a card could legally lead a play right now (ignoring whose turn it is). */
export const isPlayable = (state: GameState, card: Card): boolean => {
	if (state.combo.length) return canContinueCombo(state, card)
	const top = state.discard[0]
	if (!top) return true
	if (isWild(card)) return true
	if (card.color === top.color || card.color === state.activeColor) return true
	if (card.word && top.word) return card.word === top.word
	return !card.word && !top.word && card.type === top.type
}

export const currentPlayer = (state: GameState): Player | null =>
	state.status === "playing" ? (state.players[state.turn] ?? null) : null

export const pendingDraw = (state: GameState): number =>
	state.combo.reduce((sum, type) => sum + (type === "buy-2" ? 2 : type === "buy-4" ? 4 : 0), 0)

const drawable = (state: GameState) => state.drawPile.length + Math.max(0, state.discard.length - 1)

export const viewFor = (state: GameState, playerId: string | null, now: number): RoomView => {
	const me = state.players.find(p => p.id === playerId) ?? null
	const current = currentPlayer(state)
	const myTurn = !!me && current?.id === me.id
	const hand = (me?.hand ?? []).map(card => ({ ...card, playable: myTurn && isPlayable(state, card) }))
	return {
		code: state.code,
		title: state.title,
		isPublic: state.isPublic,
		status: state.status,
		version: state.version,
		you: me?.id ?? null,
		players: state.players.map(p => ({
			id: p.id,
			name: p.name,
			avatar: p.avatar,
			ready: p.ready,
			status: p.status,
			cardCount: p.hand.length,
		})),
		maxPlayers: MAX_PLAYERS,
		hand,
		canDraw: myTurn && !hand.some(c => c.playable),
		currentPlayerId: current?.id ?? null,
		direction: state.direction,
		discard: state.discard.slice(0, DISCARD_KEPT),
		drawCount: state.drawPile.length,
		activeColor: state.activeColor,
		pendingDraw: pendingDraw(state),
		turnEndsAt: state.turnEndsAt,
		turnSeconds: TURN_SECONDS,
		serverNow: now,
		winnerId: state.status === "ended" ? state.winnerId : null,
		words: state.words,
		goldBorder: state.goldBorder ?? true,
	}
}

/** Removes other players' drawn cards from a batch of events. */
export const eventsFor = (events: GameEvent[], playerId: string | null): GameEvent[] =>
	events.map(event => {
		if (event.type !== "drew" || event.playerId === playerId) return event
		const { cards: _hidden, ...rest } = event
		return rest
	})

/* ---------- internal mutations (operate on a private copy) ---------- */

type Draft = { state: GameState; events: GameEvent[]; ctx: Ctx }

const run = (state: GameState, ctx: Ctx, mutate: (draft: Draft) => void): Result => {
	const draft: Draft = { state: structuredClone(state), events: [], ctx }
	mutate(draft)
	draft.state.version = state.version + 1
	return { state: draft.state, events: draft.events }
}

/** Cosmetic, for the whole room; allowed at any time and by anyone, watchers included. */
export const setGoldBorder = (state: GameState, on: boolean, ctx: Ctx): Result =>
	run(state, ctx, draft => { draft.state.goldBorder = on })

const need = (state: GameState, playerId: string): Player => {
	const player = state.players.find(p => p.id === playerId)
	if (!player) throw new GameError("not_in_game", "You are not playing in this room.")
	return player
}

const needTurn = (state: GameState, playerId: string): Player => {
	const player = need(state, playerId)
	if (currentPlayer(state)?.id !== playerId) throw new GameError("not_your_turn", "It is not your turn.")
	return player
}

const mod = (i: number, n: number) => ((i % n) + n) % n

const setTurn = ({ state, ctx }: Draft, index: number) => {
	state.turn = mod(index, state.players.length)
	const afk = state.players[state.turn]!.status === "afk"
	state.turnEndsAt = ctx.now + (afk ? AFK_TURN_MS : TURN_MS)
}

const unchosen = ({ chosenColor: _chosen, ...card }: Card): Card => card

/** Takes up to `count` cards, reshuffling the discard under its top card when the pile runs out. */
const takeCards = ({ state, events, ctx }: Draft, count: number): Card[] => {
	const taken: Card[] = []
	while (taken.length < count) {
		if (!state.drawPile.length) {
			const under = state.discard.splice(1).map(unchosen)
			if (!under.length) break
			state.drawPile = shuffle(under, ctx.rng)
			events.push({ type: "reshuffled", count: under.length })
		}
		taken.push(state.drawPile.shift()!)
	}
	return taken
}

const giveCards = (draft: Draft, player: Player, count: number, reason: "turn" | "penalty") => {
	const cards = takeCards(draft, count)
	if (!cards.length) return
	player.hand.unshift(...cards)
	draft.events.push({ type: "drew", playerId: player.id, count: cards.length, cards, reason })
}

const changeStatus = (draft: Draft, player: Player, status: PlayerStatus) => {
	if (player.status === status) return
	const wasAfk = player.status === "afk"
	player.status = status
	draft.events.push({ type: "player_status", playerId: player.id, status })
	const { state, ctx } = draft
	// Someone who says "I'm here" during their own turn gets the full time again.
	if (wasAfk && status === "online" && state.turnEndsAt !== null && currentPlayer(state)?.id === player.id) {
		state.turnEndsAt = ctx.now + TURN_MS
	}
}

const deal = (draft: Draft) => {
	const { state, events, ctx } = draft
	const seated = state.players.filter(p => p.status !== "offline")
	for (const gone of state.players.filter(p => p.status === "offline")) {
		events.push({ type: "player_left", playerId: gone.id })
	}
	const starter = Math.max(0, seated.findIndex(p => p.id === state.winnerId))
	state.players = seated
	state.drawPile = buildDeck(state.words, ctx.rng)
	state.discard = []
	state.combo = []
	state.activeColor = null
	state.direction = 1
	state.status = "playing"
	for (const player of seated) {
		player.ready = false
		player.status = "online"
		player.hand = state.drawPile.splice(0, HAND_SIZE)
	}
	events.push({ type: "game_started", handSize: HAND_SIZE })
	setTurn(draft, starter)
}

/** The game starts once everyone who is connected is ready. */
const maybeStart = (draft: Draft) => {
	const { state } = draft
	if (state.status === "playing") return
	const present = state.players.filter(p => p.status !== "offline")
	if (present.length && present.every(p => p.ready)) deal(draft)
}

const playCards = (
	draft: Draft,
	player: Player,
	cardIds: string[],
	color: Color | undefined,
	auto: boolean,
	throwInfo?: ThrowInfo,
) => {
	const { state, events, ctx } = draft
	if (!cardIds.length || new Set(cardIds).size !== cardIds.length) {
		throw new GameError("not_playable", "Pick each card only once.")
	}
	const cards = cardIds.map(id => {
		const card = player.hand.find(c => c.id === id)
		if (!card) throw new GameError("not_playable", "That card is not in your hand.")
		return card
	})
	const type = cards[0]!.type
	if (cards.some(c => c.type !== type)) {
		throw new GameError("not_playable", "Cards played together must be the same.")
	}
	if (!isPlayable(state, cards[0]!)) throw new GameError("not_playable", "That card cannot be played now.")
	const wild = isWild(cards[0]!)
	if (wild && !(color && COLORS.includes(color))) throw new GameError("bad_message", "Pick a colour.")

	player.hand = player.hand.filter(c => !cardIds.includes(c.id))
	const played = wild ? cards.map(c => ({ ...c, chosenColor: color! })) : cards
	// The last card played ends up on top.
	state.discard.unshift(...[...played].reverse())
	const top = state.discard[0]!
	state.activeColor = wild ? color! : (top.color as Color)
	events.push({ type: "played", playerId: player.id, cards: played, auto, ...(throwInfo ? { throw: throwInfo } : {}) })
	if (wild) events.push({ type: "color_chosen", playerId: player.id, color: color! })

	if (state.discard.length > DISCARD_KEPT) {
		const under = state.discard.splice(DISCARD_KEPT).map(unchosen)
		state.drawPile.push(...shuffle(under, ctx.rng))
	}

	if (!player.hand.length) {
		state.status = "ended"
		state.winnerId = player.id
		state.combo = []
		state.drawPile = []
		state.turnEndsAt = null
		for (const p of state.players) {
			p.hand = []
			p.ready = false
			if (p.status === "afk") p.status = "online"
		}
		events.push({ type: "won", playerId: player.id })
		return
	}
	if (player.hand.length === 1) events.push({ type: "uno", playerId: player.id })

	const n = state.players.length
	let next = state.turn + state.direction
	if (type === "reverse") {
		if (cards.length % 2 === 0) next = state.turn
		else {
			state.direction = state.direction === 1 ? -1 : 1
			next = state.turn + state.direction
			events.push({ type: "reversed", direction: state.direction })
		}
	} else if (type === "block") {
		for (let i = 0; i < cards.length; i++) {
			events.push({ type: "skipped", playerId: state.players[mod(next, n)]!.id })
			next += state.direction
		}
	} else if (type === "buy-2" || type === "buy-4") {
		state.combo.push(...cards.map(c => c.type))
		const amount = pendingDraw(state)
		events.push({ type: "combo", amount })
		const target = state.players[mod(next, n)]!
		if (!target.hand.some(c => canContinueCombo(state, c))) {
			giveCards(draft, target, amount, "penalty")
			state.combo = []
			next += state.direction
		}
	}
	setTurn(draft, next)
}

const pass = (draft: Draft, player: Player) => {
	draft.events.push({ type: "skipped", playerId: player.id })
	draft.state.combo = []
	setTurn(draft, draft.state.turn + draft.state.direction)
}

/* ---------- operations ---------- */

/** Clears the table and goes back to waiting for everyone to be ready. */
const stopPractice = (state: GameState) => {
	state.status = "waiting"
	state.drawPile = []
	state.discard = []
	state.combo = []
	state.activeColor = null
	state.turn = 0
	state.direction = 1
	state.turnEndsAt = null
	for (const p of state.players) {
		p.hand = []
		p.ready = false
		if (p.status === "afk") p.status = "online"
	}
}

/** A friend arriving ends a practice game, so everyone can start a new one together. */
export const addPlayer = (
	state: GameState,
	who: { id: string; name: string; avatar: string },
	ctx: Ctx,
): Result =>
	run(state, ctx, ({ state, events }) => {
		if (state.players.some(p => p.id === who.id)) return
		if (isPractice(state)) stopPractice(state)
		if (state.status === "playing") throw new GameError("not_in_game", "The game has already started.")
		if (state.players.length >= MAX_PLAYERS) {
			// A seat held by someone who is gone makes way for someone who is here.
			const gone = state.players.findIndex(p => p.status === "offline")
			if (gone < 0) throw new GameError("room_full", "This room is full.")
			events.push({ type: "player_left", playerId: state.players[gone]!.id })
			state.players.splice(gone, 1)
		}
		state.players.push({ ...who, ready: false, status: "online", hand: [] })
		events.push({ type: "player_joined", playerId: who.id })
	})

/** Before or between games the seat is removed; during a game it is only marked offline. */
export const removePlayer = (state: GameState, playerId: string, ctx: Ctx): Result =>
	run(state, ctx, draft => {
		const player = need(draft.state, playerId)
		if (draft.state.status === "playing") return changeStatus(draft, player, "offline")
		draft.state.players = draft.state.players.filter(p => p.id !== playerId)
		draft.events.push({ type: "player_left", playerId })
		// Somebody else leaving never starts a solo game: a player left alone asks for that themselves.
		const present = draft.state.players.filter(p => p.status !== "offline")
		if (present.length > 1) return maybeStart(draft)
		for (const p of present.filter(p => p.ready)) {
			p.ready = false
			draft.events.push({ type: "player_ready", playerId: p.id, ready: false })
		}
	})

export const setReady = (state: GameState, playerId: string, ready: boolean, ctx: Ctx): Result =>
	run(state, ctx, draft => {
		const player = need(draft.state, playerId)
		if (draft.state.status === "playing") throw new GameError("not_in_game", "The game has already started.")
		player.ready = ready
		draft.events.push({ type: "player_ready", playerId, ready })
		maybeStart(draft)
	})

/** Deals now to everyone connected, whether or not they pressed ready. */
export const start = (state: GameState, ctx: Ctx): Result =>
	run(state, ctx, draft => {
		if (draft.state.status === "playing") throw new GameError("not_in_game", "The game has already started.")
		if (!draft.state.players.some(p => p.status !== "offline")) {
			throw new GameError("not_in_game", "Nobody is here to play.")
		}
		deal(draft)
	})

export const play = (
	state: GameState,
	playerId: string,
	move: { cardIds: string[]; color?: Color; throw?: ThrowInfo },
	ctx: Ctx,
): Result =>
	run(state, ctx, draft => {
		const player = needTurn(draft.state, playerId)
		playCards(draft, player, move.cardIds, move.color, false, move.throw)
		if (player.status === "afk" && draft.state.status === "playing") changeStatus(draft, player, "online")
	})

export const draw = (state: GameState, playerId: string, ctx: Ctx): Result =>
	run(state, ctx, draft => {
		const player = needTurn(draft.state, playerId)
		if (player.hand.some(c => isPlayable(draft.state, c))) {
			throw new GameError("cannot_draw", "You have a card you can play.")
		}
		if (player.status === "afk") changeStatus(draft, player, "online")
		if (!drawable(draft.state)) return pass(draft, player)
		giveCards(draft, player, 1, "turn")
		if (!player.hand.some(c => isPlayable(draft.state, c))) pass(draft, player)
	})

export const setStatus = (state: GameState, playerId: string, status: PlayerStatus, ctx: Ctx): Result =>
	run(state, ctx, draft => changeStatus(draft, need(draft.state, playerId), status))

/** Stops the turn timer (nobody is connected). */
export const pauseTimer = (state: GameState, ctx: Ctx): Result =>
	run(state, ctx, ({ state }) => {
		state.turnEndsAt = null
	})

/** Gives the current turn a full timer again. */
export const restartTurn = (state: GameState, ctx: Ctx): Result =>
	run(state, ctx, ({ state, ctx }) => {
		if (state.status === "playing") state.turnEndsAt = ctx.now + TURN_MS
	})

/**
 * The timeout step: play the whole turn for the current player (first playable card,
 * drawing at most one card if needed.
 */
export const autoPlay = (state: GameState, ctx: Ctx): Result =>
	run(state, ctx, draft => {
		const player = currentPlayer(draft.state)
		if (!player) return
		if (player.status === "online") changeStatus(draft, player, "afk")
		let card = player.hand.find(c => isPlayable(draft.state, c))
		if (!card && drawable(draft.state)) {
			giveCards(draft, player, 1, "turn")
			card = player.hand.find(c => isPlayable(draft.state, c))
		}
		if (!card) return pass(draft, player)
		const color = isWild(card) ? COLORS[Math.floor(draft.ctx.rng() * COLORS.length)]! : undefined
		return playCards(draft, player, [card.id], color, true)
	})
