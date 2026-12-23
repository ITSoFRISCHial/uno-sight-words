import { describe, expect, it } from "vitest"
import * as engine from "../shared/engine.ts"
import { SIGHT_WORDS } from "../shared/words.ts"
import { COLORS, isWild, type Card, type CardColor, type CardType, type Color } from "../shared/types.ts"

const NOW = 1_000_000
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const ctx = (seed = 1, now = NOW): engine.Ctx => ({ now, rng: seeded(seed) })

const room = (players: number, seed = 1) => {
	let state = engine.create({ code: "BCDF", title: "Ann", isPublic: true }, ctx(seed))
	for (let i = 0; i < players; i++) {
		state = engine.addPlayer(state, { id: `p${i}`, name: `P${i}`, avatar: "🦊" }, ctx()).state
	}
	return state
}
const ready = (state: engine.GameState, seed = 1) =>
	state.players.reduce((s, p) => (s.status === "playing" ? s : engine.setReady(s, p.id, true, ctx(seed)).state), state)

let nextId = 0
const card = (type: CardType, color: CardColor = "red", extra: Partial<Card> = {}): Card => ({
	id: `t${nextId++}`,
	type,
	color,
	...(/^\d$/.test(type) ? { word: `w${type}` } : {}),
	...extra,
})

/** A game in progress with exactly these hands and piles; player 0 to move. */
const table = (hands: Card[][], options: Partial<engine.GameState> & { top?: Card } = {}): engine.GameState => {
	const { top = card("5", "red"), ...rest } = options
	const state = ready(room(hands.length))
	state.players.forEach((p, i) => (p.hand = hands[i]!))
	return {
		...state,
		turn: 0,
		discard: [top],
		activeColor: top.chosenColor ?? (top.color as Color),
		drawPile: Array.from({ length: 30 }, () => card("0", "green")),
		...rest,
	}
}
const move = (state: engine.GameState, cards: Card[], color?: Color) =>
	engine.play(state, engine.currentPlayer(state)!.id, { cardIds: cards.map(c => c.id), color }, ctx())
const current = (state: engine.GameState) => engine.currentPlayer(state)?.id
const code = (fn: () => unknown) => {
	try {
		fn()
	} catch (error) {
		return (error as engine.GameError).code
	}
	return "no error"
}
const filler = () => [card("1", "blue"), card("2", "blue")]

