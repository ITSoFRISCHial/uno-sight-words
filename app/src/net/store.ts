import { create } from "zustand"
import type {
	Card, ChatMessage, ClientMessage, Color, ErrorCode, GameEvent, HandCard, RoomView, ServerMessage, Shower, ShowerEmoji, ThrowInfo,
} from "../../shared/types"
import { isPractice, isWild, SHOWER_BURST, SHOWER_PER_SECOND } from "../../shared/types"
import { haptic, playSound, type SoundName } from "../audio"
import { findRoom } from "./api"
import { getToken, type Profile } from "./identity"
import { isMock } from "./mockFlag"
import { openLink, wsUrl, type Link, type LinkHandlers } from "./socket"

export type Fatal = "room_not_found" | "bad_token" | "replaced"

type State = {
	view: RoomView | null
	/** "lost" only after we were connected once; the last view stays on screen. */
	connection: "connecting" | "open" | "lost"
	fatal: Fatal | null
	/** serverNow - Date.now() */
	clockSkew: number
	chat: ChatMessage[]
	chatOpen: boolean
	unread: number
	selected: string[]
	/** A wild waiting for its colour. */
	wildPick: { ids: string[]; throwInfo?: ThrowInfo } | null
	pendingPlay: { cards: Card[]; color?: Color } | null
	drawing: boolean
	/** Short friendly note about something that didn't work. */
	notice: { id: number; text: string } | null
}

const initial: State = {
	view: null, connection: "connecting", fatal: null, clockSkew: 0, chat: [], chatOpen: false, unread: 0,
	selected: [], wildPick: null, pendingPlay: null, drawing: false, notice: null,
}

export const useRoom = create<State>(() => initial)

type Listener = (events: GameEvent[], view: RoomView) => void
const listeners = new Set<Listener>()
export const subscribe = (fn: Listener): (() => void) => {
	listeners.add(fn)
	return () => { listeners.delete(fn) }
}

const showerListeners = new Set<(shower: Shower) => void>()
export const subscribeShowers = (fn: (shower: Shower) => void): (() => void) => {
	showerListeners.add(fn)
	return () => { showerListeners.delete(fn) }
}

let link: Link | null = null
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let noticeId = 0

const send = (msg: ClientMessage): boolean => link?.send(JSON.stringify(msg)) ?? false

export const notify = (text: string) => useRoom.setState({ notice: { id: ++noticeId, text } })

const feedback = (name: SoundName) => {
	playSound(name)
	haptic(name)
}

/** Sounds with no matching motion; each table plays its own card movement sounds. */
const EVENT_SOUND: Partial<Record<GameEvent["type"], SoundName>> = {
	player_joined: "join", skipped: "skip", reversed: "reverse", combo: "plus", uno: "uno", won: "win",
	color_chosen: "wild",
}

const ERROR_TEXT: Partial<Record<ErrorCode, string>> = {
	not_your_turn: "Wait for your turn",
	not_playable: "That card can't go there",
	cannot_draw: "You have a card you can play",
	rate_limited: "Slow down a little",
}

