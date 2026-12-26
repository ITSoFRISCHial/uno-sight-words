/**
 * One Durable Object per room code. Holds the only copy of the game, applies intents through the
 * pure engine, persists, then sends every socket its own view. Sockets hibernate, so anything that
 * must survive lives in storage or in the socket attachment.
 */
import { DurableObject } from "cloudflare:workers"
import * as engine from "../shared/engine.ts"
import type {
	ChatMessage, ClientMessage, ErrorCode, GameEvent, RoomSummary, ServerMessage, Shower,
} from "../shared/types.ts"
import { MAX_PLAYERS, SHOWER_BURST, SHOWER_PER_SECOND, isPractice } from "../shared/types.ts"
import type { Env } from "./env.ts"
import { parseMessage } from "./sanitize.ts"

export const ABANDONED_TTL_MS = 24 * 60 * 60 * 1000
export const UNSTARTED_TTL_MS = 60 * 60 * 1000
/** A socket that has pinged before but not for this long is treated as gone. */
const STALE_SOCKET_MS = 3 * 60 * 1000
const MAX_SOCKETS = 32
const MAX_MESSAGE_CHARS = 4096
const CHAT_HISTORY = 100
export const CLOSE_REPLACED = 4001

type RoomData = {
	game: engine.GameState
	/** Secret token -> public player id. */
	tokens: Record<string, string>
	createdAt: number
	everStarted: boolean
	/** Since when nobody has been connected. */
	idleSince: number | null
	/** JSON of the lobby entry last sent ("" = not listed). */
	listed: string
}

type Bucket = { n: number; at: number }
type Seat = {
	token?: string
	playerId?: string | null
	name?: string
	avatar?: string
	/** Superseded or left: ignore everything from this socket. */
	dead?: boolean
	msg?: Bucket
	chat?: Bucket
	shower?: Bucket
}

const random = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32
const context = (): engine.Ctx => ({ now: Date.now(), rng: random })

/** Token bucket: `burst` at once, then `perSecond`. */
const take = (bucket: Bucket | undefined, burst: number, perSecond: number): Bucket | null => {
	const now = Date.now()
	const n = bucket ? Math.min(burst, bucket.n + ((now - bucket.at) / 1000) * perSecond) : burst
	return n >= 1 ? { n: n - 1, at: now } : null
}

const seatOf = (ws: WebSocket): Seat => (ws.deserializeAttachment() as Seat | null) ?? {}
const setSeat = (ws: WebSocket, seat: Seat) => ws.serializeAttachment(seat)

const send = (ws: WebSocket, message: ServerMessage) => {
	try {
		ws.send(JSON.stringify(message))
	} catch {
		// The socket is closing; its close handler does the bookkeeping.
	}
}
const fail = (ws: WebSocket, code: ErrorCode, message: string) => send(ws, { t: "error", code, message })
const close = (ws: WebSocket, code: number, reason: string) => {
	try {
		ws.close(code, reason)
	} catch {
		// Already closed.
	}
}