describe("setup", () => {
	it("builds 112 cards with ten words replacing 0-9", () => {
		const state = room(1)
		expect(new Set(state.words).size).toBe(10)
		expect(state.words.every(w => (SIGHT_WORDS as readonly string[]).includes(w))).toBe(true)
		const deck = engine.buildDeck(state.words, seeded(3))
		expect(deck).toHaveLength(112)
		expect(new Set(deck.map(c => c.id)).size).toBe(112)
		const count = (type: CardType, color: CardColor) => deck.filter(c => c.type === type && c.color === color).length
		for (const color of COLORS) {
			for (const type of ["0", "9", "block", "buy-2", "reverse"] as const) expect(count(type, color)).toBe(2)
		}
		expect(count("buy-4", "black")).toBe(4)
		expect(count("change-color", "black")).toBe(4)
		expect(deck.filter(c => c.word)).toHaveLength(80)
		expect(deck.every(c => !c.word || c.word === state.words[Number(c.type)])).toBe(true)
	})

	it.each([1, 2, 3, 8])("deals 7 cards to %i player(s) once all are ready", n => {
		let state = room(n)
		for (let i = 0; i < n; i++) {
			expect(state.status).toBe("waiting")
			state = engine.setReady(state, `p${i}`, true, ctx()).state
		}
		expect(state.status).toBe("playing")
		expect(state.players.map(p => p.hand.length)).toEqual(Array(n).fill(7))
		expect(state.drawPile).toHaveLength(112 - 7 * n)
		expect(state.discard).toEqual([])
		expect(state.turnEndsAt).toBe(NOW + 30_000)
		const view = engine.viewFor(state, "p0", NOW)
		expect(view.hand.every(c => c.playable)).toBe(true)
		expect(view.activeColor).toBeNull()
	})

	it("limits the room to eight seats and does not seat anyone mid-game", () => {
		expect(code(() => engine.addPlayer(room(8), { id: "x", name: "X", avatar: "🦊" }, ctx()))).toBe("room_full")
		expect(code(() => engine.addPlayer(ready(room(2)), { id: "x", name: "X", avatar: "🦊" }, ctx()))).toBe("not_in_game")
	})

	it("ignores offline players when checking ready, and does not deal to them", () => {
		let state = room(3)
		state = engine.setStatus(state, "p2", "offline", ctx()).state
		state = engine.setReady(state, "p0", true, ctx()).state
		const result = engine.setReady(state, "p1", true, ctx())
		expect(result.state.players.map(p => p.id)).toEqual(["p0", "p1"])
		expect(result.events).toContainEqual({ type: "player_left", playerId: "p2" })
	})

	it("removes a leaver before the start, which can start the game for those left", () => {
		let state = engine.setReady(room(3), "p0", true, ctx()).state
		state = engine.setReady(state, "p1", true, ctx()).state
		state = engine.removePlayer(state, "p2", ctx()).state
		expect(state.status).toBe("playing")
		expect(state.players).toHaveLength(2)
	})

	it("does not start a solo game when the only other player leaves", () => {
		const state = engine.setReady(room(2), "p0", true, ctx()).state
		const result = engine.removePlayer(state, "p1", ctx())
		expect(result.state.status).toBe("waiting")
		expect(result.state.players).toMatchObject([{ id: "p0", ready: false }])
		expect(result.events).toContainEqual({ type: "player_ready", playerId: "p0", ready: false })
		// Practising alone is still one press away.
		expect(engine.setReady(result.state, "p0", true, ctx()).state.status).toBe("playing")
	})

	it("ends a practice game when a friend joins, then deals to both", () => {
		const practice = ready(room(1))
		expect(practice.status).toBe("playing")
		const { state } = engine.addPlayer(practice, { id: "p1", name: "P1", avatar: "🦊" }, ctx())
		expect(state).toMatchObject({ status: "waiting", drawPile: [], discard: [], turnEndsAt: null, activeColor: null })
		expect(state.players).toMatchObject([{ id: "p0", ready: false, hand: [] }, { id: "p1", ready: false, hand: [] }])
		const game = ready(state)
		expect(game.status).toBe("playing")
		expect(game.players.map(p => p.hand.length)).toEqual([7, 7])
	})

	it("never mutates the state passed in", () => {
		const state = room(2)
		const copy = structuredClone(state)
		engine.setReady(state, "p0", true, ctx())
		expect(state).toEqual(copy)
	})
})

describe("playability and validation", () => {
	const top = () => card("5", "red")
	it("matches colour, word, action type or wild", () => {
		const hand = [card("3", "red"), card("5", "blue"), card("3", "blue"), card("block", "blue"), card("buy-4", "black"), card("change-color", "black")]
		const state = table([hand, filler()], { top: top() })
		expect(engine.viewFor(state, "p0", NOW).hand.map(c => c.playable)).toEqual([true, true, false, false, true, true])
		const onSkip = table([[card("block", "blue"), card("reverse", "blue"), card("5", "blue")], filler()], { top: card("block", "red") })
		expect(engine.viewFor(onSkip, "p0", NOW).hand.map(c => c.playable)).toEqual([true, false, false])
	})

	it("follows the chosen colour of a wild", () => {
		const state = table([[card("3", "blue"), card("3", "red")], filler()], {
			top: card("change-color", "black", { chosenColor: "blue" }),
		})
		expect(engine.viewFor(state, "p0", NOW).hand.map(c => c.playable)).toEqual([true, false])
	})

	it("rejects wrong turn, foreign cards, duplicates, mixed types, unplayable and colourless wilds", () => {
		const [a, b, c, w] = [card("3", "red"), card("3", "blue"), card("4", "red"), card("change-color", "black")]
		const other = card("3", "red")
		const state = table([[a, b, c, w], [other]])
		expect(code(() => engine.play(state, "p1", { cardIds: [other.id] }, ctx()))).toBe("not_your_turn")
		expect(code(() => engine.play(state, "nobody", { cardIds: [a.id] }, ctx()))).toBe("not_in_game")
		expect(code(() => move(state, [other]))).toBe("not_playable")
		expect(code(() => move(state, [a, a]))).toBe("not_playable")
		expect(code(() => move(state, []))).toBe("not_playable")
		expect(code(() => move(state, [a, c]))).toBe("not_playable")
		expect(code(() => move(state, [b, a]))).toBe("not_playable") // the first card must be playable
		expect(code(() => move(state, [w]))).toBe("bad_message")
		expect(code(() => engine.draw(state, "p0", ctx()))).toBe("cannot_draw")
		expect(code(() => engine.draw(state, "p1", ctx()))).toBe("not_your_turn")
	})

	it("puts the last card of a multi-play on top", () => {
		const [a, b] = [card("3", "red"), card("3", "blue")]
		const state = move(table([[a, b, card("9")], filler()], { top: card("9", "red") }), [a, b]).state
		expect(state.discard.slice(0, 2).map(c => c.id)).toEqual([b.id, a.id])
		expect(state.activeColor).toBe("blue")
		expect(current(state)).toBe("p1")
	})

	it("records the chosen colour on a wild", () => {
		const w = card("change-color", "black")
		const result = move(table([[w, card("1")], filler()]), [w], "green")
		expect(result.state.activeColor).toBe("green")
		expect(result.state.discard[0]!.chosenColor).toBe("green")
		expect(result.events).toContainEqual({ type: "color_chosen", playerId: "p0", color: "green" })
	})
})