const onServer = (msg: ServerMessage) => {
	const s = useRoom.getState()
	switch (msg.t) {
		case "state": {
			const { view, events } = msg
			const mine = view.you !== null && view.currentPlayerId === view.you && view.status === "playing"
			const wasMine = s.view !== null && s.view.currentPlayerId === s.view.you && s.view.status === "playing"
			const inHand = new Set(view.hand.map(c => c.id))
			const pending = s.pendingPlay && mine && s.pendingPlay.cards.some(c => inHand.has(c.id)) ? s.pendingPlay : null
			const selected = mine ? s.selected.filter(id => inHand.has(id)) : []
			useRoom.setState({
				view,
				connection: "open",
				fatal: null,
				clockSkew: view.serverNow - Date.now(),
				pendingPlay: pending,
				selected,
				wildPick: s.wildPick && mine && s.wildPick.ids.every(id => inHand.has(id)) ? s.wildPick : null,
				drawing: false,
			})
			for (const e of events) {
				const sound = EVENT_SOUND[e.type]
				if (sound) feedback(sound)
			}
			if (mine && !wasMine) feedback("turn")
			if (s.view && isPractice(s.view) && view.status === "waiting") {
				const friend = view.players.find(p => p.id !== view.you && p.status !== "offline")
				notify(friend ? `${friend.name} is here! Let’s play together` : "Practice is over. A friend came by")
			}
			listeners.forEach(fn => fn(events, view))
			break
		}
		case "chat_history":
			useRoom.setState({ chat: msg.messages })
			break
		case "chat": {
			if (s.chat.some(m => m.id === msg.message.id)) break
			const unread = s.chatOpen || msg.message.playerId === s.view?.you ? s.unread : s.unread + 1
			useRoom.setState({ chat: [...s.chat, msg.message].slice(-100), unread })
			break
		}
		case "shower":
			showerListeners.forEach(fn => fn({ from: msg.from, to: msg.to, emoji: msg.emoji }))
			break
		case "error":
			useRoom.setState({ pendingPlay: null, drawing: false })
			if (msg.code === "room_not_found" || msg.code === "bad_token") {
				link?.close()
				useRoom.setState({ fatal: msg.code })
				break
			}
			feedback("error")
			if (ERROR_TEXT[msg.code]) notify(ERROR_TEXT[msg.code]!)
			break
	}
}

let session = 0

export const connectRoom = (code: string, profile: Profile): (() => void) => {
	const mine = ++session
	link?.close()
	link = null
	useRoom.setState(initial)
	const gone = () => {
		link?.close()
		useRoom.setState({ fatal: "room_not_found" })
	}
	/** A refused or closed socket doesn't say whether the room still exists, so ask. */
	const checkRoom = () => findRoom(code).then(room => {
		if (mine === session && !room) gone()
		return !!room
	}, () => true)
	const handlers: LinkHandlers = {
		onOpen: sendRaw => sendRaw(JSON.stringify({
			t: "join", token: getToken(), name: profile.name, avatar: profile.avatar,
		} satisfies ClientMessage)),
		onMessage: data => {
			if (mine === session) onServer(JSON.parse(data) as ServerMessage)
		},
		onReplaced: () => {
			if (mine === session) useRoom.setState({ fatal: "replaced" })
		},
		onDown: (failures, closeCode) => {
			if (mine !== session) return
			if (closeCode === 1001 || failures === 3) void checkRoom()
			useRoom.setState(s => ({ connection: s.view ? "lost" : "connecting", pendingPlay: null, drawing: false }))
		},
	}
	if (import.meta.env.DEV && isMock) {
		void import("./mock").then(m => {
			if (mine === session) link = m.openMock(code, handlers)
		})
	} else {
		// Look first: a failed WebSocket upgrade hides the 404.
		void checkRoom().then(exists => {
			if (exists && mine === session) link = openLink(wsUrl(`/api/rooms/${code}/ws`), handlers)
		})
	}
	return () => {
		if (mine !== session) return
		session++
		link?.close()
		link = null
		clearTimeout(pendingTimer)
		useRoom.setState(initial)
	}
}

export const sendReady = (ready: boolean) => {
	if (send({ t: "ready", ready })) feedback("tap")
}
/** Joining again with the same token asks for a seat that has come free. */
export const takeSeat = (profile: Profile) => {
	if (send({ t: "join", token: getToken(), name: profile.name, avatar: profile.avatar })) feedback("tap")
}
export const sendBack = () => { send({ t: "back" }) }
export const sendChat = (text: string) => send({ t: "chat", text })