export class Room extends DurableObject<Env> {
	/** Cache of storage; undefined until loaded. Nothing is written for unknown codes. */
	private data: RoomData | null | undefined

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
	}

	/* ---------- RPC and HTTP ---------- */

	/** Returns false if the code is taken. */
	async create(options: { code: string; title: string; isPublic: boolean }): Promise<boolean> {
		if (await this.load()) return false
		const now = Date.now()
		this.data = {
			game: engine.create(options, context()),
			tokens: {},
			createdAt: now,
			everStarted: false,
			idleSince: now,
			listed: "",
		}
		await this.save()
		await this.schedule()
		return true
	}

	async summary(): Promise<RoomSummary | null> {
		const data = await this.load()
		return data ? this.summarize(data) : null
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
			return new Response("Expected a WebSocket", { status: 426 })
		}
		if (!(await this.load())) return new Response("Room not found", { status: 404 })
		if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("Room is busy", { status: 503 })
		const pair = new WebSocketPair()
		this.ctx.acceptWebSocket(pair[1])
		setSeat(pair[1], {})
		return new Response(null, { status: 101, webSocket: pair[0] })
	}

	/* ---------- WebSocket and alarm handlers ---------- */

	async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		const data = await this.load()
		if (!data) return close(ws, 1011, "room closed")
		const seat = seatOf(ws)
		if (seat.dead) return
		const budget = take(seat.msg, 30, 10)
		if (!budget) return fail(ws, "rate_limited", "Slow down a little.")
		setSeat(ws, { ...seat, msg: budget })

		if (typeof raw !== "string" || raw.length > MAX_MESSAGE_CHARS) {
			return fail(ws, "bad_message", "That message could not be read.")
		}
		const message = parseMessage(raw)
		if (!message) return fail(ws, "bad_message", "That message could not be read.")

		try {
			if (message.t === "join") await this.join(data, ws, message)
			else await this.intent(data, ws, message)
		} catch (error) {
			if (!(error instanceof engine.GameError)) throw error
			fail(ws, error.code, error.message)
		}
	}

	async webSocketClose(ws: WebSocket, code: number): Promise<void> {
		close(ws, code === 1005 || code === 1006 || code === 1015 ? 1000 : code, "bye")
		await this.disconnected(ws)
	}

	async webSocketError(ws: WebSocket): Promise<void> {
		close(ws, 1011, "error")
		await this.disconnected(ws)
	}

	async alarm(): Promise<void> {
		const data = await this.load()
		if (!data) return
		const now = Date.now()
		for (const ws of this.ctx.getWebSockets()) {
			const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)
			if (pinged && now - pinged.getTime() > STALE_SOCKET_MS && !seatOf(ws).dead) {
				setSeat(ws, { ...seatOf(ws), dead: true })
				close(ws, 1001, "stale")
			}
		}
		const events: GameEvent[] = []
		this.reconcile(data, events)

		if (!this.live().length) {
			data.idleSince ??= now
			const ttl = data.everStarted ? ABANDONED_TTL_MS : UNSTARTED_TTL_MS
			if (now >= data.idleSince + ttl) return this.destroy(data)
			this.idle(data)
		} else {
			const { game } = data
			// A small allowance, as alarms are not exact to the millisecond.
			if (game.status === "playing" && game.turnEndsAt !== null && now + 50 >= game.turnEndsAt) {
				this.apply(data, engine.autoPlay(game, context()), events)
			}
		}
		await this.commit(data, events)
	}

	/* ---------- intents ---------- */

	private async join(data: RoomData, ws: WebSocket, message: Extract<ClientMessage, { t: "join" }>) {
		const { token, name, avatar } = message
		const seat = seatOf(ws)
		if (seat.token && seat.token !== token) return fail(ws, "bad_token", "This connection is already someone else.")

		const others = this.live().filter(other => other !== ws)
		// The newest tab wins.
		for (const other of others) {
			const old = seatOf(other)
			if (old.token !== token) continue
			setSeat(other, { ...old, dead: true })
			close(other, CLOSE_REPLACED, "replaced")
		}

		let playerId: string | null = data.tokens[token] ?? null
		setSeat(ws, { ...seatOf(ws), token, playerId, name, avatar, dead: false })
		const firstBack = !others.length
		data.idleSince = null

		const events: GameEvent[] = []
		this.reconcile(data, events)
		if (playerId) {
			this.apply(data, engine.setStatus(data.game, playerId, "online", context()), events)
		} else if (data.game.status !== "playing" || isPractice(data.game)) {
			const id = engine.randomId(random, 10)
			try {
				this.apply(data, engine.addPlayer(data.game, { id, name, avatar }, context()), events)
				data.tokens[token] = id
				playerId = id
				setSeat(ws, { ...seatOf(ws), playerId })
			} catch (error) {
				if (!(error instanceof engine.GameError)) throw error
				fail(ws, error.code, error.message)
			}
		}
		// The timer stood still while the room was empty.
		if (data.game.status === "playing" && (firstBack || data.game.turnEndsAt === null)) {
			this.apply(data, engine.restartTurn(data.game, context()), events)
		}
		await this.commit(data, events, ws)
		send(ws, { t: "chat_history", messages: await this.chatHistory() })
	}

	private async intent(data: RoomData, ws: WebSocket, message: Exclude<ClientMessage, { t: "join" }>) {
		const seat = seatOf(ws)
		if (!seat.token) return fail(ws, "bad_token", "Join the room first.")
		if (message.t === "gold_border") {
			if ((data.game.goldBorder ?? true) === message.on) return
			this.apply(data, engine.setGoldBorder(data.game, message.on, context()), [])
			return this.commit(data, [])
		}
		const playerId = data.tokens[seat.token]
		if (!playerId) {
			if (message.t !== "leave") return fail(ws, "not_in_game", "You are watching this game.")
			setSeat(ws, { ...seat, dead: true })
			close(ws, 1000, "left")
			return this.afterLeaving(data, [])
		}
		const { game } = data
		const events: GameEvent[] = []
		switch (message.t) {
			case "ready":
				this.apply(data, engine.setReady(game, playerId, message.ready, context()), events)
				break
			case "play":
				this.apply(data, engine.play(game, playerId, message, context()), events)
				break
			case "draw":
				this.apply(data, engine.draw(game, playerId, context()), events)
				break
			case "back":
				this.apply(data, engine.setStatus(game, playerId, "online", context()), events)
				break
			case "chat":
				return this.chat(data, ws, playerId, message.text)
			case "shower":
				return this.shower(data, ws, { from: playerId, to: message.to, emoji: message.emoji })
			case "leave":
				this.apply(data, engine.removePlayer(game, playerId, context()), events)
				for (const socket of this.live()) {
					const other = seatOf(socket)
					if (other.token !== seat.token) continue
					setSeat(socket, { ...other, dead: true })
					close(socket, 1000, "left")
				}
				return this.afterLeaving(data, events)
		}
		await this.commit(data, events)
	}

	private async chat(data: RoomData, ws: WebSocket, playerId: string, text: string) {
		if (!text) return
		const seat = seatOf(ws)
		const budget = take(seat.chat, 5, 1)
		if (!budget) return fail(ws, "rate_limited", "Wait a moment before sending more.")
		setSeat(ws, { ...seat, chat: budget })
		const player = data.game.players.find(p => p.id === playerId)
		if (!player) return
		const entry: ChatMessage = {
			id: engine.randomId(random), playerId, name: player.name, text, at: Date.now(),
		}
		const history = [...(await this.chatHistory()), entry].slice(-CHAT_HISTORY)
		await this.ctx.storage.put("chat", history)
		for (const socket of this.live()) send(socket, { t: "chat", message: entry })
	}

	/** Pure decoration: passed on and forgotten. Touches no game state, storage or alarm. */
	private shower(data: RoomData, ws: WebSocket, shower: Shower) {
		// The target may have left a moment ago, so this is not an error.
		if (shower.to === shower.from || !data.game.players.some(p => p.id === shower.to)) return
		const seat = seatOf(ws)
		const budget = take(seat.shower, SHOWER_BURST, SHOWER_PER_SECOND)
		if (!budget) return
		setSeat(ws, { ...seat, shower: budget })
		for (const socket of this.live()) if (socket !== ws) send(socket, { t: "shower", ...shower })
	}

	/* ---------- internals ---------- */

	private async load(): Promise<RoomData | null> {
		if (this.data === undefined) {
			const stored = await this.ctx.storage.get<RoomData>("room")
			// Another event may have loaded (or created) it while we waited.
			this.data ??= stored ?? null
		}
		return this.data
	}

	private async save(): Promise<void> {
		if (this.data) await this.ctx.storage.put("room", this.data)
	}

	private async chatHistory(): Promise<ChatMessage[]> {
		return (await this.ctx.storage.get<ChatMessage[]>("chat")) ?? []
	}

	/** Joined sockets that have not been superseded or closed. */
	private live(closing?: WebSocket): WebSocket[] {
		return this.ctx.getWebSockets().filter(ws => {
			const seat = seatOf(ws)
			return ws !== closing && ws.readyState === WebSocket.OPEN && !seat.dead && !!seat.token
		})
	}

	private apply(data: RoomData, result: engine.Result, events: GameEvent[]) {
		const before = data.game.status
		data.game = result.state
		events.push(...result.events)
		if (result.state.status === "playing") data.everStarted = true
		if (before === "playing" && result.state.status === "ended") this.seatWatchers(data, events)
		// Forget tokens whose seat is gone.
		const ids = new Set(data.game.players.map(p => p.id))
		for (const [token, id] of Object.entries(data.tokens)) if (!ids.has(id)) delete data.tokens[token]
		for (const ws of this.ctx.getWebSockets()) {
			const seat = seatOf(ws)
			if (!seat.token) continue
			const playerId = data.tokens[seat.token] ?? null
			if (seat.playerId !== playerId) setSeat(ws, { ...seat, playerId })
		}
	}

	/** After a game, people who were watching get a seat for the next one. */
	private seatWatchers(data: RoomData, events: GameEvent[]) {
		for (const ws of this.live()) {
			const { token, name, avatar } = seatOf(ws)
			if (!token || data.tokens[token]) continue
			const players = data.game.players
			if (players.length >= MAX_PLAYERS && !players.some(p => p.status === "offline")) break
			const id = engine.randomId(random, 10)
			const result = engine.addPlayer(data.game, { id, name: name!, avatar: avatar! }, context())
			data.game = result.state
			data.tokens[token] = id
			events.push(...result.events)
		}
	}

	/** Seats without a socket are offline, even if a close event was lost (deploys, crashes). */
	private reconcile(data: RoomData, events: GameEvent[], closing?: WebSocket) {
		const connected = new Set(this.live(closing).map(ws => data.tokens[seatOf(ws).token!]))
		for (const player of data.game.players) {
			if (player.status !== "offline" && !connected.has(player.id)) {
				this.apply(data, engine.setStatus(data.game, player.id, "offline", context()), events)
			}
		}
	}

	private idle(data: RoomData) {
		data.idleSince ??= Date.now()
		if (data.game.status === "playing" && data.game.turnEndsAt !== null) {
			data.game = engine.pauseTimer(data.game, context()).state
		}
	}

	private async disconnected(ws: WebSocket) {
		const seat = seatOf(ws)
		if (seat.dead || !seat.token) return
		setSeat(ws, { ...seat, dead: true })
		const data = await this.load()
		if (data) await this.afterLeaving(data, [], ws)
	}

	private async afterLeaving(data: RoomData, events: GameEvent[], closing?: WebSocket) {
		this.reconcile(data, events, closing)
		if (!this.live(closing).length) this.idle(data)
		await this.commit(data, events)
	}

	/** Persist, tell everyone, keep the alarm and the lobby up to date. */
	private async commit(data: RoomData, events: GameEvent[], joiner?: WebSocket) {
		await this.save()
		const now = Date.now()
		for (const ws of this.live()) {
			// A join that changed nothing still owes the joiner a snapshot.
			if (!events.length && joiner && ws !== joiner) continue
			const id = data.tokens[seatOf(ws).token!] ?? null
			send(ws, { t: "state", view: engine.viewFor(data.game, id, now), events: engine.eventsFor(events, id) })
		}
		await this.schedule()
		await this.updateLobby(data)
	}

	/** One alarm does everything: turn deadline (30s, or 1s when afk) and cleanup. */
	private async schedule() {
		const data = this.data
		if (!data) return
		const current = await this.ctx.storage.getAlarm()
		let at: number | null
		if (!this.live().length) {
			data.idleSince ??= Date.now()
			at = data.idleSince + (data.everStarted ? ABANDONED_TTL_MS : UNSTARTED_TTL_MS)
		} else if (data.game.status === "playing" && data.game.turnEndsAt !== null) {
			at = data.game.turnEndsAt
		} else {
			// Sockets can vanish without a close event (deploys), so always leave a far-off
			// wake-up behind for cleanup. Only rewritten twice a day at most.
			const soon = Date.now() + ABANDONED_TTL_MS / 2
			at = current !== null && current > soon ? current : Date.now() + ABANDONED_TTL_MS
		}
		if (current !== at) await this.ctx.storage.setAlarm(at)
	}

	private summarize(data: RoomData): RoomSummary {
		const { game } = data
		return {
			code: game.code,
			title: game.title,
			status: game.status,
			players: game.players.map(({ name, avatar }) => ({ name, avatar })),
			maxPlayers: MAX_PLAYERS,
			createdAt: data.createdAt,
		}
	}

	/** Only calls the lobby when the public entry actually changes; never for private rooms. */
	private async updateLobby(data: RoomData) {
		if (!data.game.isPublic) return
		const show = data.game.status !== "ended" && this.live().length > 0
		const entry = show ? JSON.stringify(this.summarize(data)) : ""
		if (entry === data.listed) return
		data.listed = entry
		await this.save()
		try {
			const lobby = this.env.LOBBY.getByName("main")
			if (entry) await lobby.upsert(JSON.parse(entry) as RoomSummary)
			else await lobby.remove(data.game.code)
		} catch (error) {
			// The lobby is a convenience; the game must carry on. Retry at the next change.
			console.error("lobby update failed", error)
			data.listed = "?"
		}
	}

	private async destroy(data: RoomData) {
		if (data.listed) await this.env.LOBBY.getByName("main").remove(data.game.code)
		for (const ws of this.ctx.getWebSockets()) close(ws, 1001, "room closed")
		this.data = null
		await this.ctx.storage.deleteAlarm()
		await this.ctx.storage.deleteAll()
	}
}