describe("action cards", () => {
	const three = (hand: Card[], extra: Partial<engine.GameState> = {}) => table([hand, filler(), filler()], extra)

	it.each([
		[1, "p2"],
		[2, "p0"],
		[3, "p1"],
	])("%i skip(s) among three players gives the turn to %s", (n, who) => {
		const skips = Array.from({ length: n }, () => card("block"))
		const result = move(three([...skips, card("1")]), skips)
		expect(current(result.state)).toBe(who)
		expect(result.events.filter(e => e.type === "skipped")).toHaveLength(n)
	})

	it("reverses with an odd count and repeats the turn with an even count", () => {
		const [a, b] = [card("reverse"), card("reverse")]
		const one = move(three([a, b, card("1")]), [a])
		expect(one.state.direction).toBe(-1)
		expect(current(one.state)).toBe("p2")
		const two = move(three([a, b, card("1")]), [a, b])
		expect(two.state.direction).toBe(1)
		expect(current(two.state)).toBe("p0")
		const [c, d, e] = [card("reverse"), card("reverse"), card("reverse")]
		expect(current(move(three([c, d, e, card("1")]), [c, d, e]).state)).toBe("p2")
	})

	it("passes the turn to the other player on a single reverse with two players", () => {
		const r = card("reverse")
		expect(current(move(table([[r, card("1")], filler()]), [r]).state)).toBe("p1")
	})

	it("skips in the current direction", () => {
		const s = card("block")
		const state = move(three([s, card("1")], { direction: -1 }), [s]).state
		expect(current(state)).toBe("p1")
	})

	it("makes a player who cannot continue draw the whole stack and lose the turn", () => {
		const [a, b] = [card("buy-2"), card("buy-2", "blue")]
		const result = move(three([a, b, card("1")]), [a, b])
		expect(result.state.players[1]!.hand).toHaveLength(2 + 4)
		expect(result.state.combo).toEqual([])
		expect(current(result.state)).toBe("p2")
		expect(result.events).toContainEqual({ type: "combo", amount: 4 })
		expect(result.events.find(e => e.type === "drew")).toMatchObject({ playerId: "p1", count: 4, reason: "penalty" })
	})

	it("stacks +2 on +2 and +4 on top, restricting what may be played", () => {
		const first = card("buy-2", "red")
		const [two, four, normal] = [card("buy-2", "blue"), card("buy-4", "black"), card("5", "red")]
		let state = move(table([[first, card("1")], [two, normal, card("2")], filler()]), [first]).state
		expect(current(state)).toBe("p1")
		expect(engine.viewFor(state, "p1", NOW)).toMatchObject({ pendingDraw: 2, canDraw: false })
		expect(engine.viewFor(state, "p1", NOW).hand.map(c => c.playable)).toEqual([true, false, false])
		state.players[2]!.hand = [four, card("2")]
		state = move(state, [two]).state
		expect(engine.pendingDraw(state)).toBe(4)
		expect(current(state)).toBe("p2")
		state = move(state, [four], "green").state
		// p0 cannot continue: draws 2 + 2 + 4 and is skipped.
		expect(state.players[0]!.hand).toHaveLength(1 + 8)
		expect(current(state)).toBe("p1")
		expect(engine.pendingDraw(state)).toBe(0)
	})

	it("allows +2 on a +4 only in the active colour; any +4 always", () => {
		const w = card("buy-4", "black")
		const [right, wrong, four] = [card("buy-2", "green"), card("buy-2", "red"), card("buy-4", "black")]
		const state = move(table([[w, card("1")], [right, wrong, four, card("9", "green")]]), [w], "green").state
		expect(engine.viewFor(state, "p1", NOW).hand.map(c => c.playable)).toEqual([true, false, true, false])
	})

	it("adds four per +4", () => {
		const [a, b] = [card("buy-4", "black"), card("buy-4", "black")]
		const state = move(table([[a, b, card("1")], filler()]), [a, b], "red").state
		expect(state.players[1]!.hand).toHaveLength(2 + 8)
		expect(current(state)).toBe("p0")
	})
})