/** Same limit as the room, so the sender never sees a shower that the others do not. */
const showers = { left: SHOWER_BURST, at: 0 }
export const sendShower = (to: string, emoji: ShowerEmoji) => {
	const from = useRoom.getState().view?.you
	if (!from) return
	const now = Date.now()
	const left = Math.min(SHOWER_BURST, showers.left + ((now - showers.at) / 1000) * SHOWER_PER_SECOND)
	if (left < 1 || !send({ t: "shower", to, emoji })) return
	showers.left = left - 1
	showers.at = now
	showerListeners.forEach(fn => fn({ from, to, emoji }))
}

/** Changes the cards for everybody in the room. */
export const sendGoldBorder = (on: boolean) => {
	if (!send({ t: "gold_border", on })) notify("Reconnecting. Try again in a moment")
}

export const leaveRoom = () => { send({ t: "leave" }) }
export const setChatOpen = (chatOpen: boolean) => useRoom.setState({ chatOpen, unread: 0 })

export const draw = () => {
	const { view, drawing } = useRoom.getState()
	if (!view?.canDraw || drawing) return
	if (send({ t: "draw" })) useRoom.setState({ drawing: true })
}

const myTurn = (view: RoomView | null): view is RoomView =>
	!!view && view.status === "playing" && view.you !== null && view.currentPlayerId === view.you

const commit = (ids: string[], color?: Color, throwInfo?: ThrowInfo) => {
	const { view } = useRoom.getState()
	if (!myTurn(view)) return
	const cards = ids.map(id => view.hand.find(c => c.id === id)).filter((c): c is HandCard => !!c)
	if (cards.length !== ids.length) return
	if (!send({ t: "play", cardIds: ids, color, throw: throwInfo })) {
		notify("Reconnecting. Try again in a moment")
		return
	}
	useRoom.setState({ pendingPlay: { cards, color }, selected: [], wildPick: null })
	// If the answer never comes, give the cards back; the next view is the truth either way.
	clearTimeout(pendingTimer)
	pendingTimer = setTimeout(() => useRoom.setState({ pendingPlay: null }), 5000)
}

/** Plays now, or asks for a colour first when the cards are wild. */
const play = (ids: string[], throwInfo?: ThrowInfo) => {
	const first = useRoom.getState().view?.hand.find(c => c.id === ids[0])
	if (!first) return
	if (isWild(first)) useRoom.setState({ wildPick: { ids, throwInfo } })
	else commit(ids, undefined, throwInfo)
}

const refuse = () => {
	feedback("error")
	notify("That card can't go there")
}

export const tapCard = (id: string) => {
	const { view, selected, pendingPlay } = useRoom.getState()
	if (!myTurn(view) || pendingPlay) return
	const card = view.hand.find(c => c.id === id)
	if (!card) return
	const lead = view.hand.find(c => c.id === selected[0])
	if (lead && card.type === lead.type) {
		const next = selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]
		// The first card played must be a legal one.
		const i = next.findIndex(x => view.hand.find(c => c.id === x)?.playable)
		feedback("tap")
		useRoom.setState({ selected: i < 0 ? [] : [next[i], ...next.filter((_, j) => j !== i)] })
		return
	}
	if (!card.playable) return refuse()
	if (view.hand.some(c => c.id !== id && c.type === card.type)) {
		feedback("tap")
		useRoom.setState({ selected: [id] })
		return
	}
	useRoom.setState({ selected: [] })
	play([id])
}

export const throwCard = (id: string, info: ThrowInfo) => {
	const { view, selected, pendingPlay } = useRoom.getState()
	if (!myTurn(view) || pendingPlay) return
	if (selected.includes(id)) return play(selected, info)
	if (view.hand.find(c => c.id === id)?.playable) play([id], info)
	else refuse()
}

export const playSelected = () => {
	const { selected } = useRoom.getState()
	if (selected.length) play(selected)
}

export const chooseColor = (color: Color) => {
	const { wildPick } = useRoom.getState()
	if (wildPick) commit(wildPick.ids, color, wildPick.throwInfo)
}

export const cancelColor = () => useRoom.setState({ wildPick: null, selected: [] })
