/** Development-only fake room for looking at screens. It does not implement the real rules. */
import type { Card, ClientMessage, Color, GameEvent, RoomView, ServerMessage } from "../../shared/types"
import { AVATARS, COLORS } from "../../shared/types"
import { SIGHT_WORDS } from "../../shared/words"
import type { Link, LinkHandlers } from "./socket"

const params = new URLSearchParams(location.search)
const WORDS = ["yellow", "little", "where", "jump", "funny", "three", "a", "I", "away", "look"]
const NAMES = ["Maya", "Theodore", "Ana", "Christopher", "Li", "Sam", "Penelope"]

export const openMock = (code: string, handlers: LinkHandlers): Link => {
	const nHand = Number(params.get("hand") ?? 7)
	const nPlayers = Number(params.get("players") ?? 3)
	const state = params.get("state") ?? "waiting"
	let n = 0
	const card = (i: number): Card => {
		const kinds = ["0", "1", "2", "3", "4", "5", "block", "reverse", "buy-2", "change-color", "buy-4", "6", "7", "8", "9"] as const
		const type = kinds[i % kinds.length]
		const wild = type === "change-color" || type === "buy-4"
		const word = type.length === 1 ? WORDS[Number(type)] : undefined
		return { id: `c${n++}`, type, color: wild ? "black" : COLORS[(i * 7 + 1) % 4], word }
	}
	const view: RoomView = {
		code, title: "Mock", isPublic: true, status: state === "waiting" ? "waiting" : state === "ended" ? "ended" : "playing",
		version: 1, you: state === "watch" ? null : "p0", maxPlayers: 8,
		players: Array.from({ length: nPlayers }, (_, i) => ({
			id: `p${i}`, name: i === 0 ? "Robin" : NAMES[i - 1], avatar: AVATARS[i], ready: i > 1,
			status: i === 3 ? "offline" : state === "afk" && i === 0 ? "afk" : "online", cardCount: i === 0 ? nHand : 3 + i,
		})),
		hand: [], canDraw: false, currentPlayerId: state === "other" ? "p1" : "p0", direction: 1,
		discard: [], drawCount: 80, activeColor: "red", pendingDraw: state === "combo" ? 4 : 0,
		turnEndsAt: Date.now() + 30_000, turnSeconds: 30, serverNow: Date.now(),
		winnerId: state === "ended" ? "p0" : null, words: [...SIGHT_WORDS.slice(0, 10)], goldBorder: true,
	}
	view.hand = state === "watch" ? [] : Array.from({ length: nHand }, (_, i) => {
		const c = card(i)
		const playable = view.currentPlayerId === "p0" && state !== "draw" && (c.color === "red" || c.color === "black")
		return { ...c, playable }
	})
	view.discard = [{ id: "top", type: "0", color: "red", word: "yellow" }]
	view.canDraw = state === "draw"

	const out = (msg: ServerMessage) => handlers.onMessage(JSON.stringify(msg))
	const push = (events: GameEvent[] = []) => {
		view.version++
		view.serverNow = Date.now()
		if (view.you) view.players[0].cardCount = view.hand.length
		out({ t: "state", view: structuredClone(view), events })
	}
	const onSend = (msg: ClientMessage) => {
		const me = view.players[0]
		if (msg.t === "ready") {
			me.ready = msg.ready
			if (msg.ready) {
				view.status = "playing"
				view.winnerId = null
				view.turnEndsAt = Date.now() + 30_000
				push([{ type: "game_started", handSize: view.hand.length }])
			} else push()
		} else if (msg.t === "play") {
			const cards = view.hand.filter(c => msg.cardIds.includes(c.id))
			view.hand = view.hand.filter(c => !msg.cardIds.includes(c.id))
			const top = { ...cards[cards.length - 1], chosenColor: msg.color }
			view.discard = [top, ...view.discard].slice(0, 10)
			view.activeColor = (msg.color ?? top.color) as Color
			push([{ type: "played", playerId: "p0", cards, auto: false }])
		} else if (msg.t === "draw") {
			const c = { ...card(1), color: view.activeColor ?? "red", playable: true }
			view.hand.push(c)
			view.canDraw = false
			push([{ type: "drew", playerId: "p0", count: 1, cards: [c], reason: "turn" }])
		} else if (msg.t === "back") {
			me.status = "online"
			push()
		} else if (msg.t === "gold_border") {
			view.goldBorder = msg.on
			push()
		} else if (msg.t === "chat") {
			out({ t: "chat", message: { id: `m${n++}`, playerId: "p0", name: me.name, text: msg.text, at: Date.now() } })
		} else if (msg.t === "shower") {
			// Showers you back, to see the receiving side.
			setTimeout(() => out({ t: "shower", from: msg.to, to: "p0", emoji: msg.emoji }), 1200)
		}
	}
	setTimeout(() => {
		handlers.onOpen(() => {})
		push()
		out({ t: "chat_history", messages: [{ id: "m", playerId: "p1", name: "Maya", text: "Hi! 👋", at: Date.now() }] })
	}, 50)
	return {
		send: data => {
			const msg = JSON.parse(data) as ClientMessage
			setTimeout(() => onSend(msg), 250)
			return true
		},
		close: () => {},
	}
}