describe("drawing, the empty pile and winning", () => {
	it("ends the turn after drawing an unplayable card", () => {
		const state = table([[card("1", "blue")], filler()])
		expect(engine.viewFor(state, "p0", NOW).canDraw).toBe(true)
		const result = engine.draw(state, "p0", ctx())
		expect(result.state.players[0]!.hand).toHaveLength(2)
		expect(result.state.players[0]!.hand[0]!.id).toBe(state.drawPile[0]!.id)
		expect(current(result.state)).toBe("p1")
		expect(result.events.filter(e => e.type === "drew")).toHaveLength(1)
	})

	it("keeps the turn when the drawn card is playable", () => {
		const state = table([[card("1", "blue")], filler()], { drawPile: [card("7", "red")] })
		const result = engine.draw(state, "p0", ctx())
		expect(current(result.state)).toBe("p0")
		expect(engine.viewFor(result.state, "p0", NOW).hand[0]!.playable).toBe(true)
	})

	it("reshuffles the discard under its top card and resets wild colours", () => {
		const top = card("5", "red")
		const wild = card("change-color", "black", { chosenColor: "blue" })
		const state = table([[card("1", "blue")], filler()], { top, drawPile: [], discard: [top, wild] })
		const result = engine.draw(state, "p0", ctx())
		expect(result.events.map(e => e.type)).toEqual(["reshuffled", "drew"])
		expect(result.state.discard).toEqual([top])
		expect(result.state.players[0]!.hand[0]).toEqual({ id: wild.id, type: "change-color", color: "black" })
	})

	it("keeps ten cards on the discard and returns the rest to the draw pile", () => {
		const a = card("3", "red")
		const buried = Array.from({ length: 10 }, (_, i) => card("9", "red", { id: `old${i}` }))
		const result = move(table([[a, card("1")], filler()], { discard: buried, drawPile: [] }), [a])
		expect(result.state.discard).toHaveLength(10)
		expect(result.state.drawPile.map(c => c.id)).toEqual(["old9"])
		expect(engine.viewFor(result.state, null, NOW).discard).toHaveLength(10)
	})

	it("passes the turn when nothing can be drawn", () => {
		const state = table([[card("1", "blue")], filler()], { drawPile: [] })
		expect(engine.viewFor(state, "p0", NOW).canDraw).toBe(true)
		expect(current(engine.draw(state, "p0", ctx()).state)).toBe("p1")
		const auto = engine.autoPlay(state, ctx())
		expect(current(auto.state)).toBe("p1")
		expect(auto.state.players[0]!.hand).toHaveLength(1)
	})

	it("draws only what is available for a penalty", () => {
		const a = card("buy-4", "black")
		const state = table([[a, card("1")], [card("3", "blue")]], { drawPile: [card("0", "green")] })
		const result = move(state, [a], "red")
		// One in the pile plus the card under the new top of the discard.
		expect(result.state.players[1]!.hand).toHaveLength(3)
		expect(result.state.combo).toEqual([])
		expect(current(result.state)).toBe("p0")
	})

	it("announces uno and the winner, who starts the rematch", () => {
		const [a, b] = [card("3"), card("4")]
		let state = table([[card("1", "blue"), card("2", "blue")], [a, b]], { turn: 1 })
		let result = move(state, [a])
		expect(result.events).toContainEqual({ type: "uno", playerId: "p1" })
		state = { ...result.state, turn: 1 }
		result = move(state, [b])
		expect(result.events).toContainEqual({ type: "won", playerId: "p1" })
		expect(result.state).toMatchObject({ status: "ended", winnerId: "p1", turnEndsAt: null })
		expect(result.state.players.every(p => !p.ready && !p.hand.length)).toBe(true)
		const rematch = ready(result.state, 9)
		expect(rematch.status).toBe("playing")
		expect(current(rematch)).toBe("p1")
		expect(rematch.words).toEqual(state.words)
	})

	it("lets a rematch start without offline players", () => {
		const a = card("3")
		let state = table([[a], filler(), filler()])
		state = engine.setStatus(state, "p2", "offline", ctx()).state
		state = move(state, [a]).state
		state = engine.setReady(state, "p0", true, ctx()).state
		state = engine.setReady(state, "p1", true, ctx()).state
		expect(state.players.map(p => p.id)).toEqual(["p0", "p1"])
	})
})

describe("status and timers", () => {
	it("plays for a timed-out player, marks them afk and hurries their next turns", () => {
		const state = table([[card("1", "blue"), card("2", "blue")], [card("3", "red"), card("4")]], {
			drawPile: [card("1", "green"), card("7", "red"), card("1", "green")],
		})
		const result = engine.autoPlay(state, ctx())
		expect(result.state.players[0]!.status).toBe("afk")
		expect(result.events.filter(e => e.type === "drew")).toHaveLength(1)
		expect(result.events.find(e => e.type === "played")).toBeUndefined()
		expect(current(result.state)).toBe("p1")
		const back = engine.autoPlay(result.state, ctx())
		expect(current(back.state)).toBe("p0")
		// p1 had a normal turn; p0, now afk, only gets a second.
		expect(back.state.turnEndsAt).toBe(NOW + 1000)
	})

	it("automatically plays a playable drawn card", () => {
		const state = table([[card("1", "blue")], filler()], { drawPile: [card("7", "red")] })
		const result = engine.autoPlay(state, ctx())
		expect(result.events.find(e => e.type === "played")).toMatchObject({ playerId: "p0", auto: true })
		expect(current(result.state)).toBe("p1")
	})

	it("uses a one second turn for afk players and restores 30s on back", () => {
		const a = card("3")
		let state = table([[a, card("1")], filler()])
		state = engine.setStatus(state, "p1", "afk", ctx()).state
		state = move(state, [a]).state
		expect(state.turnEndsAt).toBe(NOW + 1000)
		state = engine.setStatus(state, "p1", "online", ctx(1, NOW + 500)).state
		expect(state.turnEndsAt).toBe(NOW + 500 + 30_000)
	})

	it("keeps turn order and a normal timer when everyone else is offline", () => {
		let state = table([[card("3"), card("1")], filler(), filler()])
		for (const id of ["p1", "p2"]) state = engine.removePlayer(state, id, ctx()).state
		expect(state.players).toHaveLength(3)
		state = engine.autoPlay(state, ctx()).state
		expect(current(state)).toBe("p1")
		expect(state.turnEndsAt).toBe(NOW + 30_000)
		state = engine.autoPlay(state, ctx()).state
		expect(state.players[1]!.status).toBe("offline")
		expect(current(state)).toBe("p2")
	})
})

describe("hidden information", () => {
	it("shows only your own hand and your own drawn cards", () => {
		const state = table([[card("1", "blue")], filler()])
		const view = engine.viewFor(state, "p1", NOW)
		expect(view.hand.map(c => c.id)).toEqual(state.players[1]!.hand.map(c => c.id))
		expect(view.hand.every(c => !c.playable)).toBe(true)
		const secret = [...state.players[0]!.hand, ...state.drawPile].map(c => c.id)
		for (const who of ["p1", null]) {
			const json = JSON.stringify(engine.viewFor(state, who, NOW))
			expect(secret.some(id => json.includes(`"${id}"`))).toBe(false)
		}
		const { events } = engine.draw(state, "p0", ctx())
		expect(engine.eventsFor(events, "p0")[0]).toHaveProperty("cards")
		for (const who of ["p1", null]) expect(engine.eventsFor(events, who)[0]).not.toHaveProperty("cards")
		expect(events[0]).toHaveProperty("cards")
	})
})

describe("randomised full games", () => {
	/** Written independently of the engine, straight from the documented rules. */
	const legal = (state: engine.GameState, c: Card) => {
		if (state.combo.length) {
			const first = state.combo[0]
			return c.type === "buy-4" || (c.type === "buy-2" && (first === "buy-2" || c.color === state.activeColor))
		}
		const top = state.discard[0]
		if (!top || isWild(c) || c.color === state.activeColor) return true
		return c.word ? c.word === top.word : !top.word && c.type === top.type
	}

	it("conserves 112 cards, only plays legal cards and always finishes", () => {
		let reshuffles = 0
		// Plain checks: expect() in this loop would dominate the run time.
		const check = (ok: boolean, what: string) => {
			if (!ok) throw new Error(what)
		}
		for (let game = 0; game < 300; game++) {
			const rng = seeded(game + 100)
			const context = { now: NOW, rng }
			const players = 1 + (game % 8)
			let state = ready(room(players, game), game)
			if (game % 4 === 3 && players > 1) {
				// Hoard almost the whole draw pile in hands to exercise the empty-deck paths.
				const keep = game % 3
				state.drawPile.splice(keep).forEach((c, i) => state.players[i % players]!.hand.push(c))
			}
			let steps = 0
			while (state.status === "playing") {
				if (++steps > 4000) throw new Error(`game ${game} did not finish`)
				const me = engine.currentPlayer(state)!
				const options = me.hand.filter(c => engine.isPlayable(state, c))
				check(me.hand.every(c => engine.isPlayable(state, c) === legal(state, c)), "playability")
				let result: engine.Result
				const roll = rng()
				if (roll < 0.15) result = engine.autoPlay(state, context)
				else if (roll < 0.17) {
					const who = state.players[Math.floor(rng() * players)]!
					const status = (["online", "offline", "afk"] as const)[Math.floor(rng() * 3)]!
					result = engine.setStatus(state, who.id, status, context)
				} else if (options.length) {
					const lead = options[Math.floor(rng() * options.length)]!
					const same = me.hand.filter(c => c.type === lead.type && c !== lead && rng() < 0.5)
					const color = isWild(lead) ? COLORS[Math.floor(rng() * 4)] : undefined
					result = engine.play(state, me.id, { cardIds: [lead, ...same].map(c => c.id), color }, context)
				} else result = engine.draw(state, me.id, context)

				for (const event of result.events) {
					if (event.type === "reshuffled") reshuffles++
					if (event.type === "played") check(legal(state, event.cards[0]!), "illegal card played")
				}
				state = result.state
				if (state.status !== "playing") break
				const all = [...state.drawPile, ...state.discard, ...state.players.flatMap(p => p.hand)]
				check(all.length === 112 && new Set(all.map(c => c.id)).size === 112, "cards not conserved")
				check(all.every(c => !c.chosenColor || state.discard.includes(c)), "wild kept its colour")
				check(state.turn >= 0 && state.turn < players, "turn out of range")
			}
			expect(state.winnerId).not.toBeNull()
		}
		expect(reshuffles).toBeGreaterThan(0)
	}, 30_000)

	it("finishes when every turn is auto-played", () => {
		for (let game = 0; game < 100; game++) {
			const context = ctx(game)
			let state = ready(room(2 + (game % 7), game), game)
			let steps = 0
			while (state.status === "playing") {
				// "First playable card" can take a long while, but it must get there.
				if (++steps > 50_000) throw new Error(`game ${game} did not finish`)
				state = engine.autoPlay(state, context).state
			}
		}
	}, 30_000)
})
